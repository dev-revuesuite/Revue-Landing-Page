# Autonomous Blog Automation — Plan & Spec

**Goal:** A fully hands-off pipeline. The CEO fills a Google Sheet with article titles + keywords. On a schedule, the system reads the sheet, uses Gemini to write a complete SEO article (+ AI featured image), and publishes it directly to the live blog — **no human review, no human posting**. Failures are recorded so they can be checked later. Runs forever once set up.

**What this is called:** an *automated programmatic-SEO content pipeline* (a.k.a. AI content automation / auto-blogging).

---

## 1. Decisions locked in

| Decision | Choice |
|---|---|
| Trigger | Free **external cron** — **cron-job.org**, every ~5 min, secured by `CRON_SECRET` |
| Sheet I/O | **Google Apps Script webhook** (reuses the existing leads webhook pattern) |
| Featured images | **AI-generated** by Gemini, **16:9**, **clean Revue brand style with NO baked-in text** (art direction locked in §8.1) |
| Volume | **Start at 5 articles/day**, designed to scale to 100/day later (just change `DAILY_TARGET`) |
| Title source | **CEO supplies every title/keyword** in the sheet; system only writes status back |
| Publish timing | **Drip — spread evenly across 24h** (worker paces publishing; see §9.1) |
| Daily safety cap | **Hard cap 10/day** (`DAILY_CAP`) for the initial rollout |
| Failure alerts | **Email summary** of failures (sent free via Apps Script `MailApp`) + sheet + ledger |
| Hosting | **Vercel Hobby (free)** → function timeout ~60s → **batch 2–3 per tick** |
| Gemini key | Not yet created — setup steps included (§11) |

---

## 2. The key architectural insight

Publishing **does not** require logging into the CMS UI or any browser automation.

- The public article page renders a single DB row's `content_html` (`src/app/(public)/blog/[slug]/page.tsx`).
- "Published" = a row in `posts` with `status = 'published'`.
- A **service-role Supabase client already exists** (`createServiceClient()` in `src/lib/supabase/server.ts`) that bypasses RLS/auth for trusted server jobs.

So the automation **inserts a published row directly** with the service key. Same result as a human posting in the CMS, but zero UI, zero login, zero fragility. Pages go live within ~60s (ISR `revalidate = 60`), and we also trigger on-demand revalidation for instant publish.

---

## 3. End-to-end flow

```
Google Sheet  (CEO fills: title, keywords, category, notes, …)
   │
External cron (every ~5 min)  ──GET w/ secret──►  /api/cron/generate-posts
   │
Each invocation (a "tick"):
  1. SYNC: pull sheet rows → upsert any new ones into `content_jobs` as "pending"
  2. CLAIM: atomically grab a small batch of pending jobs → mark "processing"
            (Postgres FOR UPDATE SKIP LOCKED → safe even if ticks overlap)
  3. GENERATE: Gemini writes structured JSON (html, excerpt, meta, faqs, tags, slug, image prompt)
  4. IMAGE: Gemini generates featured image → upload to Supabase Storage → public URL
  5. SANITIZE: clean the AI HTML (allow-list) before storing
  6. PUBLISH: insert `posts` row (status=published) via SERVICE ROLE + link category/tags
  7. REVALIDATE: /blog + /blog/[slug] → live immediately
  8. RECORD: mark job "done" (+ post_id, url) OR "failed" (+ error, attempts++)
             write the same status back to the Sheet for human visibility
```

Because 100 articles can't be made in one serverless call (Vercel function time limit), the worker processes a **small batch per tick** and the frequent external cron drives it through the full 100 across the day. The `content_jobs` ledger guarantees no double-posting and automatic resume.

---

## 4. Why batching (critical at 100/day)

- A single serverless function can't run for ~60+ minutes. So we never "loop 100 in one request".
- Instead: **BATCH_SIZE small (default 2–3)** per tick, **cron every 3–5 min** (≈ 288–144 ticks/day → capacity 500–800/day, far above 100).
- Once the day's 100 are done, extra ticks are instant no-ops (nothing pending).
- Per-tick time budget stays under the platform limit (e.g. batch 2 × ~30s ≈ 60s).
- `BATCH_SIZE` and cron interval are config — tune to your platform's function timeout.

---

## 5. Data model

### 5.1 New table: `content_jobs` (the durable ledger)

```sql
create table public.content_jobs (
  id           uuid primary key default gen_random_uuid(),
  source_key   text unique not null,          -- stable id from sheet row (or hash of title) → dedupe
  sheet_row    int,                            -- row number for write-back
  title        text not null,
  keywords     text,
  category     text,
  tags         text,                           -- comma-separated
  notes        text,                           -- optional tone/instructions
  status       text not null default 'pending' -- pending | processing | done | failed
               check (status in ('pending','processing','done','failed')),
  attempts     int  not null default 0,
  max_attempts int  not null default 3,
  error        text,
  post_id      uuid references public.posts(id) on delete set null,
  post_url     text,
  claimed_at   timestamptz,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index on public.content_jobs (status, created_at);
```

### 5.2 Race-safe claim function (RPC)

```sql
create or replace function public.claim_content_jobs(batch int)
returns setof public.content_jobs
language plpgsql as $$
begin
  return query
  update public.content_jobs cj
     set status = 'processing', claimed_at = now(), attempts = attempts + 1, updated_at = now()
   where cj.id in (
     select id from public.content_jobs
      where status = 'pending' and attempts < max_attempts
      order by created_at
      limit batch
      for update skip lock  -- (use: for update skip locked)
   )
  returning cj.*;
end; $$;
```
> Use `for update skip locked` (typo-guard above). This makes overlapping cron ticks safe.

### 5.3 Google Sheet columns

| Column | Filled by | Purpose |
|---|---|---|
| `id` | CEO (optional) | Stable key; if blank we hash the title |
| `title` | CEO **(required)** | Article topic/headline |
| `keywords` | CEO (optional) | Target SEO keywords (comma-separated) |
| `category` | CEO (optional) | Maps to a `categories` row (created if missing) |
| `tags` | CEO (optional) | Comma-separated tags |
| `notes` | CEO (optional) | Tone / angle / "must include X" |
| `image_url` | CEO **(required to queue)** | Google Drive share link or direct image URL; row ignored until filled |
| `status` | **system writes** | pending → processing → published / failed |
| `post_url` | **system writes** | Live URL on success |
| `error` | **system writes** | Reason on failure |
| `processed_at` | **system writes** | Timestamp |

### 5.4 One-time seed
- A **system author** row in `authors` (e.g. "Revue Editorial") → `SYSTEM_AUTHOR_ID`.
- Categories are auto-created on demand from the sheet's `category` value.

---

## 6. Files to add (all inside `revue-cms`)

```
src/
  lib/automation/
    sheets.ts        # read pending rows + write status back (Apps Script webhook)
    generate.ts      # Gemini text → validated structured JSON (retries, uniqueness)
    images.ts        # sheet image_url → download, WebP, Supabase Storage upload
    publish.ts       # insert published post (service role) + tags/category + revalidate
    sanitize.ts      # allow-list HTML cleaning of AI output
    types.ts         # shared types/zod schemas
  app/api/cron/generate-posts/
    route.ts         # secured batch worker (orchestrates 1 tick)
supabase/
    automation.sql   # content_jobs table + claim RPC + system author seed
docs/
    BLOG_AUTOMATION_PLAN.md   # this file
```

---

## 7. Gemini generation spec

- **Text model:** `gemini-2.5-flash-lite` (structured JSON output).
- **Images:** CEO supplies `image_url` in the sheet (Google Drive or direct URL). No AI image generation.
- **Structured output:** request `responseMimeType: application/json` with a `responseSchema` so the model returns exactly:

```jsonc
{
  "title": "string",            // refined headline
  "slug": "string",             // url-safe; we ensure uniqueness
  "excerpt": "string",          // 1-2 sentence summary
  "content_html": "string",     // full article body (h2/h3, p, ul/ol, blockquote, etc.)
  "meta_title": "string",       // <= 60 chars
  "meta_description": "string", // <= 155 chars
  "focus_keyword": "string",
  "tags": ["string"],
  "faqs": [{ "question": "string", "answer": "string" }]
}
```

- **Prompt guardrails:** target keywords, **1500–2500 words**, and the **Revue house voice** modeled on a real published post — direct/contrarian hook, short punchy one-line paragraphs, numbered operational deep-dives (`<h2>`/`<h3>` + `<ul>`), a natural **"Where Revue Fits In"** section, and a reflective **"Final Thought"** close. Factual, no fake stats, restricted HTML tag set.
- **Validation:** parse with Zod; retry up to `max_attempts` on invalid/empty output or rate-limit.
- **Reading time:** computed via existing `calcReadingTime(content_html)`.
- **Slug uniqueness:** if slug exists, append a short suffix.

---

## 8. Image pipeline

CEO pastes a **Google Drive share link** or direct image URL in column `image_url`. Rows without `image_url` are **skipped** (safe while the CEO is still editing).

1. Read `image_url` from the sheet row.
2. Download the image (Drive links converted to direct download automatically).
3. Compress to **WebP**, target **16:9 (~1200×675)**.
4. Upload to Supabase Storage `media` bucket (`auto/<slug>.webp`).
5. Public URL → `featured_image` and `og_image` on the post.
6. If download fails, the article **still publishes** without an image (logged as a warning).

> Image cost: **$0** (CEO-supplied). Text only: ~$0.003/article via Flash-Lite.

---

## 9. Publishing logic

- Resolve/create `category_id` from sheet `category`.
- Insert into `posts` via **service-role client**: `status='published'`, `published_at=now()`, `author_id=SYSTEM_AUTHOR_ID`, all SEO fields, `faqs`, `featured_image`, `og_image`, `reading_time`.
- Resolve/create tags → insert `post_tags`.
- `revalidatePath('/blog')`, `revalidatePath('/blog/<slug>')`, `revalidatePath('/sitemap.xml')`.

### 9.1 Drip pacing (spread across 24h)

Instead of dumping all 100 in the first ~3 hours, the worker **rate-limits how many it publishes by time of day**:

```
DAILY_TARGET = 5   (start; raise to 100 later — no code change, just env)
allowed_by_now = floor( (seconds_since_local_midnight / 86400) * DAILY_TARGET )
published_today = count(content_jobs where status='done' and done today)
to_publish_this_tick = clamp( allowed_by_now - published_today , 0 , BATCH_SIZE )
```

At 5/day that's roughly **1 article every ~4.8 hours**, evenly across the day. (At 100/day it becomes ~1 every 14 min.) If the worker falls behind (outage), it catches up on later ticks. Each post still gets `published_at = now()` at its real publish moment (no future-dating), which keeps the public single-post page, sitemap, and RSS correct.

### 9.2 Daily safety cap

A hard `DAILY_CAP = 10` (initial) is checked before any generation. Once the cap of jobs reach `done` in a local day, further ticks are no-ops until the next day — protects against runaway Gemini/image spend if the sheet is accidentally overfilled. Raise it alongside `DAILY_TARGET` when scaling up.

---

## 10. Security & robustness

- **Endpoint auth:** require `Authorization: Bearer <CRON_SECRET>` (constant-time compare). Reject otherwise. This is the only thing standing between the internet and your auto-publisher, so the secret must be long/random.
- **HTML sanitization:** AI HTML is cleaned through an allow-list (`sanitize.ts`) before storage, since it's rendered via `dangerouslySetInnerHTML`. Prevents script/style injection.
- **Idempotency:** `source_key` unique + status state machine → a row is never published twice, even with overlapping ticks.
- **Failure handling:** on error, `status='failed'`, store `error`, increment `attempts`; retried until `max_attempts`, then left as `failed` (visible in sheet + table). The tick continues with other jobs.
- **Email alerts:** when a tick produces any newly-`failed` (max-attempts-exhausted) jobs, the worker calls the Apps Script webhook with `action: 'alert'`, and Apps Script emails a failure summary via Google's built-in `MailApp` (free, no extra service/API key) to `ALERT_EMAIL`.
- **Rate limits:** small batch + retry/backoff stays within Gemini paid-tier limits.
- **Observability:** `content_jobs` is a full audit log (who/when/result/error). Optional: a tiny `/cms` page later to view failures.

---

## 11. Setup steps (one-time)

### 11.1 Gemini API key with billing
1. Go to **Google AI Studio** → create an API key.
2. Link it to a **Google Cloud project with billing enabled** (free tier rate limits won't sustain 100/day).
3. Confirm access to `gemini-2.5-flash-lite` (text) and `imagen-4.0-fast-generate-001` (images).
4. Put the key in env as `GEMINI_API_KEY`.

### 11.2 Google Sheet + Apps Script webhook
1. Create the sheet with the columns in §5.3.
2. Extensions → Apps Script. Add a `doGet` (return pending rows as JSON), a `doPost` (update a row's status/url/error by `id`/row), and an `action:'alert'` branch that emails a failure summary via `MailApp.sendEmail(ALERT_EMAIL, ...)`.
3. Deploy as a **Web App** (execute as you, access: anyone with the link). Copy the URL → `GOOGLE_SHEETS_WEBHOOK_URL`.
4. (Apps Script code will be provided during implementation.)

### 11.3 External cron
- **Option A — cron-job.org:** create a job → URL `https://<site>/api/cron/generate-posts` → add header `Authorization: Bearer <CRON_SECRET>` → schedule every 5 min.
- **Option B — GitHub Action:**
```yaml
name: blog-automation
on:
  schedule: [{ cron: '*/5 * * * *' }]   # every 5 min
jobs:
  tick:
    runs-on: ubuntu-latest
    steps:
      - run: |
          curl -fsS -X POST "$URL" -H "Authorization: Bearer $SECRET"
        env:
          URL: ${{ secrets.AUTOMATION_URL }}
          SECRET: ${{ secrets.CRON_SECRET }}
```

### 11.4 Environment variables (Vercel + `.env.local`)
```
GEMINI_API_KEY=...
CRON_SECRET=<long-random-string>
GOOGLE_SHEETS_WEBHOOK_URL=https://script.google.com/macros/s/.../exec
SYSTEM_AUTHOR_ID=<uuid of seeded author>   # or auto-resolved by slug
ALERT_EMAIL=ceo@revuesuite.com             # where failure summaries are sent
DAILY_TARGET=5                              # drip pacing target (start small; raise to 100 later)
DAILY_CAP=10                               # hard safety cap (raise alongside DAILY_TARGET)
BATCH_SIZE=2                                # articles per tick (Hobby-safe)
# already present: NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, NEXT_PUBLIC_SITE_URL
```

---

## 12. Cost summary (at 100/day, with AI images — accepted)

| Item | At **5/day** (start) | At **100/day** (scaled) |
|---|---|---|
| Gemini text (Flash-Lite) | ~$0.30 | ~$5–10 |
| Gemini AI images (~$0.04 each) | ~$6 | ~$120 |
| Supabase storage/egress | free tier | ~$25 (Pro) |
| Hosting + external cron | $0 | $0 |
| **Total** | **~$6–7/mo** | **~$150–155/mo** |

> Biggest lever if you ever want to cut cost: switch images to free Unsplash-by-keyword (~$5–10/mo total). One flag change.

---

## 13. SEO quality safeguard (recommended, not blocking)

100 fully-AI articles/day can trip Google's "scaled content abuse" policy. Mitigations baked into prompts/flow:
- Strong, specific prompts (keywords, structure, factual tone, no fluff).
- Uniqueness guard (avoid near-duplicate slugs/titles).
- FAQs + JSON-LD already supported → richer pages.
- Consider a light human spot-check of `failed`/low-quality items via the sheet.

---

## 14. Implementation phases / checklist

- [ ] **P0 — DB:** run `automation.sql` (content_jobs + claim RPC + seed system author).
- [ ] **P1 — Sheets lib:** `sheets.ts` read/write + Apps Script deployed.
- [ ] **P2 — Generate lib:** `generate.ts` Gemini structured output + Zod validation + retries.
- [ ] **P3 — Sanitize:** `sanitize.ts` allow-list cleaner.
- [ ] **P4 — Images:** `images.ts` Gemini image → Storage upload.
- [ ] **P5 — Publish:** `publish.ts` service-role insert + tags/category + revalidate.
- [ ] **P6 — Worker:** `route.ts` sync → claim → generate → image → publish → record, secured by `CRON_SECRET`.
- [ ] **P7 — Cron:** external cron configured + env vars set.
- [ ] **P8 — Verify:** seed a few sheet rows, run a tick manually, confirm live posts + sheet write-back + failure path.

---

## 15. Open risks

| Risk | Mitigation |
|---|---|
| Vercel function timeout at high batch | Keep `BATCH_SIZE` small (2–3); rely on frequent cron |
| Gemini rate limits / outages | Retry + backoff; jobs stay `pending`/`failed` and resume next tick |
| Storage growth/egress | Supabase Pro; WebP compression; periodic pruning |
| AI hallucination / off-brand | Prompt guardrails + `notes` column + optional spot-checks |
| Secret leak → spam publishing | Long random `CRON_SECRET`; rotate if exposed |
| Google scaled-content penalty | Quality prompts, uniqueness, reasonable internal linking |
```

# Revue Blog Automation — Project Documentation

> **Use this doc for:** resume/portfolio entries, case-study write-ups, and a future technical blog post.
>
> **Live product:** [Revue Blog](https://revue-blog.vercel.app) · **Company site:** [revuesuite.com](https://revuesuite.com)

---

## One-liner (elevator pitch)

Built a **fully autonomous SEO blog pipeline** for Revue: the CEO adds rows to a Google Sheet, and a scheduled serverless worker reads them, generates long-form articles with **Google Gemini**, imports featured images from **Google Drive**, and publishes directly to **Supabase** — no CMS login, no manual posting, no human review in the loop.

---

## Problem

Revue needed consistent blog content for SEO and thought leadership, but manual writing and CMS publishing does not scale. The goal was a **hands-off pipeline** where non-technical stakeholders could queue articles in a familiar tool (Google Sheets) while engineering owned reliability, cost control, and quality guardrails.

---

## Solution (what we built)

An **automated programmatic-SEO content pipeline** (sometimes called AI content automation or auto-blogging) with:

| Layer | Technology |
|-------|------------|
| Content queue (human input) | Google Sheets |
| Sheet API | Google Apps Script Web App |
| Scheduler | [cron-job.org](https://cron-job.org) → POST every 30 min |
| Orchestrator | Next.js API route on Vercel (`/api/cron/generate-posts`) |
| Job ledger | Supabase Postgres (`content_jobs` table + atomic claim RPC) |
| AI text | Google Gemini (`gemini-2.5-flash-lite`) |
| Featured images | CEO-supplied Google Drive URLs (no AI image generation) |
| Publishing | Supabase service-role insert into `posts` |
| HTML safety | Allow-list sanitization (`sanitize-html`) |
| Image processing | `sharp` → WebP upload to Supabase Storage |

---

## Architecture

```
┌─────────────────────────────────────────────────────────────────┐
│  CEO / Editor                                                    │
│  Google Sheet ("Articles" tab)                                   │
│  Fills: title, image_url, optional prompt/keywords/tags/notes    │
└────────────────────────────┬────────────────────────────────────┘
                             │ read / write-back (status, post_url)
                             ▼
┌─────────────────────────────────────────────────────────────────┐
│  Google Apps Script Web App                                      │
│  GET  ?action=pending  → rows ready to process                   │
│  POST action=update    → write status back to sheet              │
└────────────────────────────┬────────────────────────────────────┘
                             │
                             ▼
┌─────────────────────────────────────────────────────────────────┐
│  cron-job.org (every 30 min)                                     │
│  POST /api/cron/generate-posts  +  Bearer CRON_SECRET           │
└────────────────────────────┬────────────────────────────────────┘
                             │
                             ▼
┌─────────────────────────────────────────────────────────────────┐
│  Vercel Serverless Worker (max 60s, Node.js)                     │
│  src/lib/automation/worker.ts                                    │
│                                                                  │
│  1. SYNC    sheet rows → content_jobs ledger (dedupe by source_key)│
│  2. DRIP    pace publishes across 24h (DAILY_TARGET / DAILY_CAP) │
│  3. CLAIM   atomic batch via Postgres RPC (SKIP LOCKED)          │
│  4. GENERATE Gemini → structured JSON (title, html, meta, FAQs…) │
│  5. IMAGE   download Drive URL → SSRF-safe → WebP → Storage      │
│  6. SANITIZE allow-list HTML                                     │
│  7. PUBLISH insert published post via service role               │
│  8. RECORD  update ledger + write-back to sheet                  │
└────────────────────────────┬────────────────────────────────────┘
                             │
                             ▼
┌─────────────────────────────────────────────────────────────────┐
│  Supabase                                                        │
│  content_jobs (ledger) · posts · categories · tags · media       │
└────────────────────────────┬────────────────────────────────────┘
                             │
                             ▼
                    Live blog pages (/blog/[slug])
```

---

## Key design decisions

### 1. Publish without the CMS UI

The public blog renders `posts.content_html` from the database. **Published = a row with `status = 'published'`.** The automation uses an existing **Supabase service-role client** to insert posts directly — same outcome as a human using the CMS, but no browser automation, no session cookies, no fragility.

### 2. Durable job ledger (not “fire and forget”)

Sheet rows alone are not enough for reliability. A **`content_jobs`** table in Postgres acts as the source of truth:

- **Dedupe** via stable `source_key` (sheet `id` or `title:<slug>`)
- **Atomic claiming** with `FOR UPDATE SKIP LOCKED` (safe when cron ticks overlap)
- **Retry / failure tracking** with attempt counts
- **Idempotent publish** — `post_id` saved before finalization so retries cannot double-post

### 3. Drip pacing + daily cap

Adding 10 rows does **not** publish all 10 on the next cron tick. Articles spread across the day:

```
allowed_by_now = ceil((seconds_since_UTC_midnight / 86400) × DAILY_TARGET)
to_publish     = min(BATCH_SIZE, allowed_by_now − published_today, DAILY_CAP − published_today)
```

Defaults: `DAILY_TARGET=10`, `DAILY_CAP=12`, `BATCH_SIZE=1–2`. Protects against runaway API spend if the sheet is overfilled.

### 4. Two-layer prompting

| Layer | Source | Purpose |
|-------|--------|---------|
| **System prompt** | Fixed in code (`generate.ts`) | Revue voice, JSON schema, no fake stats, brand rules |
| **Article prompt** | Optional sheet column `prompt` | Per-article instructions from the CEO |

If `prompt` is empty, generation still works — Gemini uses title, keywords, notes, and the default article structure.

### 5. CEO-supplied images (not AI-generated)

Featured images come from a **Google Drive share link** in `image_url`. The worker downloads, validates (SSRF guards, size limits), converts to WebP, and uploads to Supabase Storage with **unique paths** (`auto/{slug}-{jobId}.webp`) to avoid overwrites.

Rows without `image_url` are **skipped** until the link is added — intentional so drafts can sit half-finished.

### 6. Google Sheets as the “CMS for editors”

Non-engineers already know spreadsheets. Apps Script exposes a simple webhook:

- **Read:** pending rows with title + image_url
- **Write:** `status`, `post_url`, `error`, `processed_at`

Failures are visible in the sheet without opening Vercel logs.

---

## Google Sheet schema

```
id | title | keywords | category | tags | notes | prompt | image_url | status | post_url | error | processed_at
```

| Column | Who fills | Required |
|--------|-----------|----------|
| title | CEO | Yes |
| image_url | CEO (public Drive file link) | Yes (before processing) |
| prompt | CEO | No |
| keywords, category, tags, notes | CEO | No |
| status, post_url, error, processed_at | System | — |

---

## Code map

All automation code lives under `Blog/Revue-cms/revue-cms/`:

| Path | Responsibility |
|------|----------------|
| `src/app/api/cron/generate-posts/route.ts` | Secured cron entrypoint (`CRON_SECRET`, 60s max) |
| `src/lib/automation/worker.ts` | Orchestrator: sync → drip → claim → process |
| `src/lib/automation/sheets.ts` | Apps Script webhook I/O |
| `src/lib/automation/generate.ts` | Gemini text + prompts + Zod validation |
| `src/lib/automation/images.ts` | Drive download, SSRF guards, WebP upload |
| `src/lib/automation/sanitize.ts` | HTML allow-list cleaning |
| `src/lib/automation/publish.ts` | Service-role post insert + tags/category |
| `src/lib/automation/types.ts` | Shared TypeScript types |
| `supabase/automation.sql` | `content_jobs` table + claim RPC + system author |
| `docs/google-apps-script.gs` | Sheet webhook (deploy separately) |

---

## Security

- **Cron endpoint:** `Authorization: Bearer <CRON_SECRET>` with timing-safe comparison
- **Sheet webhook:** shared secret on every Apps Script request
- **Image fetch:** blocks private IPs, credentials in URLs, oversized files; manual redirect handling
- **Secrets:** never committed; stored in Vercel env vars
- **Publishing:** service-role key server-side only

---

## Operational config (production)

| Setting | Typical value | Notes |
|---------|---------------|-------|
| Cron interval | 30 minutes | cron-job.org |
| Cron URL | `https://revue-blog.vercel.app/api/cron/generate-posts` | No trailing slash |
| `DAILY_TARGET` | 10 | ~1 article every 2.4h |
| `DAILY_CAP` | 12 | Hard safety limit |
| `BATCH_SIZE` | 1–2 | Keep under Vercel 60s timeout |
| Gemini model | `gemini-2.5-flash-lite` | ~$0.004/article text |
| Vercel `maxDuration` | 60s | Hobby plan limit |

### Known ops quirk

cron-job.org free tier times out at **30 seconds** while article generation can take **30–60s**. The job may show **Failed (timeout)** in cron-job.org even when Vercel completes successfully. Verify via sheet write-back and Vercel logs, not only cron-job.org status.

---

## Cost estimate (at scale)

Rough monthly at **100 articles/day** (text only, CEO images):

| Item | ~Cost/month |
|------|-------------|
| Gemini text | ~$12 |
| Images | $0 (sheet-supplied) |
| Supabase | ~$25 |
| Vercel + cron-job.org | $0 (Hobby/free) |
| **Total** | **~$35–40/month** |

Per article (AI text only): **~$0.004**.

---

## Challenges solved (good blog angles)

1. **Serverless time limits** — Cannot loop 100 articles in one function call. Solution: small `BATCH_SIZE` + frequent cron + durable ledger.

2. **Double-posting on retry** — If publish succeeds but sheet write-back fails, a naive retry creates duplicates. Solution: persist `post_id` immediately, resume finalization on next tick.

3. **SSRF on image URLs** — User-supplied URLs are dangerous. Solution: host blocklist, no credentials, manual redirect validation, streaming size cap.

4. **Google multi-account browser redirects** — Apps Script URLs with `/u/3/` break in browser. Server-side `fetch` with `-L` works; document for operators.

5. **Spreadsheet as queue without race conditions** — Sheet is human-visible; Postgres ledger + `SKIP LOCKED` is machine-reliable.

6. **Quality vs automation** — Layered prompts (system + per-row), HTML sanitization, structured JSON output with Zod, brand-specific article structure baked into prompts.

7. **Cost control** — Drip pacing + daily cap prevents accidental 500-row sheet from burning API credits overnight.

---

## Results / proof points

- End-to-end tested: sheet row → cron → live blog post with featured image
- Per-article **prompt** column verified (custom instructions reflected in output)
- Write-back to sheet: `published`, `post_url`, `processed_at`
- Example live URL pattern: `https://revuesuite.com/blog/{slug}`

---

## Resume bullets (copy-paste starters)

Pick 2–3 and tune to your voice:

- Built an autonomous SEO blog pipeline for a B2B SaaS product using **Next.js**, **Supabase**, **Google Gemini**, and **Google Sheets**, enabling non-technical stakeholders to queue content without touching a CMS.

- Designed a **Postgres-backed job ledger** with atomic `SKIP LOCKED` claiming to prevent duplicate publishes across overlapping serverless cron invocations.

- Implemented **drip-paced publishing** and daily caps to control AI API spend when scaling from 10 to 100+ articles/day via environment variables only.

- Hardened user-supplied image ingestion with **SSRF protection**, redirect validation, and WebP optimization before upload to **Supabase Storage**.

- Integrated **Google Apps Script** as a bidirectional webhook for spreadsheet-based content ops (read queue, write status/errors back to editors).

---

## Blog post outline (suggested title ideas)

**Title options:**

- *How I Built a Hands-Off AI Blog Pipeline with Google Sheets and Serverless*
- *From Spreadsheet to Published Post: Automating SEO Content Without a CMS Login*
- *Building Reliable AI Content Automation on Vercel’s 60-Second Limit*

**Suggested structure:**

1. **Hook** — “Our CEO wanted to publish blog posts from a spreadsheet. I said yes — then had to solve serverless timeouts, double-posting, and SSRF.”
2. **Problem & constraints** — No manual CMS, Vercel Hobby 60s, cost control, non-technical editors
3. **Architecture diagram** — Sheet → Apps Script → Cron → Worker → Supabase (use diagram from this doc)
4. **The insight** — Publishing is just a database insert with a service role
5. **The ledger pattern** — Why sheets alone aren’t enough; `content_jobs` + atomic claim
6. **Drip pacing** — Why 10 rows ≠ 10 instant publishes
7. **Prompt engineering** — System prompt vs per-row `prompt` column
8. **Security** — SSRF, secrets, sanitization
9. **Ops war stories** — Gemini credits, cron 30s timeout vs 60s generation, `/u/3/` redirect
10. **Cost & scale** — $0.004/article, path to 100/day
11. **What I’d do differently** — e.g. Vercel Cron Pro, queue service, preview mode, human approval optional gate
12. **CTA** — Link to Revue / repo (if public)

**Tone tip:** Position as *engineering for business outcomes* (SEO, editor UX, cost control), not “AI replaces writers.”

---

## Setup checklist (for future you)

- [ ] Run `supabase/automation.sql` (includes `prompt` column migration)
- [ ] Create Google Sheet with headers (see schema above)
- [ ] Deploy `docs/google-apps-script.gs` as Web App (Anyone, Execute as Me)
- [ ] Set Vercel env: `CRON_SECRET`, `GOOGLE_SHEETS_*`, `GEMINI_API_KEY`, Supabase keys
- [ ] Create cron-job.org POST job → `/api/cron/generate-posts`
- [ ] Test: curl Apps Script pending → curl cron → verify sheet + live URL

See also: `docs/BLOG_AUTOMATION_PLAN.md` (internal spec, partially outdated on images/volume).

---

## Tech stack summary (for portfolio tags)

`Next.js` · `TypeScript` · `Supabase` · `PostgreSQL` · `Google Gemini` · `Google Apps Script` · `Google Sheets` · `Vercel Serverless` · `sharp` · `Zod` · `sanitize-html` · `cron-job.org` · `Programmatic SEO` · `Content Automation`

---

*Last updated: June 2026 — reflects production implementation with sheet-supplied images and optional per-row prompt column.*

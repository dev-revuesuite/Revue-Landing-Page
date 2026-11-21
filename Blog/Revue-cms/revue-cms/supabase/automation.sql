-- ============================================================
-- Blog Automation — Phase 0 schema
-- Run this once in the Supabase SQL editor (or via CLI).
-- Creates: content_jobs ledger, a race-safe claim function,
-- an updated_at trigger, and seeds the system author.
-- Safe to re-run (idempotent).
-- ============================================================

-- ---------- 1. content_jobs ledger ----------
create table if not exists public.content_jobs (
  id           uuid primary key default gen_random_uuid(),
  source_key   text unique not null,            -- stable id from sheet row (or hash of title) → dedupe
  sheet_row    int,                             -- row number in the sheet, for write-back
  title        text not null,
  keywords     text,
  category     text,
  tags         text,                            -- comma-separated
  notes        text,                            -- optional extra notes
  prompt       text,                            -- per-article prompt (combined with system prompt)
  image_url    text,                            -- CEO-supplied featured image URL
  status       text not null default 'pending'
               check (status in ('pending','processing','done','failed')),
  attempts     int  not null default 0,
  max_attempts int  not null default 3,
  error        text,
  post_id      uuid references public.posts(id) on delete set null,
  post_url     text,
  claimed_at   timestamptz,
  completed_at timestamptz,                      -- set when status becomes 'done' (used for daily drip pacing)
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create index if not exists content_jobs_status_created_idx
  on public.content_jobs (status, created_at);

create index if not exists content_jobs_completed_idx
  on public.content_jobs (completed_at);

-- Lock the table down: only the service role (which bypasses RLS) may touch it.
alter table public.content_jobs enable row level security;
-- (No policies added on purpose → anon/auth clients get zero access.)

-- ---------- 2. updated_at trigger ----------
create or replace function public.set_updated_at()
returns trigger
language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end; $$;

drop trigger if exists content_jobs_set_updated_at on public.content_jobs;
create trigger content_jobs_set_updated_at
  before update on public.content_jobs
  for each row execute function public.set_updated_at();

-- ---------- 3. Race-safe claim function ----------
-- Atomically grabs up to `batch` pending jobs and marks them 'processing'.
-- FOR UPDATE SKIP LOCKED means overlapping cron ticks never grab the same row.
create or replace function public.claim_content_jobs(batch int)
returns setof public.content_jobs
language plpgsql
security definer
set search_path = public
as $$
begin
  return query
  update public.content_jobs cj
     set status     = 'processing',
         claimed_at = now(),
         attempts   = cj.attempts + 1
   where cj.id in (
     select c.id
       from public.content_jobs c
      where c.status = 'pending'
        and c.attempts < c.max_attempts
      order by c.created_at
      limit greatest(batch, 0)
      for update skip locked
   )
  returning cj.*;
end; $$;

revoke all on function public.claim_content_jobs(int) from public, anon, authenticated;
grant execute on function public.claim_content_jobs(int) to service_role;

-- ---------- 3b. image_url column (safe if table already existed) ----------
alter table public.content_jobs
  add column if not exists image_url text;

alter table public.content_jobs
  add column if not exists prompt text;

-- ---------- 4. Seed the system author ----------
-- The automation publishes every post under this author.
insert into public.authors (name, slug, bio)
select 'Revue Editorial',
       'revue-editorial',
       'Insights on quality, collaboration, and the craft of running a creative team — from the Revue team.'
where not exists (
  select 1 from public.authors where slug = 'revue-editorial'
);

-- Show the resulting author id (optional: copy into SYSTEM_AUTHOR_ID env if you prefer pinning it).
select id as system_author_id, name, slug
  from public.authors
 where slug = 'revue-editorial';

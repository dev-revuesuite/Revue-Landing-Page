-- ============================================================
-- Blog Automation — Path 1 pipeline migration
-- Run once in Supabase SQL Editor AFTER pausing cron-job.org.
-- Safe to re-run (idempotent).
-- ============================================================

-- ---------- 1. Pipeline columns ----------
alter table public.content_jobs
  add column if not exists step text not null default 'pending';

alter table public.content_jobs
  add column if not exists draft_json jsonb;

alter table public.content_jobs
  add column if not exists featured_image_url text;

-- ---------- 2. Migrate existing rows ----------
update public.content_jobs
   set step = 'done'
 where status = 'done' and step = 'pending';

update public.content_jobs
   set step = 'failed'
 where status = 'failed' and step not in ('done', 'failed');

update public.content_jobs
   set step = 'image_ready'
 where status = 'processing'
   and post_id is null
   and draft_json is not null
   and featured_image_url is not null;

update public.content_jobs
   set step = 'draft_ready'
 where status = 'processing'
   and post_id is null
   and draft_json is not null
   and featured_image_url is null;

update public.content_jobs
   set step = 'pending'
 where status = 'processing'
   and post_id is null
   and draft_json is null;

update public.content_jobs
   set status = 'pending'
 where step in ('pending', 'draft_ready', 'image_ready')
   and status = 'processing';

create index if not exists content_jobs_step_created_idx
  on public.content_jobs (step, created_at);

-- ---------- 3. Claim one job for the next pipeline step ----------
-- Priority: finish publish → image → new generate (when allow_new).
create or replace function public.claim_next_pipeline_job(allow_new boolean)
returns setof public.content_jobs
language plpgsql
security definer
set search_path = public
as $$
declare
  job_id uuid;
begin
  -- Publish step (fastest — finish in-progress articles first)
  select c.id into job_id
    from public.content_jobs c
   where c.step = 'image_ready'
     and c.attempts < c.max_attempts
   order by c.created_at
   limit 1
   for update skip locked;

  if job_id is not null then
    return query
      update public.content_jobs cj
         set step       = 'publishing',
             status     = 'processing',
             claimed_at = now()
       where cj.id = job_id
      returning cj.*;
    return;
  end if;

  -- Image step
  select c.id into job_id
    from public.content_jobs c
   where c.step = 'draft_ready'
     and c.attempts < c.max_attempts
   order by c.created_at
   limit 1
   for update skip locked;

  if job_id is not null then
    return query
      update public.content_jobs cj
         set step       = 'imaging',
             status     = 'processing',
             claimed_at = now()
       where cj.id = job_id
      returning cj.*;
    return;
  end if;

  -- Generate step (new articles — gated by drip in the worker)
  if allow_new then
    select c.id into job_id
      from public.content_jobs c
     where c.step = 'pending'
       and c.attempts < c.max_attempts
     order by c.created_at
     limit 1
     for update skip locked;

    if job_id is not null then
      return query
        update public.content_jobs cj
           set step       = 'generating',
               status     = 'processing',
               claimed_at = now()
         where cj.id = job_id
        returning cj.*;
    end if;
  end if;

  return;
end; $$;

revoke all on function public.claim_next_pipeline_job(boolean) from public, anon, authenticated;
grant execute on function public.claim_next_pipeline_job(boolean) to service_role;

-- Calls the `jobs` function the moment something is due (docs/production.md). Run once per
-- project, and again after changing it. The function's address and its secret are read from
-- Vault, where they are put by hand: vault.create_secret(<value>, 'jobs_url' | 'jobs_secret').
create extension if not exists pg_cron;
create extension if not exists pg_net;

create schema if not exists ops;
revoke all on schema ops from public;

create or replace function ops.call_jobs() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if exists (
    select 1 from public.jobs
    where done_at is null and failed_at is null and run_at <= now()
      and (locked_until is null or locked_until <= now())
  ) or exists (
    -- A row that keeps failing is tried every 30 seconds, not every second
    select 1 from public.outbox
    where processed_at is null
      and (attempts = 0 or extract(epoch from now())::bigint % 30 = 0)
  ) or not exists (
    -- The first call of a new database books the repeating jobs
    select 1 from public.jobs where key = 'every-sweep-pending'
  ) then
    perform net.http_post(
      url := (select decrypted_secret from vault.decrypted_secrets where name = 'jobs_url'),
      headers := jsonb_build_object(
        'content-type', 'application/json',
        'x-ordorago-jobs',
        (select decrypted_secret from vault.decrypted_secrets where name = 'jobs_secret')
      ),
      body := '{}'::jsonb
    );
  end if;
end $$;
revoke all on function ops.call_jobs() from public;

select cron.schedule('ordorago-jobs', '1 seconds', 'select ops.call_jobs()');
-- pg_cron writes a line for every run and never deletes one
select cron.schedule(
  'ordorago-cron-history',
  '17 * * * *',
  $$delete from cron.job_run_details where end_time < now() - interval '1 hour'$$
);

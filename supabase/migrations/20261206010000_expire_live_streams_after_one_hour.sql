-- Remove ended TIKORA live-stream records one hour after their end time.
-- Supabase provides pg_cron; the job runs independently of app clients.
create extension if not exists pg_cron with schema pg_catalog;

select cron.unschedule(jobid)
from cron.job
where jobname = 'tikora-delete-expired-live-streams';

select cron.schedule(
  'tikora-delete-expired-live-streams',
  '* * * * *',
  $job$
    delete from public.live_streams
    where status = 'ended'
      and ended_at is not null
      and ended_at <= now() - interval '1 hour';
  $job$
);

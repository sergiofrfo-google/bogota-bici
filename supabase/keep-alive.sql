-- Keep-alive heartbeat (applied 2026-12-25 as migration keep_alive_heartbeat).
-- The free plan pauses projects with "too few user queries" over 7 days. One read a day was not enough
-- (Supabase sent pause warnings on 2026-12-10 and 2026-12-25), so the keep-awake workflow now calls
-- keep_alive() (a small write) plus list_reports several times a day.
create table if not exists public.heartbeat (
  id int primary key default 1 check (id = 1),
  beats bigint not null default 0,
  last_beat timestamptz not null default now()
);
alter table public.heartbeat enable row level security; -- no policies: only the function below touches it
insert into public.heartbeat (id) values (1) on conflict do nothing;

-- Writes at most once every 10 minutes (migration keep_alive_rate_limit), so public callers can't
-- generate unbounded write load; extra calls just return the last beat.
create or replace function public.keep_alive()
returns timestamptz
language sql
security definer
set search_path = public
as $$
  with w as (
    update public.heartbeat set beats = beats + 1, last_beat = now()
    where id = 1 and last_beat < now() - interval '10 minutes'
    returning last_beat
  )
  select coalesce((select last_beat from w), (select last_beat from public.heartbeat where id = 1));
$$;
revoke all on function public.keep_alive() from public;
grant execute on function public.keep_alive() to anon, authenticated;

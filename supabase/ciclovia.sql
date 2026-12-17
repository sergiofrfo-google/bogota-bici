-- v0.7 (menu + Ciclovía): applied to the live project as migration 'ciclovia_menu_analytics'.
-- Rides ridden on the "Por la Ciclovía" route are logged with mode 'cv'; new usage events are accepted.
alter table public.rides drop constraint if exists rides_mode_check;
alter table public.rides add constraint rides_mode_check check (mode in ('infra','balanced','fast','cv'));

create or replace function public.log_events(p_device uuid, p_events jsonb)
returns int
language plpgsql volatile security definer set search_path = '' as $$
declare n int;
begin
  if p_device is null or jsonb_typeof(p_events) <> 'array' then raise exception 'bad request'; end if;
  if jsonb_array_length(p_events) > 50 then raise exception 'too many events'; end if;
  if (select count(*) from public.events where device = p_device and created_at > now() - interval '1 hour') >= 600 then
    raise exception 'rate_limited' using errcode = 'P0001';
  end if;
  insert into public.events (device, name, props, created_at)
  select p_device, e->>'n',
         case when jsonb_typeof(e->'p') = 'object' and length((e->'p')::text) <= 1000 then e->'p' else '{}'::jsonb end,
         -- events made offline keep their own time, if it is plausible
         case when (e->>'t') ~ '^[0-9]{13}$'
               and to_timestamp((e->>'t')::bigint / 1000.0) between now() - interval '7 days' and now() + interval '5 minutes'
              then to_timestamp((e->>'t')::bigint / 1000.0) else now() end
  from jsonb_array_elements(p_events) e
  where e->>'n' in ('app_open','route_search','route_fail','mode_pick','tramos_open','tramo_select','nav_start','nav_end',
                    'reroute','report_add','report_vote','report_popup','flag_stretch','idu_mismatch','services_open',
                    'place_open','via_add','save_route','share_route','install','lang','stats_off',
                    'loc_dialog','menu_open','cv_open','cv_plan','cv_route','cv_goto');
  get diagnostics n = row_count;
  return n;
end $$;

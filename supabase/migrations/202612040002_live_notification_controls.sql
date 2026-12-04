-- Additive live-notification controls. Existing notification rows are preserved.
alter table public.notifications
  add column if not exists dismissed_at timestamptz;

create or replace function public.notify_live_followers(p_live_id uuid)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  v_owner uuid;
  v_count integer := 0;
begin
  select user_id into v_owner
  from public.live_streams
  where id = p_live_id and status = 'live';

  if v_owner is null or v_owner <> auth.uid() then
    raise exception 'Not authorized to notify for this live stream';
  end if;

  insert into public.notifications (user_id, actor_id, type, reference_id, content)
  select f.follower_id, v_owner, 'live', p_live_id,
         coalesce(p.username, 'Takip ettiğin hesap') || ' canlı yayında'
  from public.follows f
  left join public.user_settings us on us.user_id = f.follower_id
  left join public.profiles p on p.id = v_owner
  where f.following_id = v_owner
    and coalesce(us.notifications_enabled, true) = true
    and coalesce(us.preferences ->> 'notifications_enabled', 'true') <> 'false'
    and coalesce(us.preferences ->> 'live_notifications_enabled', 'true') <> 'false'
    and not (coalesce(us.preferences -> 'muted_live_user_ids', '[]'::jsonb) ? v_owner::text)
  on conflict do nothing;

  get diagnostics v_count = row_count;
  return v_count;
end;
$function$;

grant execute on function public.notify_live_followers(uuid) to authenticated;

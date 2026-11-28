-- Username lookup is callable only by the Edge Function's service role.
create or replace function public.tikora_email_for_username(p_username text)
returns text
language sql
security definer
set search_path = ''
stable
as $$
  select u.email
  from auth.users u
  join public.profiles p on p.id = u.id
  where lower(p.username) = lower(trim(leading '@' from p_username))
  limit 1;
$$;

revoke all on function public.tikora_email_for_username(text) from public, anon, authenticated;
grant execute on function public.tikora_email_for_username(text) to service_role;

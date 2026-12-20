alter table public.follow_requests
  drop constraint if exists follow_requests_status_check;
alter table public.follow_requests
  add constraint follow_requests_status_check
  check (status in ('pending','accepted','rejected','cancelled'));

create or replace function public.cancel_follow_request(p_request_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare request_row public.follow_requests%rowtype;
begin
  if (select auth.uid()) is null then
    raise exception 'Oturum açman gerekiyor.';
  end if;
  select * into request_row
  from public.follow_requests
  where id=p_request_id and sender_id=(select auth.uid()) and status='pending'
  for update;
  if not found then
    raise exception 'İptal edilecek bekleyen takip isteği bulunamadı.';
  end if;
  update public.follow_requests
    set status='cancelled', updated_at=now()
    where id=request_row.id;
  delete from public.notifications
    where type='follow_request'
      and reference_id=request_row.id
      and user_id=request_row.receiver_id;
  return true;
end;
$$;
revoke all on function public.cancel_follow_request(uuid) from public, anon;
grant execute on function public.cancel_follow_request(uuid) to authenticated;

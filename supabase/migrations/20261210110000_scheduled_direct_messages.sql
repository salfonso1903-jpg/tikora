-- Restore scheduled direct messages without changing existing messages.
create table if not exists public.scheduled_messages (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references auth.users(id) on delete cascade,
  receiver_id uuid not null references auth.users(id) on delete cascade,
  body text not null check (char_length(btrim(body)) between 1 and 5000),
  scheduled_for timestamptz not null,
  status text not null default 'pending' check (status in ('pending','sent','cancelled')),
  sent_message_id uuid references public.messages(id) on delete set null,
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  check (sender_id <> receiver_id)
);
create index if not exists scheduled_messages_due_idx
  on public.scheduled_messages(status, scheduled_for) where status='pending';
create index if not exists scheduled_messages_sender_peer_idx
  on public.scheduled_messages(sender_id, receiver_id, scheduled_for) where status='pending';

alter table public.scheduled_messages enable row level security;
grant select on public.scheduled_messages to authenticated;
drop policy if exists "users read own scheduled messages" on public.scheduled_messages;
create policy "users read own scheduled messages"
  on public.scheduled_messages for select to authenticated
  using (sender_id = auth.uid());

create or replace function public.tikora_schedule_message(
  p_receiver_id uuid,
  p_body text,
  p_scheduled_for timestamptz
) returns uuid
language plpgsql security definer
set search_path=public,pg_temp
as $$
declare v_id uuid;
begin
  if auth.uid() is null then raise exception 'Oturum gerekli'; end if;
  if p_receiver_id is null or p_receiver_id = auth.uid() then raise exception 'Geçersiz alıcı'; end if;
  if p_body is null or char_length(btrim(p_body)) not between 1 and 5000 then raise exception 'Mesaj 1-5000 karakter olmalı'; end if;
  if p_scheduled_for is null or p_scheduled_for < now() + interval '1 minute' or p_scheduled_for > now() + interval '30 days' then
    raise exception 'Mesaj 1 dakika ile 30 gün arasına zamanlanabilir';
  end if;
  if not exists(select 1 from auth.users where id=p_receiver_id) then raise exception 'Alıcı bulunamadı'; end if;
  insert into public.scheduled_messages(sender_id,receiver_id,body,scheduled_for)
  values(auth.uid(),p_receiver_id,btrim(p_body),p_scheduled_for)
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.tikora_cancel_scheduled_message(p_message_id uuid)
returns void
language plpgsql security definer
set search_path=public,pg_temp
as $$
begin
  if auth.uid() is null then raise exception 'Oturum gerekli'; end if;
  update public.scheduled_messages
     set status='cancelled'
   where id=p_message_id and sender_id=auth.uid() and status='pending';
  if not found then raise exception 'Mesaj bulunamadı, gönderilmiş veya zaten iptal edilmiş'; end if;
end;
$$;

create or replace function public.tikora_dispatch_scheduled_messages()
returns integer
language plpgsql security definer
set search_path=public,pg_temp
as $$
declare item record; v_message_id uuid; v_count integer := 0;
begin
  for item in
    select id,sender_id,receiver_id,body
      from public.scheduled_messages
     where status='pending' and scheduled_for <= now()
     order by scheduled_for
     for update skip locked
  loop
    insert into public.messages(sender_id,receiver_id,body)
    values(item.sender_id,item.receiver_id,item.body)
    returning id into v_message_id;

    update public.scheduled_messages
       set status='sent',sent_message_id=v_message_id,sent_at=now()
     where id=item.id and status='pending';
    if found then v_count := v_count + 1; end if;
  end loop;
  return v_count;
end;
$$;

revoke all on function public.tikora_schedule_message(uuid,text,timestamptz) from public;
revoke all on function public.tikora_cancel_scheduled_message(uuid) from public;
revoke all on function public.tikora_dispatch_scheduled_messages() from public, anon, authenticated;
grant execute on function public.tikora_schedule_message(uuid,text,timestamptz) to authenticated;
grant execute on function public.tikora_cancel_scheduled_message(uuid) to authenticated;

-- Supabase supports pg_cron. The dispatcher runs once per minute even when the sender is offline.
create extension if not exists pg_cron with schema pg_catalog;
do $$
begin
  if exists(select 1 from cron.job where jobname='tikora-dispatch-scheduled-messages') then
    perform cron.unschedule('tikora-dispatch-scheduled-messages');
  end if;
  perform cron.schedule(
    'tikora-dispatch-scheduled-messages',
    '* * * * *',
    'select public.tikora_dispatch_scheduled_messages();'
  );
end;
$$;

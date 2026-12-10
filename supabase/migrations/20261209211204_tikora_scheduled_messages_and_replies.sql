alter table public.messages
  add column if not exists reply_to uuid references public.messages(id) on delete set null;

create table if not exists public.scheduled_messages (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references auth.users(id) on delete cascade,
  receiver_id uuid not null references auth.users(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 5000),
  send_at timestamptz not null,
  status text not null default 'scheduled' check (status in ('scheduled','sent','cancelled','failed')),
  sent_message_id uuid references public.messages(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint scheduled_messages_not_self check (sender_id <> receiver_id),
  constraint scheduled_messages_future check (send_at > created_at and send_at <= created_at + interval '30 days')
);

create index if not exists scheduled_messages_due_idx
  on public.scheduled_messages (send_at)
  where status = 'scheduled';
create index if not exists scheduled_messages_owner_idx
  on public.scheduled_messages (sender_id, receiver_id, send_at desc);

alter table public.scheduled_messages enable row level security;
grant select, insert, delete on public.scheduled_messages to authenticated;

drop policy if exists scheduled_messages_read_own on public.scheduled_messages;
create policy scheduled_messages_read_own
  on public.scheduled_messages for select to authenticated
  using (sender_id = (select auth.uid()));

drop policy if exists scheduled_messages_insert_own on public.scheduled_messages;
create policy scheduled_messages_insert_own
  on public.scheduled_messages for insert to authenticated
  with check (
    sender_id = (select auth.uid())
    and send_at > now()
    and send_at <= now() + interval '30 days'
    and private.tikora_can_send_message(receiver_id)
  );

drop policy if exists scheduled_messages_cancel_own on public.scheduled_messages;
create policy scheduled_messages_cancel_own
  on public.scheduled_messages for delete to authenticated
  using (sender_id = (select auth.uid()) and status = 'scheduled');

create or replace function private.dispatch_tikora_scheduled_messages()
returns integer
language plpgsql
security definer
set search_path = ''
as $function$
declare
  item record;
  new_message_id uuid;
  sent_count integer := 0;
  can_deliver boolean;
begin
  for item in
    select sm.*
    from public.scheduled_messages sm
    where sm.status = 'scheduled' and sm.send_at <= now()
    order by sm.send_at
    for update skip locked
    limit 100
  loop
    select
      coalesce(p.allow_messages, true)
      and not exists (
        select 1 from public.blocks b
        where (b.blocker_id = item.sender_id and b.blocked_id = item.receiver_id)
           or (b.blocker_id = item.receiver_id and b.blocked_id = item.sender_id)
      )
    into can_deliver
    from (select 1) seed
    left join public.profiles p on p.id = item.receiver_id;

    if can_deliver then
      insert into public.messages(sender_id, receiver_id, body)
      values (item.sender_id, item.receiver_id, item.body)
      returning id into new_message_id;

      insert into public.notifications(user_id, actor_id, type, reference_id)
      values (item.receiver_id, item.sender_id, 'message', item.sender_id);

      update public.scheduled_messages
      set status = 'sent', sent_message_id = new_message_id
      where id = item.id;
      sent_count := sent_count + 1;
    else
      update public.scheduled_messages
      set status = 'cancelled'
      where id = item.id;
    end if;
  end loop;
  return sent_count;
end;
$function$;

revoke all on function private.dispatch_tikora_scheduled_messages() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from cron.job where jobname = 'tikora-send-scheduled-messages') then
    perform cron.unschedule('tikora-send-scheduled-messages');
  end if;
  perform cron.schedule(
    'tikora-send-scheduled-messages',
    '* * * * *',
    'select private.dispatch_tikora_scheduled_messages();'
  );
end $$;
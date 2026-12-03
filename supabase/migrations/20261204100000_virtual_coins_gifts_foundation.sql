begin;
-- TIKORA virtual coin foundation (no payment provider, no cash redemption).
-- Source-only migration: intentionally NOT applied to the connected production database.
create table if not exists public.coin_wallets (
  user_id uuid primary key references auth.users(id) on delete cascade,
  balance bigint not null default 0 check (balance >= 0),
  updated_at timestamptz not null default now()
);

create table if not exists public.coin_ledger (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  delta bigint not null check (delta <> 0),
  balance_after bigint not null check (balance_after >= 0),
  event_type text not null check (event_type in ('daily_reward','gift_sent','gift_received','admin_adjustment')),
  reference_id uuid,
  idempotency_key text,
  created_at timestamptz not null default now()
);
create unique index if not exists coin_ledger_daily_reward_once
  on public.coin_ledger(user_id, idempotency_key)
  where event_type = 'daily_reward' and idempotency_key is not null;
create index if not exists coin_ledger_user_created_idx
  on public.coin_ledger(user_id, created_at desc);

create table if not exists public.creator_gift_events (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references auth.users(id) on delete cascade,
  creator_id uuid not null references auth.users(id) on delete cascade,
  gift_id uuid not null references public.creator_gifts_catalog(id),
  quantity integer not null default 1 check (quantity between 1 and 100),
  coins_spent bigint not null check (coins_spent > 0),
  created_at timestamptz not null default now(),
  check (sender_id <> creator_id)
);
create index if not exists creator_gift_events_creator_created_idx
  on public.creator_gift_events(creator_id, created_at desc);
create index if not exists creator_gift_events_sender_created_idx
  on public.creator_gift_events(sender_id, created_at desc);

alter table public.coin_wallets enable row level security;
alter table public.coin_ledger enable row level security;
alter table public.creator_gift_events enable row level security;

drop policy if exists coin_wallets_read_own on public.coin_wallets;
create policy coin_wallets_read_own on public.coin_wallets
  for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists coin_ledger_read_own on public.coin_ledger;
create policy coin_ledger_read_own on public.coin_ledger
  for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists creator_gift_events_read_participant on public.creator_gift_events;
create policy creator_gift_events_read_participant on public.creator_gift_events
  for select to authenticated using ((select auth.uid()) in (sender_id, creator_id));

revoke all on public.coin_wallets, public.coin_ledger, public.creator_gift_events from anon, authenticated;
grant select on public.coin_wallets, public.coin_ledger, public.creator_gift_events to authenticated;

create or replace function public.tikora_claim_daily_coins()
returns table(coins_awarded integer, new_balance bigint, already_claimed boolean)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_day text := to_char((now() at time zone 'UTC')::date, 'YYYY-MM-DD');
  v_balance bigint;
  v_inserted uuid;
begin
  if v_user is null then raise exception 'Oturum gerekli'; end if;
  insert into public.coin_wallets(user_id, balance) values(v_user, 0)
    on conflict(user_id) do nothing;
  perform 1 from public.coin_wallets where user_id = v_user for update;
  if exists(select 1 from public.coin_ledger where user_id=v_user and event_type='daily_reward' and idempotency_key=v_day) then
    select balance into v_balance from public.coin_wallets where user_id=v_user;
    return query select 0, v_balance, true; return;
  end if;
  update public.coin_wallets set balance=balance+10, updated_at=now()
    where user_id=v_user returning balance into v_balance;
  insert into public.coin_ledger(user_id,delta,balance_after,event_type,idempotency_key)
    values(v_user,10,v_balance,'daily_reward',v_day) returning id into v_inserted;
  return query select 10, v_balance, false;
end;
$$;

create or replace function public.tikora_send_virtual_gift(
  p_creator_id uuid, p_gift_id uuid, p_quantity integer default 1
)
returns table(event_id uuid, new_balance bigint, coins_spent bigint)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sender uuid := auth.uid();
  v_price integer;
  v_total bigint;
  v_balance bigint;
  v_creator_balance bigint;
  v_event uuid;
begin
  if v_sender is null then raise exception 'Oturum gerekli'; end if;
  if p_creator_id is null or p_creator_id=v_sender then raise exception 'Geçersiz alıcı'; end if;
  if p_quantity is null or p_quantity < 1 or p_quantity > 100 then raise exception 'Geçersiz adet'; end if;
  select coin_price into v_price from public.creator_gifts_catalog
    where id=p_gift_id and is_active=true;
  if v_price is null then raise exception 'Hediye şu anda kullanılamıyor'; end if;
  v_total := v_price::bigint * p_quantity;
  insert into public.coin_wallets(user_id,balance) values(v_sender,0)
    on conflict(user_id) do nothing;
  perform 1 from public.coin_wallets where user_id=v_sender for update;
  update public.coin_wallets set balance=balance-v_total,updated_at=now()
    where user_id=v_sender and balance>=v_total returning balance into v_balance;
  if v_balance is null then raise exception 'Yetersiz jeton'; end if;
  insert into public.creator_gift_events(sender_id,creator_id,gift_id,quantity,coins_spent)
    values(v_sender,p_creator_id,p_gift_id,p_quantity,v_total) returning id into v_event;
  insert into public.coin_ledger(user_id,delta,balance_after,event_type,reference_id)
    values(v_sender,-v_total,v_balance,'gift_sent',v_event);
  insert into public.coin_wallets(user_id,balance) values(p_creator_id,0)
    on conflict(user_id) do nothing;
  update public.coin_wallets set balance=balance+v_total,updated_at=now()
    where user_id=p_creator_id returning balance into v_creator_balance;
  insert into public.coin_ledger(user_id,delta,balance_after,event_type,reference_id)
    values(p_creator_id,v_total,v_creator_balance,'gift_received',v_event);
  return query select v_event,v_balance,v_total;
end;
$$;

revoke all on function public.tikora_claim_daily_coins() from public, anon;
revoke all on function public.tikora_send_virtual_gift(uuid,uuid,integer) from public, anon;
grant execute on function public.tikora_claim_daily_coins() to authenticated;
grant execute on function public.tikora_send_virtual_gift(uuid,uuid,integer) to authenticated;

comment on table public.coin_wallets is 'Virtual-only TIKORA coin balance. No purchase, cash value, or withdrawal is enabled.';
comment on table public.coin_ledger is 'Append-only audit ledger for virtual coin movements.';
comment on table public.creator_gift_events is 'Virtual gift events; does not represent cash earnings or a payable balance.';


-- Batched post counters avoid downloading every like/comment row to the phone.
create or replace function public.tikora_get_post_stats(p_post_ids uuid[])
returns table(post_id uuid, like_count bigint, comment_count bigint, is_liked boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id,
         coalesce(l.like_count, 0)::bigint,
         coalesce(c.comment_count, 0)::bigint,
         exists (
           select 1 from public.likes mine
           where mine.post_id = p.id and mine.user_id = auth.uid()
         ) as is_liked
  from unnest(coalesce(p_post_ids, '{}'::uuid[])) as p(id)
  left join lateral (
    select count(*) as like_count from public.likes x where x.post_id = p.id
  ) l on true
  left join lateral (
    select count(*) as comment_count from public.comments x where x.post_id = p.id
  ) c on true
  where auth.uid() is not null
  limit 50;
$$;
revoke all on function public.tikora_get_post_stats(uuid[]) from public, anon;
grant execute on function public.tikora_get_post_stats(uuid[]) to authenticated;


-- Existing blue-tick workflow: add review metadata and a private audit trail.
alter table public.verification_requests
  add column if not exists reviewed_by uuid references auth.users(id) on delete set null,
  add column if not exists reviewed_at timestamptz,
  add column if not exists admin_note text;
create index if not exists verification_requests_status_created_idx
  on public.verification_requests(status, created_at desc);

create table if not exists public.verification_audit_log (
  id uuid primary key default gen_random_uuid(),
  request_id uuid references public.verification_requests(id) on delete set null,
  subject_user_id uuid not null references auth.users(id) on delete cascade,
  action text not null check (action in ('approved','rejected','revoked','reinstated')),
  actor_user_id uuid references auth.users(id) on delete set null,
  note text,
  created_at timestamptz not null default now()
);
create index if not exists verification_audit_subject_created_idx
  on public.verification_audit_log(subject_user_id, created_at desc);
alter table public.verification_audit_log enable row level security;
revoke all on public.verification_audit_log from anon, authenticated;


commit;

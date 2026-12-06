begin;

-- TIKORA cash earnings and creator withdrawal foundation.
-- Source-only migration: do not apply to production until the owner approves it
-- and the coin-to-TRY rate/payment flow have been configured and tested.


-- Track purchased coins separately from free/promotional coins. Only the
-- purchased portion of a gift can create cashable creator earnings.
alter table public.coin_wallets
  add column if not exists paid_balance bigint not null default 0
  check (paid_balance >= 0 and paid_balance <= balance);

create table if not exists public.coin_purchase_receipts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  provider text not null check (provider in ('google_play')),
  provider_transaction_id text not null unique,
  coins bigint not null check (coins > 0),
  created_at timestamptz not null default now()
);
alter table public.coin_purchase_receipts enable row level security;
revoke all on public.coin_purchase_receipts from anon,authenticated;

create or replace function public.tikora_credit_purchased_coins(
  p_user_id uuid, p_coins bigint, p_provider_transaction_id text
) returns bigint language plpgsql security definer set search_path = ''
as $
declare v_balance bigint;
begin
  if auth.role()<>'service_role' then raise exception 'Ödeme doğrulaması gerekli'; end if;
  if p_user_id is null or p_coins is null or p_coins<=0 or p_coins>100000000
     or length(trim(coalesce(p_provider_transaction_id,'')))<8 then
    raise exception 'Geçersiz satın alma kaydı';
  end if;
  insert into public.coin_wallets(user_id,balance,paid_balance)
    values(p_user_id,0,0) on conflict(user_id) do nothing;
  perform 1 from public.coin_wallets where user_id=p_user_id for update;
  insert into public.coin_purchase_receipts(user_id,provider,provider_transaction_id,coins)
    values(p_user_id,'google_play',trim(p_provider_transaction_id),p_coins);
  update public.coin_wallets set balance=balance+p_coins,paid_balance=paid_balance+p_coins,
    updated_at=now() where user_id=p_user_id returning balance into v_balance;
  insert into public.coin_ledger(user_id,delta,balance_after,event_type,idempotency_key)
    values(p_user_id,p_coins,v_balance,'admin_adjustment','google_play:'||trim(p_provider_transaction_id));
  return v_balance;
exception when unique_violation then
  raise exception 'Bu Google Play işlemi daha önce kullanılmış';
end; $;
revoke all on function public.tikora_credit_purchased_coins(uuid,bigint,text) from public,anon,authenticated;
grant execute on function public.tikora_credit_purchased_coins(uuid,bigint,text) to service_role;

create table if not exists public.creator_cash_wallets (
  user_id uuid primary key references auth.users(id) on delete cascade,
  available_try numeric(14,2) not null default 0 check (available_try >= 0),
  reserved_try numeric(14,2) not null default 0 check (reserved_try >= 0),
  lifetime_earned_try numeric(14,2) not null default 0 check (lifetime_earned_try >= 0),
  lifetime_paid_try numeric(14,2) not null default 0 check (lifetime_paid_try >= 0),
  updated_at timestamptz not null default now()
);

create table if not exists public.creator_cash_ledger (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  entry_type text not null check (entry_type in ('gift_earning','withdrawal_reserved','withdrawal_released','withdrawal_paid','admin_adjustment')),
  amount_try numeric(14,2) not null check (amount_try > 0),
  reference_id uuid,
  note text,
  created_at timestamptz not null default now()
);
create index if not exists creator_cash_ledger_user_created_idx
  on public.creator_cash_ledger(user_id, created_at desc);

create table if not exists public.creator_payout_methods (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  method text not null default 'iban' check (method = 'iban'),
  account_holder text not null check (length(trim(account_holder)) between 2 and 120),
  iban text not null check (iban ~ '^TR[0-9]{24}$'),
  is_default boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists creator_payout_methods_one_default
  on public.creator_payout_methods(user_id) where is_default;

create table if not exists public.creator_withdrawal_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  payout_method_id uuid references public.creator_payout_methods(id) on delete set null,
  amount_try numeric(14,2) not null check (amount_try >= 500),
  status text not null default 'pending' check (status in ('pending','processing','paid','rejected','failed')),
  admin_note text,
  provider_reference text,
  requested_at timestamptz not null default now(),
  processed_at timestamptz
);
create index if not exists creator_withdrawals_user_created_idx
  on public.creator_withdrawal_requests(user_id, requested_at desc);
create index if not exists creator_withdrawals_status_created_idx
  on public.creator_withdrawal_requests(status, requested_at);

-- Global conversion is intentionally unset until the actual Play billing net
-- proceeds and coin package prices are finalized. No invented TRY value is used.
create table if not exists public.creator_payout_config (
  id boolean primary key default true check (id),
  try_per_coin numeric(14,8) check (try_per_coin is null or try_per_coin > 0),
  minimum_withdrawal_try numeric(14,2) not null default 500 check (minimum_withdrawal_try = 500),
  creator_share_percent numeric(5,2) not null default 70 check (creator_share_percent = 70),
  platform_share_percent numeric(5,2) not null default 30 check (platform_share_percent = 30),
  updated_at timestamptz not null default now()
);
insert into public.creator_payout_config(id) values(true) on conflict(id) do nothing;

alter table public.creator_cash_wallets enable row level security;
alter table public.creator_cash_ledger enable row level security;
alter table public.creator_payout_methods enable row level security;
alter table public.creator_withdrawal_requests enable row level security;
alter table public.creator_payout_config enable row level security;

drop policy if exists creator_cash_wallets_read_own on public.creator_cash_wallets;
create policy creator_cash_wallets_read_own on public.creator_cash_wallets
  for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists creator_cash_ledger_read_own on public.creator_cash_ledger;
create policy creator_cash_ledger_read_own on public.creator_cash_ledger
  for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists creator_payout_methods_manage_own on public.creator_payout_methods;
create policy creator_payout_methods_manage_own on public.creator_payout_methods
  for all to authenticated using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
drop policy if exists creator_withdrawals_read_own on public.creator_withdrawal_requests;
create policy creator_withdrawals_read_own on public.creator_withdrawal_requests
  for select to authenticated using ((select auth.uid()) = user_id);

revoke all on public.creator_cash_wallets, public.creator_cash_ledger,
  public.creator_payout_methods, public.creator_withdrawal_requests,
  public.creator_payout_config from anon, authenticated;
grant select on public.creator_cash_wallets, public.creator_cash_ledger,
  public.creator_withdrawal_requests to authenticated;
grant select, insert, update, delete on public.creator_payout_methods to authenticated;
revoke all on public.creator_payout_config from anon, authenticated;

-- Save/update the creator's own payout details. IBAN is not exposed to other creators.
create or replace function public.tikora_save_payout_iban(p_account_holder text, p_iban text)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare v_user uuid := auth.uid(); v_id uuid; v_iban text := upper(regexp_replace(coalesce(p_iban,''), '\\s', '', 'g'));
begin
  if v_user is null then raise exception 'Oturum gerekli'; end if;
  if length(trim(coalesce(p_account_holder,''))) not between 2 and 120 then raise exception 'Hesap sahibi adını kontrol et'; end if;
  if v_iban !~ '^TR[0-9]{24}$' then raise exception 'Geçerli bir TR IBAN gir'; end if;
  update public.creator_payout_methods set is_default=false,updated_at=now()
    where user_id=v_user and is_default=true;
  insert into public.creator_payout_methods(user_id,account_holder,iban,is_default)
    values(v_user,trim(p_account_holder),v_iban,true)
    returning id into v_id;
  return v_id;
end; $$;

-- Reserve only the requested portion. It cannot be requested or spent twice.
create or replace function public.tikora_request_withdrawal(p_amount_try numeric)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare v_user uuid := auth.uid(); v_available numeric(14,2); v_min numeric(14,2);
  v_method uuid; v_request uuid; v_amount numeric(14,2);
begin
  if v_user is null then raise exception 'Oturum gerekli'; end if;
  v_amount := round(p_amount_try,2);
  select minimum_withdrawal_try into v_min from public.creator_payout_config where id=true;
  if v_amount is null or v_amount < v_min then raise exception 'Minimum çekim tutarı 500 TL'; end if;
  select id into v_method from public.creator_payout_methods
    where user_id=v_user and is_default=true limit 1;
  if v_method is null then raise exception 'Önce IBAN bilgilerini kaydet'; end if;
  insert into public.creator_cash_wallets(user_id) values(v_user) on conflict(user_id) do nothing;
  select available_try into v_available from public.creator_cash_wallets where user_id=v_user for update;
  if v_available < v_amount then raise exception 'Çekilebilir bakiyen yetersiz'; end if;
  update public.creator_cash_wallets set available_try=available_try-v_amount,
    reserved_try=reserved_try+v_amount,updated_at=now() where user_id=v_user;
  insert into public.creator_withdrawal_requests(user_id,payout_method_id,amount_try)
    values(v_user,v_method,v_amount) returning id into v_request;
  insert into public.creator_cash_ledger(user_id,entry_type,amount_try,reference_id)
    values(v_user,'withdrawal_reserved',v_amount,v_request);
  return v_request;
end; $$;

-- Administrative payout transitions are service-role only. A successful
-- transfer must be performed externally/provider-side before status becomes paid.
create or replace function public.tikora_admin_set_withdrawal_status(
  p_request_id uuid, p_status text, p_admin_note text default null, p_provider_reference text default null
) returns void language plpgsql security definer set search_path = ''
as $$
declare v_req public.creator_withdrawal_requests%rowtype;
begin
  if auth.role() <> 'service_role' then raise exception 'Yönetici yetkisi gerekli'; end if;
  if p_status not in ('processing','paid','rejected','failed') then raise exception 'Geçersiz işlem'; end if;
  select * into v_req from public.creator_withdrawal_requests where id=p_request_id for update;
  if not found or v_req.status not in ('pending','processing') then raise exception 'Talep bulunamadı veya zaten sonuçlandırılmış'; end if;
  if p_status in ('rejected','failed') then
    update public.creator_cash_wallets set available_try=available_try+v_req.amount_try,
      reserved_try=reserved_try-v_req.amount_try,updated_at=now() where user_id=v_req.user_id;
    insert into public.creator_cash_ledger(user_id,entry_type,amount_try,reference_id,note)
      values(v_req.user_id,'withdrawal_released',v_req.amount_try,v_req.id,p_admin_note);
  elsif p_status='paid' then
    update public.creator_cash_wallets set reserved_try=reserved_try-v_req.amount_try,
      lifetime_paid_try=lifetime_paid_try+v_req.amount_try,updated_at=now() where user_id=v_req.user_id;
    insert into public.creator_cash_ledger(user_id,entry_type,amount_try,reference_id,note)
      values(v_req.user_id,'withdrawal_paid',v_req.amount_try,v_req.id,p_provider_reference);
  end if;
  update public.creator_withdrawal_requests set status=p_status,admin_note=p_admin_note,
    provider_reference=p_provider_reference,processed_at=case when p_status in ('paid','rejected','failed') then now() else null end
    where id=p_request_id;
end; $$;

revoke all on function public.tikora_save_payout_iban(text,text) from public,anon;
revoke all on function public.tikora_request_withdrawal(numeric) from public,anon;
revoke all on function public.tikora_admin_set_withdrawal_status(uuid,text,text,text) from public,anon,authenticated;
grant execute on function public.tikora_save_payout_iban(text,text) to authenticated;
grant execute on function public.tikora_request_withdrawal(numeric) to authenticated;
grant execute on function public.tikora_admin_set_withdrawal_status(uuid,text,text,text) to service_role;

-- Record TRY earnings from each gift only after a verified conversion rate is set.
create or replace function public.tikora_record_creator_gift_earning(
  p_creator_id uuid, p_gift_event_id uuid, p_coins_spent bigint
) returns numeric language plpgsql security definer set search_path = ''
as $$
declare v_rate numeric(14,8); v_share numeric(5,2); v_amount numeric(14,2);
begin
  select try_per_coin,creator_share_percent into v_rate,v_share
    from public.creator_payout_config where id=true;
  if v_rate is null then return 0; end if;
  v_amount := round((p_coins_spent::numeric*v_rate)*(v_share/100),2);
  if v_amount <= 0 then return 0; end if;
  insert into public.creator_cash_wallets(user_id) values(p_creator_id) on conflict(user_id) do nothing;
  update public.creator_cash_wallets set available_try=available_try+v_amount,
    lifetime_earned_try=lifetime_earned_try+v_amount,updated_at=now() where user_id=p_creator_id;
  insert into public.creator_cash_ledger(user_id,entry_type,amount_try,reference_id)
    values(p_creator_id,'gift_earning',v_amount,p_gift_event_id);
  return v_amount;
end; $$;

revoke all on function public.tikora_record_creator_gift_earning(uuid,uuid,bigint) from public,anon,authenticated;
grant execute on function public.tikora_record_creator_gift_earning(uuid,uuid,bigint) to service_role;


-- Gift RPC extension: preserve the existing virtual coin movement and also
-- accrue the creator's 70% TRY earnings atomically when a verified rate exists.
create or replace function public.tikora_send_virtual_gift(
  p_creator_id uuid, p_gift_id uuid, p_quantity integer default 1
) returns table(event_id uuid,new_balance bigint,coins_spent bigint)
language plpgsql security definer set search_path = ''
as $
declare v_sender uuid:=auth.uid(); v_price integer; v_total bigint;
  v_balance bigint; v_creator_balance bigint; v_event uuid; v_paid_spent bigint;
begin
  if v_sender is null then raise exception 'Oturum gerekli'; end if;
  if p_creator_id is null or p_creator_id=v_sender then raise exception 'Geçersiz alıcı'; end if;
  if p_quantity is null or p_quantity<1 or p_quantity>100 then raise exception 'Geçersiz adet'; end if;
  if not exists(select 1 from public.live_streams where user_id=p_creator_id and status='live') then
    raise exception 'Hediye yalnızca aktif canlı yayında gönderilebilir';
  end if;
  select coin_price into v_price from public.creator_gifts_catalog where id=p_gift_id and is_active=true;
  if v_price is null then raise exception 'Hediye şu anda kullanılamıyor'; end if;
  v_total:=v_price::bigint*p_quantity;
  insert into public.coin_wallets(user_id,balance) values(v_sender,0) on conflict(user_id) do nothing;
  perform 1 from public.coin_wallets where user_id=v_sender for update;
  select least(paid_balance,v_total) into v_paid_spent
    from public.coin_wallets where user_id=v_sender for update;
  update public.coin_wallets set balance=balance-v_total,
    paid_balance=paid_balance-coalesce(v_paid_spent,0),updated_at=now()
    where user_id=v_sender and balance>=v_total returning balance into v_balance;
  if v_balance is null then raise exception 'Yetersiz jeton'; end if;
  insert into public.creator_gift_events(sender_id,creator_id,gift_id,quantity,coins_spent)
    values(v_sender,p_creator_id,p_gift_id,p_quantity,v_total) returning id into v_event;
  insert into public.coin_ledger(user_id,delta,balance_after,event_type,reference_id)
    values(v_sender,-v_total,v_balance,'gift_sent',v_event);
  insert into public.coin_wallets(user_id,balance) values(p_creator_id,0) on conflict(user_id) do nothing;
  update public.coin_wallets set balance=balance+v_total,updated_at=now()
    where user_id=p_creator_id returning balance into v_creator_balance;
  insert into public.coin_ledger(user_id,delta,balance_after,event_type,reference_id)
    values(p_creator_id,v_total,v_creator_balance,'gift_received',v_event);
  if coalesce(v_paid_spent,0)>0 then
    perform public.tikora_record_creator_gift_earning(p_creator_id,v_event,v_paid_spent);
  end if;
  return query select v_event,v_balance,v_total;
end; $;
revoke all on function public.tikora_send_virtual_gift(uuid,uuid,integer) from public,anon;
grant execute on function public.tikora_send_virtual_gift(uuid,uuid,integer) to authenticated;

create or replace function public.tikora_admin_set_payout_config(p_try_per_coin numeric)
returns void language plpgsql security definer set search_path = ''
as $
begin
  if auth.role()<>'service_role' then raise exception 'Yönetici yetkisi gerekli'; end if;
  if p_try_per_coin is null or p_try_per_coin<=0 then raise exception 'Geçerli jeton/TL kuru gerekli'; end if;
  update public.creator_payout_config set try_per_coin=p_try_per_coin,updated_at=now() where id=true;
end; $;
revoke all on function public.tikora_admin_set_payout_config(numeric) from public,anon,authenticated;
grant execute on function public.tikora_admin_set_payout_config(numeric) to service_role;

comment on table public.creator_cash_wallets is 'Cash-denominated creator earnings in TRY; separate from virtual coin balance.';
comment on table public.creator_withdrawal_requests is 'Partial creator cash withdrawal requests; requested funds are reserved atomically.';
comment on table public.creator_payout_methods is 'Creator payout destination details; access restricted to account owner and service role.';

commit;

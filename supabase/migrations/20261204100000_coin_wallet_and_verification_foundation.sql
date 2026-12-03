-- TIKORA coin wallet + gift settlement foundation and verification review metadata.
-- Intentionally additive: no existing data is rewritten and no payment provider is enabled.
begin;

create table if not exists public.creator_coin_wallets (
  user_id uuid primary key references auth.users(id) on delete cascade,
  balance bigint not null default 0 check (balance >= 0),
  lifetime_earned bigint not null default 0 check (lifetime_earned >= 0),
  lifetime_spent bigint not null default 0 check (lifetime_spent >= 0),
  updated_at timestamptz not null default now()
);
alter table public.creator_coin_wallets enable row level security;
drop policy if exists creator_coin_wallets_select_own on public.creator_coin_wallets;
create policy creator_coin_wallets_select_own on public.creator_coin_wallets
  for select to authenticated using ((select auth.uid()) = user_id);
revoke all on public.creator_coin_wallets from anon, authenticated;
grant select on public.creator_coin_wallets to authenticated;

create table if not exists public.creator_coin_ledger (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  delta bigint not null check (delta <> 0),
  entry_type text not null check (entry_type in ('daily_reward','gift_sent','gift_received','admin_adjustment','refund','migration_opening')),
  reference_id uuid,
  idempotency_key text not null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  constraint creator_coin_ledger_user_idempotency_unique unique(user_id,idempotency_key)
);
create index if not exists creator_coin_ledger_user_created_idx
  on public.creator_coin_ledger(user_id, created_at desc);
alter table public.creator_coin_ledger enable row level security;
drop policy if exists creator_coin_ledger_select_own on public.creator_coin_ledger;
create policy creator_coin_ledger_select_own on public.creator_coin_ledger
  for select to authenticated using ((select auth.uid()) = user_id);
revoke all on public.creator_coin_ledger from anon, authenticated;
grant select on public.creator_coin_ledger to authenticated;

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

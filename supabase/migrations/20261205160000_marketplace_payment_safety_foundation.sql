-- TIKORA Market payment safety foundation.
-- Staged migration only: do not apply to production until reviewed and tested.
begin;

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to service_role;

create table if not exists private.marketplace_payment_attempts (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.marketplace_orders(id) on delete restrict,
  buyer_id uuid not null references auth.users(id) on delete restrict,
  provider text not null default 'iyzico' check (provider in ('iyzico')),
  idempotency_key text not null unique check (length(idempotency_key) between 16 and 200),
  status text not null default 'created' check (status in ('created','initializing','pending','succeeded','failed','cancelled','expired','requires_reconciliation')),
  amount_minor bigint not null check (amount_minor > 0),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  provider_payment_id text,
  provider_conversation_id text,
  checkout_form_token text,
  checkout_url text,
  request_fingerprint text not null,
  safe_provider_response jsonb not null default '{}'::jsonb,
  expires_at timestamptz,
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists marketplace_payment_attempts_provider_payment_uidx
  on private.marketplace_payment_attempts(provider, provider_payment_id)
  where provider_payment_id is not null;
create unique index if not exists marketplace_payment_attempts_one_open_per_order_uidx
  on private.marketplace_payment_attempts(order_id)
  where status in ('created','initializing','pending','requires_reconciliation');
create index if not exists marketplace_payment_attempts_order_idx
  on private.marketplace_payment_attempts(order_id, created_at desc);

create table if not exists private.marketplace_stock_reservations (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.marketplace_orders(id) on delete restrict,
  product_id uuid not null references public.marketplace_products(id) on delete restrict,
  quantity integer not null check (quantity between 1 and 100000),
  status text not null default 'reserved' check (status in ('reserved','committed','released','expired')),
  expires_at timestamptz not null,
  committed_at timestamptz,
  released_at timestamptz,
  created_at timestamptz not null default now(),
  unique(order_id, product_id)
);
create index if not exists marketplace_stock_reservations_expiry_idx
  on private.marketplace_stock_reservations(status, expires_at);

create table if not exists private.marketplace_webhook_events (
  id uuid primary key default gen_random_uuid(),
  provider text not null check (provider in ('iyzico')),
  provider_event_key text not null,
  event_type text not null,
  signature_version text not null,
  signature_verified boolean not null default false,
  processing_status text not null default 'received' check (processing_status in ('received','processing','processed','ignored','failed')),
  payment_attempt_id uuid references private.marketplace_payment_attempts(id) on delete restrict,
  payload_digest text not null,
  safe_payload jsonb not null default '{}'::jsonb,
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  error_code text,
  unique(provider, provider_event_key)
);
create index if not exists marketplace_webhook_events_status_idx
  on private.marketplace_webhook_events(processing_status, received_at);

create table if not exists private.marketplace_refunds (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.marketplace_orders(id) on delete restrict,
  payment_attempt_id uuid not null references private.marketplace_payment_attempts(id) on delete restrict,
  requested_by uuid not null references auth.users(id) on delete restrict,
  amount_minor bigint not null check (amount_minor > 0),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  reason text not null check (length(trim(reason)) between 3 and 500),
  status text not null default 'requested' check (status in ('requested','processing','succeeded','failed','requires_reconciliation')),
  provider_refund_id text,
  idempotency_key text not null unique,
  safe_provider_response jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists marketplace_refunds_order_idx
  on private.marketplace_refunds(order_id, created_at desc);

create table if not exists private.marketplace_seller_accounts (
  seller_id uuid primary key references auth.users(id) on delete restrict,
  provider text not null default 'iyzico' check (provider in ('iyzico')),
  onboarding_status text not null default 'not_started' check (onboarding_status in ('not_started','pending','approved','rejected','suspended')),
  provider_submerchant_key text,
  provider_submerchant_type text,
  verified_at timestamptz,
  safe_metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(provider, provider_submerchant_key)
);

create table if not exists private.marketplace_settlement_ledger (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.marketplace_orders(id) on delete restrict,
  order_item_id uuid not null references public.marketplace_order_items(id) on delete restrict,
  seller_id uuid not null references auth.users(id) on delete restrict,
  payment_attempt_id uuid not null references private.marketplace_payment_attempts(id) on delete restrict,
  gross_minor bigint not null check (gross_minor >= 0),
  platform_fee_minor bigint not null check (platform_fee_minor >= 0),
  seller_net_minor bigint not null check (seller_net_minor >= 0),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  status text not null default 'pending' check (status in ('pending','transferred','reversed','requires_reconciliation')),
  provider_transaction_id text,
  transferred_at timestamptz,
  created_at timestamptz not null default now(),
  unique(order_item_id, payment_attempt_id),
  check (gross_minor = platform_fee_minor + seller_net_minor)
);
create index if not exists marketplace_settlement_ledger_status_idx
  on private.marketplace_settlement_ledger(status, created_at);

-- No direct client grants: only trusted server-side code may access payment internals.
revoke all on all tables in schema private from public, anon, authenticated;
grant select, insert, update on all tables in schema private to service_role;
alter default privileges in schema private revoke all on tables from public, anon, authenticated;

commit;

-- Server-authoritative Google Play recurring blue-tick entitlements.
-- Never persist raw purchase tokens.
create table if not exists public.blue_tick_google_play_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  product_id text not null,
  base_plan_id text not null check (base_plan_id in ('monthly','yearly')),
  purchase_token_sha256 text not null unique,
  order_id text,
  subscription_state text not null,
  expiry_time timestamptz,
  auto_renewing boolean not null default false,
  verified_at timestamptz not null default now(),
  acknowledged_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index if not exists blue_tick_subscription_order_id_unique
  on public.blue_tick_google_play_subscriptions(order_id) where order_id is not null;
create index if not exists blue_tick_subscription_user_expiry_idx
  on public.blue_tick_google_play_subscriptions(user_id, expiry_time desc);
alter table public.blue_tick_google_play_subscriptions enable row level security;
revoke all on public.blue_tick_google_play_subscriptions from anon, authenticated;
grant all on public.blue_tick_google_play_subscriptions to service_role;

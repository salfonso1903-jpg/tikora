alter table public.profiles
  add column if not exists blue_tick_subscription_expires_at timestamptz,
  add column if not exists blue_tick_subscription_status text,
  add column if not exists blue_tick_subscription_product_id text;

create table if not exists public.blue_tick_google_play_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  product_id text not null check (product_id in ('tikora_blue_tick_monthly','tikora_blue_tick_yearly')),
  purchase_token_sha256 text not null unique,
  order_id text,
  subscription_state text not null,
  expiry_time timestamptz,
  auto_renew_enabled boolean not null default false,
  acknowledged_at timestamptz,
  verified_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists blue_tick_subscriptions_user_id_idx
  on public.blue_tick_google_play_subscriptions(user_id);
create index if not exists blue_tick_subscriptions_expiry_idx
  on public.blue_tick_google_play_subscriptions(expiry_time);

alter table public.blue_tick_google_play_subscriptions enable row level security;
revoke all on public.blue_tick_google_play_subscriptions from anon, authenticated;

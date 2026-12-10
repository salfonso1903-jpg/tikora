-- Google Play one-time lifetime blue-tick purchases.
-- Purchase tokens are never stored in plaintext; only SHA-256 hashes are retained.
create table if not exists public.blue_tick_google_play_purchases (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  product_id text not null,
  purchase_token_sha256 text not null unique,
  order_id text,
  purchase_state text not null default 'verified'
    check (purchase_state in ('verified','active','refunded','revoked','rejected')),
  purchased_at timestamptz,
  verified_at timestamptz not null default now(),
  acknowledged_at timestamptz,
  created_at timestamptz not null default now()
);

create unique index if not exists blue_tick_google_play_order_id_unique
  on public.blue_tick_google_play_purchases(order_id)
  where order_id is not null;

alter table public.blue_tick_google_play_purchases enable row level security;
revoke all on public.blue_tick_google_play_purchases from anon, authenticated;
grant all on public.blue_tick_google_play_purchases to service_role;

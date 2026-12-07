-- TIKORA Ads billing foundation (additive; no existing rows are deleted).
-- Payments remain disabled until Play Console products and server verification secrets are configured.

alter table public.ad_campaigns
  add column if not exists spent_amount numeric(12,2) not null default 0
    check (spent_amount >= 0 and spent_amount <= total_budget);

alter table public.ad_campaigns
  drop constraint if exists ad_campaigns_placement_check;
alter table public.ad_campaigns
  add constraint ad_campaigns_placement_check
  check (placement <@ array['feed','reels','stories']::text[]);

create table if not exists public.ad_credit_packages (
  id text primary key,
  title text not null,
  credit_amount numeric(12,2) not null check (credit_amount > 0),
  price_amount numeric(12,2) not null check (price_amount > 0),
  currency text not null default 'TRY' check (currency = 'TRY'),
  google_play_product_id text not null unique,
  enabled boolean not null default false,
  display_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Prices are proposed catalogue values only. Keep disabled until matching
-- one-time products exist in Play Console and have been reviewed.
insert into public.ad_credit_packages
  (id,title,credit_amount,price_amount,currency,google_play_product_id,enabled,display_order)
values
  ('ad_100','Başlangıç',100,100,'TRY','tikora_ad_credits_100',false,1),
  ('ad_250','Standart',250,250,'TRY','tikora_ad_credits_250',false,2),
  ('ad_500','Geniş Erişim',500,500,'TRY','tikora_ad_credits_500',false,3),
  ('ad_1000','Premium',1000,1000,'TRY','tikora_ad_credits_1000',false,4),
  ('ad_2000','Büyük Kampanya',2000,2000,'TRY','tikora_ad_credits_2000',false,5)
on conflict (id) do nothing;

create table if not exists public.ad_wallet_ledger (
  id uuid primary key default gen_random_uuid(),
  advertiser_id uuid not null references public.advertiser_accounts(id) on delete restrict,
  entry_type text not null check (entry_type in ('purchase_credit','campaign_spend','refund','admin_adjustment','reversal')),
  amount numeric(12,2) not null check (amount <> 0),
  currency text not null default 'TRY' check (currency = 'TRY'),
  status text not null default 'pending' check (status in ('pending','posted','reversed','failed')),
  idempotency_key text not null unique,
  reference_id text,
  description text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  posted_at timestamptz
);

create index if not exists ad_wallet_ledger_owner_date_idx
  on public.ad_wallet_ledger(advertiser_id, created_at desc);
create index if not exists ad_wallet_ledger_posted_idx
  on public.ad_wallet_ledger(advertiser_id, status) where status = 'posted';

create table if not exists public.ad_google_play_purchases (
  id uuid primary key default gen_random_uuid(),
  advertiser_id uuid not null references public.advertiser_accounts(id) on delete restrict,
  user_id uuid not null references auth.users(id) on delete restrict,
  package_id text not null references public.ad_credit_packages(id) on delete restrict,
  product_id text not null,
  purchase_token_sha256 text not null unique,
  order_id text unique,
  purchase_state text not null default 'received'
    check (purchase_state in ('received','verified','credited','refunded','revoked','rejected')),
  verification_payload jsonb not null default '{}'::jsonb,
  ledger_entry_id uuid references public.ad_wallet_ledger(id) on delete restrict,
  purchased_at timestamptz,
  verified_at timestamptz,
  credited_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists ad_google_play_purchases_owner_idx
  on public.ad_google_play_purchases(user_id, created_at desc);

alter table public.ad_credit_packages enable row level security;
alter table public.ad_wallet_ledger enable row level security;
alter table public.ad_google_play_purchases enable row level security;

drop policy if exists "active ad credit packages visible" on public.ad_credit_packages;
create policy "active ad credit packages visible"
  on public.ad_credit_packages for select to authenticated
  using (enabled = true);

drop policy if exists "advertiser wallet ledger read" on public.ad_wallet_ledger;
create policy "advertiser wallet ledger read"
  on public.ad_wallet_ledger for select to authenticated
  using (exists (
    select 1 from public.advertiser_accounts a
    where a.id = advertiser_id and a.user_id = auth.uid()
  ));

drop policy if exists "advertiser purchase history read" on public.ad_google_play_purchases;
create policy "advertiser purchase history read"
  on public.ad_google_play_purchases for select to authenticated
  using (user_id = auth.uid());

-- Client apps can read their own ledger/history, but cannot credit, debit,
-- verify purchases, or alter package prices/status. Only trusted server code
-- using the service role may write these records.
revoke insert, update, delete on public.ad_credit_packages from anon, authenticated;
revoke insert, update, delete on public.ad_wallet_ledger from anon, authenticated;
revoke insert, update, delete on public.ad_google_play_purchases from anon, authenticated;
grant select on public.ad_credit_packages, public.ad_wallet_ledger, public.ad_google_play_purchases to authenticated;

comment on table public.ad_wallet_ledger is
  'Immutable advertiser wallet ledger. Only verified server-side payment and delivery services may write entries.';
comment on table public.ad_google_play_purchases is
  'Server-verified Google Play purchase records. Raw purchase tokens are never stored.';
comment on table public.ad_credit_packages is
  'Google Play one-time ad credit products; disabled until configured and verified in Play Console.';

-- TIKORA Ads Marketplace: additive foundation. Apply to staging first.
create extension if not exists pgcrypto;

create table if not exists public.advertiser_accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  business_name text not null,
  contact_email text,
  website_url text,
  status text not null default 'pending' check (status in ('pending','active','rejected','suspended')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.ad_campaigns (
  id uuid primary key default gen_random_uuid(),
  advertiser_id uuid not null references public.advertiser_accounts(id) on delete cascade,
  name text not null check (char_length(name) between 2 and 100),
  objective text not null default 'traffic' check (objective in ('awareness','traffic','engagement')),
  placement text[] not null default array['feed']::text[] check (placement <@ array['feed','reels']::text[]),
  creative_type text not null default 'image' check (creative_type in ('image','video')),
  media_url text not null,
  destination_url text not null,
  headline text not null check (char_length(headline) between 2 and 80),
  body text not null default '' check (char_length(body) <= 500),
  daily_budget numeric(12,2) not null check (daily_budget >= 10),
  total_budget numeric(12,2) not null check (total_budget >= daily_budget),
  currency text not null default 'TRY' check (currency = 'TRY'),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  target jsonb not null default '{}'::jsonb,
  status text not null default 'draft' check (status in ('draft','pending_review','approved','rejected','paused','completed','suspended')),
  review_note text,
  reviewed_at timestamptz,
  reviewed_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at > starts_at)
);

create table if not exists public.ad_events (
  id bigint generated always as identity primary key,
  campaign_id uuid not null references public.ad_campaigns(id) on delete cascade,
  event_type text not null check (event_type in ('impression','click','video_view','hide','report')),
  viewer_id uuid references auth.users(id) on delete set null,
  event_key text not null unique,
  placement text not null check (placement in ('feed','reels')),
  created_at timestamptz not null default now()
);

create index if not exists ad_campaigns_delivery_idx on public.ad_campaigns(status, starts_at, ends_at);
create index if not exists ad_campaigns_advertiser_idx on public.ad_campaigns(advertiser_id, created_at desc);
create index if not exists ad_events_campaign_date_idx on public.ad_events(campaign_id, created_at desc);
create index if not exists ad_events_viewer_date_idx on public.ad_events(viewer_id, created_at desc);

alter table public.advertiser_accounts enable row level security;
alter table public.ad_campaigns enable row level security;
alter table public.ad_events enable row level security;

drop policy if exists "advertiser account owner read" on public.advertiser_accounts;
create policy "advertiser account owner read" on public.advertiser_accounts for select to authenticated using (user_id = auth.uid());
drop policy if exists "advertiser account owner create" on public.advertiser_accounts;
create policy "advertiser account owner create" on public.advertiser_accounts for insert to authenticated with check (user_id = auth.uid() and status = 'pending');
-- Advertiser owners cannot self-activate or change moderation status.
drop policy if exists "advertiser account owner update" on public.advertiser_accounts;
revoke update on public.advertiser_accounts from authenticated;

drop policy if exists "campaign owner read" on public.ad_campaigns;
create policy "campaign owner read" on public.ad_campaigns for select to authenticated using (exists(select 1 from public.advertiser_accounts a where a.id = advertiser_id and a.user_id = auth.uid()));
drop policy if exists "campaign owner create draft" on public.ad_campaigns;
create policy "campaign owner create draft" on public.ad_campaigns for insert to authenticated with check (status = 'draft' and exists(select 1 from public.advertiser_accounts a where a.id = advertiser_id and a.user_id = auth.uid() and a.status = 'active'));
drop policy if exists "campaign owner update draft" on public.ad_campaigns;
create policy "campaign owner update draft" on public.ad_campaigns for update to authenticated using (status in ('draft','rejected','paused','approved') and exists(select 1 from public.advertiser_accounts a where a.id = advertiser_id and a.user_id = auth.uid() and a.status = 'active')) with check (status in ('draft','rejected','paused','pending_review') and exists(select 1 from public.advertiser_accounts a where a.id = advertiser_id and a.user_id = auth.uid() and a.status = 'active'));

drop policy if exists "ad event owner analytics read" on public.ad_events;
create policy "ad event owner analytics read" on public.ad_events for select to authenticated using (exists(select 1 from public.ad_campaigns c join public.advertiser_accounts a on a.id=c.advertiser_id where c.id=campaign_id and a.user_id=auth.uid()));
revoke insert, update, delete on public.ad_events from anon, authenticated;
grant select on public.advertiser_accounts, public.ad_campaigns, public.ad_events to authenticated;
grant insert on public.advertiser_accounts to authenticated;
grant insert, update on public.ad_campaigns to authenticated;

comment on table public.advertiser_accounts is 'TIKORA advertiser business accounts; activation is admin-controlled.';
comment on table public.ad_campaigns is 'TIKORA self-serve sponsored campaigns; delivery requires approval and verified billing.';
comment on table public.ad_events is 'Server-written immutable campaign events for advertiser analytics.';

-- Moderation access is granted only through trusted Supabase app_metadata.
drop policy if exists "ad admin read advertisers" on public.advertiser_accounts;
create policy "ad admin read advertisers" on public.advertiser_accounts for select to authenticated
using ((select coalesce(auth.jwt()->'app_metadata'->>'role','')) = 'admin');
drop policy if exists "ad admin moderate advertisers" on public.advertiser_accounts;
create policy "ad admin moderate advertisers" on public.advertiser_accounts for update to authenticated
using ((select coalesce(auth.jwt()->'app_metadata'->>'role','')) = 'admin')
with check ((select coalesce(auth.jwt()->'app_metadata'->>'role','')) = 'admin');

drop policy if exists "ad admin read campaigns" on public.ad_campaigns;
create policy "ad admin read campaigns" on public.ad_campaigns for select to authenticated
using ((select coalesce(auth.jwt()->'app_metadata'->>'role','')) = 'admin');
drop policy if exists "ad admin moderate campaigns" on public.ad_campaigns;
create policy "ad admin moderate campaigns" on public.ad_campaigns for update to authenticated
using ((select coalesce(auth.jwt()->'app_metadata'->>'role','')) = 'admin')
with check ((select coalesce(auth.jwt()->'app_metadata'->>'role','')) = 'admin');

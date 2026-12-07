-- TIKORA advertiser onboarding and campaign drafts.
-- Payment collection and ad delivery remain disabled until a payment provider
-- and ad-serving review pipeline are configured; no wallet balance is fabricated.
create table if not exists public.tikora_advertiser_applications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  business_name text not null check (char_length(trim(business_name)) between 2 and 120),
  contact_name text not null check (char_length(trim(contact_name)) between 2 and 120),
  email text not null check (char_length(trim(email)) between 3 and 254),
  phone text,
  website text,
  description text not null check (char_length(trim(description)) between 10 and 2000),
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists tikora_advertiser_applications_user_created_idx
  on public.tikora_advertiser_applications(user_id,created_at desc);

create table if not exists public.tikora_ad_campaigns (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(trim(name)) between 2 and 100),
  objective text not null check (objective in ('reach','profile_visits','website_clicks')),
  daily_budget numeric(12,2) not null default 0 check (daily_budget >= 0),
  total_budget numeric(12,2) not null default 0 check (total_budget >= daily_budget),
  target_url text,
  creative_url text,
  status text not null default 'draft' check (status in ('draft','pending_review','active','paused','completed','rejected')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists tikora_ad_campaigns_owner_created_idx
  on public.tikora_ad_campaigns(owner_id,created_at desc);

alter table public.tikora_advertiser_applications enable row level security;
alter table public.tikora_ad_campaigns enable row level security;

drop policy if exists "users can view own advertiser applications" on public.tikora_advertiser_applications;
create policy "users can view own advertiser applications" on public.tikora_advertiser_applications
  for select to authenticated using(user_id=auth.uid());

drop policy if exists "users can submit advertiser applications" on public.tikora_advertiser_applications;
create policy "users can submit advertiser applications" on public.tikora_advertiser_applications
  for insert to authenticated with check(user_id=auth.uid() and status='pending');

drop policy if exists "users can view own ad campaigns" on public.tikora_ad_campaigns;
create policy "users can view own ad campaigns" on public.tikora_ad_campaigns
  for select to authenticated using(owner_id=auth.uid());

drop policy if exists "approved advertisers can create campaign drafts" on public.tikora_ad_campaigns;
create policy "approved advertisers can create campaign drafts" on public.tikora_ad_campaigns
  for insert to authenticated
  with check (
    owner_id=auth.uid()
    and status='draft'
    and exists (
      select 1 from public.tikora_advertiser_applications a
      where a.user_id=auth.uid() and a.status='approved'
    )
  );

drop policy if exists "owners can edit their campaign drafts" on public.tikora_ad_campaigns;
create policy "owners can edit their campaign drafts" on public.tikora_ad_campaigns
  for update to authenticated
  using(owner_id=auth.uid() and status='draft')
  with check(owner_id=auth.uid() and status='draft');

grant select,insert on public.tikora_advertiser_applications to authenticated;
grant select,insert,update on public.tikora_ad_campaigns to authenticated;

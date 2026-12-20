-- Create the canonical table on fresh installs; preserve existing installations via additive ALTERs below.
create table if not exists public.blue_tick_google_play_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  product_id text not null,
  base_plan_id text,
  purchase_token_sha256 text not null unique,
  order_id text,
  subscription_state text not null,
  expiry_time timestamptz,
  auto_renew_enabled boolean not null default false,
  auto_renewing boolean not null default false,
  verified_at timestamptz not null default now(),
  acknowledged_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Align subscription persistence with the pre-existing production table without deleting rows.
alter table public.blue_tick_google_play_subscriptions
  drop constraint if exists blue_tick_google_play_subscriptions_product_id_check;

alter table public.blue_tick_google_play_subscriptions
  add column if not exists base_plan_id text,
  add column if not exists auto_renewing boolean not null default false;

update public.blue_tick_google_play_subscriptions
set base_plan_id = coalesce(
      base_plan_id,
      case
        when product_id in ('tikora_blue_tick_yearly','tikora_blue_tick') and base_plan_id = 'yearly' then 'yearly'
        when product_id = 'tikora_blue_tick_yearly' then 'yearly'
        else 'monthly'
      end
    ),
    product_id = 'tikora_blue_tick',
    auto_renewing = coalesce(auto_renew_enabled, false)
where base_plan_id is null or product_id <> 'tikora_blue_tick';

alter table public.blue_tick_google_play_subscriptions
  alter column base_plan_id set not null;

alter table public.blue_tick_google_play_subscriptions
  add constraint blue_tick_google_play_subscriptions_product_id_check
    check (product_id = 'tikora_blue_tick'),
  add constraint blue_tick_google_play_subscriptions_base_plan_id_check
    check (base_plan_id in ('monthly','yearly'));

create unique index if not exists blue_tick_subscription_order_id_unique
  on public.blue_tick_google_play_subscriptions(order_id) where order_id is not null;

create index if not exists blue_tick_subscription_user_expiry_idx
  on public.blue_tick_google_play_subscriptions(user_id, expiry_time desc);

alter table public.blue_tick_google_play_subscriptions enable row level security;
revoke all on public.blue_tick_google_play_subscriptions from anon, authenticated;
grant all on public.blue_tick_google_play_subscriptions to service_role;

-- Private security event ledger. Client roles can neither read nor write it.
create table if not exists public.tikora_security_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete set null,
  event_type text not null check (event_type in (
    'integrity_verified','integrity_failed','modified_app_detected',
    'unrecognized_install','device_integrity_failed','suspicious_client'
  )),
  package_name text,
  app_version text,
  app_recognition_verdict text,
  device_integrity jsonb not null default '[]'::jsonb,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists tikora_security_events_user_created_idx
  on public.tikora_security_events(user_id, created_at desc);
create index if not exists tikora_security_events_type_created_idx
  on public.tikora_security_events(event_type, created_at desc);
alter table public.tikora_security_events enable row level security;
revoke all on public.tikora_security_events from anon, authenticated;
grant all on public.tikora_security_events to service_role;

-- Server-issued Play Integrity challenges; never expose nonce hashes to clients.
create table if not exists public.tikora_app_integrity_challenges (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  nonce_sha256 text not null unique,
  expires_at timestamptz not null,
  consumed_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists tikora_app_integrity_challenges_user_expiry_idx
  on public.tikora_app_integrity_challenges(user_id, expires_at desc);
alter table public.tikora_app_integrity_challenges enable row level security;
revoke all on public.tikora_app_integrity_challenges from anon, authenticated;
grant all on public.tikora_app_integrity_challenges to service_role;

-- One recently validated Play installation per account/session; used for risk decisions.
create table if not exists public.tikora_app_integrity_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  package_name text not null,
  app_version text,
  app_recognition_verdict text not null,
  device_integrity jsonb not null default '[]'::jsonb,
  licensing_verdict text,
  verified_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index if not exists tikora_app_integrity_sessions_user_expiry_idx
  on public.tikora_app_integrity_sessions(user_id, expires_at desc);
alter table public.tikora_app_integrity_sessions enable row level security;
revoke all on public.tikora_app_integrity_sessions from anon, authenticated;
grant all on public.tikora_app_integrity_sessions to service_role;

-- Extend the existing trigger: clients may edit their profile but cannot grant themselves
-- paid verification, founder status, or subscription entitlements.
create or replace function private.prevent_self_verification()
returns trigger
language plpgsql
set search_path = ''
as $function$
begin
  if auth.uid() is not null then
    if tg_op = 'INSERT' and (
      coalesce(new.is_verified, false)
      or coalesce(new.founder_member, false)
      or coalesce(new.founder_alfonso, false)
      or new.founder_slot is not null
      or new.verified_trial_started_at is not null
      or new.verified_trial_ends_at is not null
      or new.premium_trial_started_at is not null
      or new.premium_trial_ends_at is not null
      or new.blue_tick_subscription_expires_at is not null
      or new.blue_tick_subscription_status is not null
      or new.blue_tick_subscription_product_id is not null
    ) then
      raise exception 'Verification, founder status and subscription entitlements are server managed'
        using errcode = '42501';
    elsif tg_op = 'UPDATE' and (
      new.is_verified is distinct from old.is_verified
      or new.founder_member is distinct from old.founder_member
      or new.founder_alfonso is distinct from old.founder_alfonso
      or new.founder_slot is distinct from old.founder_slot
      or new.verified_trial_started_at is distinct from old.verified_trial_started_at
      or new.verified_trial_ends_at is distinct from old.verified_trial_ends_at
      or new.premium_trial_started_at is distinct from old.premium_trial_started_at
      or new.premium_trial_ends_at is distinct from old.premium_trial_ends_at
      or new.blue_tick_subscription_expires_at is distinct from old.blue_tick_subscription_expires_at
      or new.blue_tick_subscription_status is distinct from old.blue_tick_subscription_status
      or new.blue_tick_subscription_product_id is distinct from old.blue_tick_subscription_product_id
    ) then
      raise exception 'Verification, founder status and subscription entitlements are server managed'
        using errcode = '42501';
    end if;
  end if;
  return new;
end;
$function$;

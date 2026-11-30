-- TIKORA founder campaign: first 100 approved requests get a two-month verified trial.
-- Founder membership is permanent; the blue verification badge expires after two months unless renewed.

alter table public.profiles
  add column if not exists founder_member boolean not null default false,
  add column if not exists founder_slot integer,
  add column if not exists verified_trial_started_at timestamptz,
  add column if not exists verified_trial_ends_at timestamptz;

do $$
begin
  if not exists (select 1 from pg_constraint where conrelid='public.profiles'::regclass and conname='profiles_founder_slot_range') then
    alter table public.profiles add constraint profiles_founder_slot_range
      check (founder_slot is null or founder_slot between 1 and 100);
  end if;
  if not exists (select 1 from pg_constraint where conrelid='public.profiles'::regclass and conname='profiles_founder_slot_member_match') then
    alter table public.profiles add constraint profiles_founder_slot_member_match
      check (founder_member = (founder_slot is not null));
  end if;
  if not exists (select 1 from pg_constraint where conrelid='public.profiles'::regclass and conname='profiles_verified_trial_dates_valid') then
    alter table public.profiles add constraint profiles_verified_trial_dates_valid
      check (verified_trial_ends_at is null or verified_trial_started_at is null or verified_trial_ends_at > verified_trial_started_at);
  end if;
end $$;

create unique index if not exists profiles_founder_slot_unique
  on public.profiles(founder_slot) where founder_slot is not null;

create or replace function private.prevent_self_verification()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if auth.uid() is not null then
    if tg_op = 'INSERT' and (
      coalesce(new.is_verified, false)
      or coalesce(new.founder_member, false)
      or new.founder_slot is not null
      or new.verified_trial_started_at is not null
      or new.verified_trial_ends_at is not null
    ) then
      raise exception 'Verification and founder status can only be changed by an administrator';
    elsif tg_op = 'UPDATE' and (
      new.is_verified is distinct from old.is_verified
      or new.founder_member is distinct from old.founder_member
      or new.founder_slot is distinct from old.founder_slot
      or new.verified_trial_started_at is distinct from old.verified_trial_started_at
      or new.verified_trial_ends_at is distinct from old.verified_trial_ends_at
    ) then
      raise exception 'Verification and founder status can only be changed by an administrator';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_prevent_self_verification on public.profiles;
create trigger profiles_prevent_self_verification
before insert or update of is_verified, founder_member, founder_slot, verified_trial_started_at, verified_trial_ends_at
on public.profiles
for each row execute function private.prevent_self_verification();

-- Only the trusted server role can approve a request and allocate one of the 100 founder slots.
create or replace function private.approve_verification_request(p_request_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
  v_slot integer;
begin
  select user_id into v_user_id
  from public.verification_requests
  where id = p_request_id and status = 'pending'
  for update;

  if v_user_id is null then
    raise exception 'Pending verification request not found';
  end if;

  lock table public.profiles in share row exclusive mode;

  select min(gs.slot) into v_slot
  from generate_series(1,100) as gs(slot)
  where not exists (
    select 1 from public.profiles p where p.founder_slot = gs.slot
  );

  if v_slot is null then
    raise exception 'The first 100 founder places are full';
  end if;

  update public.profiles
  set is_verified = true,
      founder_member = true,
      founder_slot = v_slot,
      verified_trial_started_at = pg_catalog.now(),
      verified_trial_ends_at = pg_catalog.now() + interval '2 months',
      updated_at = pg_catalog.now()
  where id = v_user_id;

  if not found then
    raise exception 'User profile not found';
  end if;

  update public.verification_requests
  set status = 'approved', updated_at = pg_catalog.now()
  where id = p_request_id;

  return pg_catalog.jsonb_build_object(
    'approved', true,
    'user_id', v_user_id,
    'founder_slot', v_slot,
    'verified_trial_ends_at', pg_catalog.now() + interval '2 months'
  );
end;
$$;

revoke all on function private.approve_verification_request(uuid) from public, anon, authenticated;
grant usage on schema private to service_role;
grant execute on function private.approve_verification_request(uuid) to service_role;

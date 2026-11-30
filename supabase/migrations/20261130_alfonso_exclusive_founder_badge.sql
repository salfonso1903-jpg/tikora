-- Exclusive permanent badge for the original TIKORA owner account.
alter table public.profiles
  add column if not exists founder_alfonso boolean not null default false;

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
      or coalesce(new.founder_alfonso, false)
      or new.founder_slot is not null
      or new.verified_trial_started_at is not null
      or new.verified_trial_ends_at is not null
    ) then
      raise exception 'Verification and founder status can only be changed by an administrator';
    elsif tg_op = 'UPDATE' and (
      new.is_verified is distinct from old.is_verified
      or new.founder_member is distinct from old.founder_member
      or new.founder_alfonso is distinct from old.founder_alfonso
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
before insert or update of is_verified, founder_member, founder_alfonso, founder_slot, verified_trial_started_at, verified_trial_ends_at
on public.profiles
for each row execute function private.prevent_self_verification();

update public.profiles
set founder_alfonso = true,
    updated_at = pg_catalog.now()
where id = '20dc3e4d-4d5c-463b-95df-4d659bcda82e'::uuid
  and lower(username) = lower('alfonso1903');

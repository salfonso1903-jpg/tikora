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
    ) then
      raise exception 'Verification, founder status and launch trial can only be changed by an administrator';
    elsif tg_op = 'UPDATE' and (
      new.is_verified is distinct from old.is_verified
      or new.founder_member is distinct from old.founder_member
      or new.founder_alfonso is distinct from old.founder_alfonso
      or new.founder_slot is distinct from old.founder_slot
      or new.verified_trial_started_at is distinct from old.verified_trial_started_at
      or new.verified_trial_ends_at is distinct from old.verified_trial_ends_at
      or new.premium_trial_started_at is distinct from old.premium_trial_started_at
      or new.premium_trial_ends_at is distinct from old.premium_trial_ends_at
    ) then
      raise exception 'Verification, founder status and launch trial can only be changed by an administrator';
    end if;
  end if;
  return new;
end;
$function$;

drop trigger if exists profiles_prevent_self_verification on public.profiles;
create trigger profiles_prevent_self_verification
before insert or update of is_verified, founder_member, founder_alfonso, founder_slot,
  verified_trial_started_at, verified_trial_ends_at, premium_trial_started_at, premium_trial_ends_at
on public.profiles
for each row execute function private.prevent_self_verification();

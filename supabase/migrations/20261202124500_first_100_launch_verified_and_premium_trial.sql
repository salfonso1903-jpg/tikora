alter table public.profiles
  add column if not exists premium_trial_started_at timestamptz,
  add column if not exists premium_trial_ends_at timestamptz;

create or replace function private.assign_launch_perks()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  next_slot integer;
begin
  if new.founder_slot is not null then
    return new;
  end if;

  perform pg_advisory_xact_lock(hashtextextended('tikora_launch_cohort', 0));
  select coalesce(max(p.founder_slot), 0) + 1
    into next_slot
    from public.profiles p;

  if next_slot <= 100 then
    new.founder_slot := next_slot;
    new.founder_member := true;
    new.is_verified := true;
    new.premium_trial_started_at := now();
    new.premium_trial_ends_at := now() + interval '2 months';
  end if;

  return new;
end;
$function$;

drop trigger if exists profiles_zz_assign_launch_perks on public.profiles;
create trigger profiles_zz_assign_launch_perks
before insert on public.profiles
for each row
execute function private.assign_launch_perks();

with ranked as (
  select p.id,
         row_number() over (order by p.created_at, p.id)
           + coalesce((select max(founder_slot) from public.profiles), 0) as slot
  from public.profiles p
  where p.founder_slot is null
)
update public.profiles p
set founder_slot = ranked.slot,
    founder_member = true,
    is_verified = true,
    premium_trial_started_at = now(),
    premium_trial_ends_at = now() + interval '2 months'
from ranked
where p.id = ranked.id
  and ranked.slot <= 100;

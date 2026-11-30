-- TIKORA verified accounts and user-submitted verification requests.
-- Safe to run more than once; does not modify existing user content.

alter table public.profiles
  add column if not exists is_verified boolean not null default false;

create schema if not exists private;

create or replace function private.prevent_self_verification()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if auth.uid() is not null then
    if tg_op = 'INSERT' and coalesce(new.is_verified, false) then
      raise exception 'Verified status can only be changed by an administrator';
    elsif tg_op = 'UPDATE' and new.is_verified is distinct from old.is_verified then
      raise exception 'Verified status can only be changed by an administrator';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_prevent_self_verification on public.profiles;
create trigger profiles_prevent_self_verification
before insert or update of is_verified on public.profiles
for each row execute function private.prevent_self_verification();

create table if not exists public.verification_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  full_name text not null,
  profile_url text,
  reason text not null,
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists verification_requests_one_pending_per_user
  on public.verification_requests(user_id) where status = 'pending';

alter table public.verification_requests enable row level security;

drop policy if exists verification_requests_select_own on public.verification_requests;
create policy verification_requests_select_own
  on public.verification_requests for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists verification_requests_insert_own on public.verification_requests;
create policy verification_requests_insert_own
  on public.verification_requests for insert to authenticated
  with check ((select auth.uid()) = user_id and status = 'pending');

grant select, insert on public.verification_requests to authenticated;
revoke all on schema private from public, anon, authenticated;

-- TIKORA Communities: additive schema; does not modify existing user or content rows.
create table if not exists public.communities (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 3 and 48),
  description text not null default '' check (char_length(description) <= 280),
  created_at timestamptz not null default now()
);
create index if not exists communities_created_at_idx on public.communities(created_at desc);
create index if not exists communities_owner_id_idx on public.communities(owner_id);

create table if not exists public.community_members (
  community_id uuid not null references public.communities(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'member' check (role in ('owner','member')),
  joined_at timestamptz not null default now(),
  primary key (community_id,user_id)
);
create index if not exists community_members_user_id_idx on public.community_members(user_id);

alter table public.communities enable row level security;
alter table public.community_members enable row level security;

drop policy if exists "Authenticated users can view communities" on public.communities;
create policy "Authenticated users can view communities"
  on public.communities for select to authenticated using (true);
drop policy if exists "Users create communities as owner" on public.communities;
create policy "Users create communities as owner"
  on public.communities for insert to authenticated with check (owner_id = auth.uid());
drop policy if exists "Owners update their communities" on public.communities;
create policy "Owners update their communities"
  on public.communities for update to authenticated
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());

drop policy if exists "Authenticated users view memberships" on public.community_members;
create policy "Authenticated users view memberships"
  on public.community_members for select to authenticated using (true);
drop policy if exists "Users join as themselves" on public.community_members;
create policy "Users join as themselves"
  on public.community_members for insert to authenticated
  with check (user_id = auth.uid() and role = 'member');
drop policy if exists "Users leave their memberships" on public.community_members;
create policy "Users leave their memberships"
  on public.community_members for delete to authenticated
  using (user_id = auth.uid() and role = 'member');

create or replace function public.add_community_owner_membership()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  insert into public.community_members(community_id,user_id,role)
  values (new.id,new.owner_id,'owner')
  on conflict (community_id,user_id) do nothing;
  return new;
end;
$$;
drop trigger if exists community_owner_membership_after_insert on public.communities;
create trigger community_owner_membership_after_insert
  after insert on public.communities
  for each row execute function public.add_community_owner_membership();

grant select, insert, update on public.communities to authenticated;
grant select, insert, delete on public.community_members to authenticated;

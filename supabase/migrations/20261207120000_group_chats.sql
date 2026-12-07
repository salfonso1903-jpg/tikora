-- TIKORA group conversations. Additive migration: existing direct messages are untouched.
create table if not exists public.tikora_groups (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 1 and 60),
  avatar_url text,
  created_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.tikora_group_members (
  group_id uuid not null references public.tikora_groups(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'member' check (role in ('admin','member')),
  joined_at timestamptz not null default now(),
  primary key (group_id,user_id)
);

create table if not exists public.tikora_group_messages (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.tikora_groups(id) on delete cascade,
  sender_id uuid not null references auth.users(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 10000),
  created_at timestamptz not null default now()
);

create index if not exists tikora_group_messages_group_created_idx
  on public.tikora_group_messages(group_id,created_at desc);
create index if not exists tikora_group_members_user_idx
  on public.tikora_group_members(user_id,group_id);

alter table public.tikora_groups enable row level security;
alter table public.tikora_group_members enable row level security;
alter table public.tikora_group_messages enable row level security;

create or replace function public.tikora_is_group_member(p_group_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.tikora_group_members gm
    where gm.group_id=p_group_id and gm.user_id=auth.uid()
  );
$$;

revoke all on function public.tikora_is_group_member(uuid) from public;
grant execute on function public.tikora_is_group_member(uuid) to authenticated;

drop policy if exists "group members can view groups" on public.tikora_groups;
create policy "group members can view groups" on public.tikora_groups
  for select to authenticated using (public.tikora_is_group_member(id));

drop policy if exists "members can view group membership" on public.tikora_group_members;
create policy "members can view group membership" on public.tikora_group_members
  for select to authenticated using (public.tikora_is_group_member(group_id));

drop policy if exists "group members can read messages" on public.tikora_group_messages;
create policy "group members can read messages" on public.tikora_group_messages
  for select to authenticated using (public.tikora_is_group_member(group_id));

drop policy if exists "members can send group messages as themselves" on public.tikora_group_messages;
create policy "members can send group messages as themselves" on public.tikora_group_messages
  for insert to authenticated
  with check (sender_id=auth.uid() and public.tikora_is_group_member(group_id));

create or replace function public.tikora_create_group(p_name text, p_member_ids uuid[])
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_group_id uuid;
  v_member_count integer;
begin
  if auth.uid() is null then raise exception 'Oturum gerekli'; end if;
  if p_name is null or char_length(trim(p_name)) < 1 or char_length(trim(p_name)) > 60 then
    raise exception 'Grup adı 1-60 karakter olmalı';
  end if;
  select count(distinct member_id) into v_member_count
  from unnest(coalesce(p_member_ids, array[]::uuid[])) as member_id
  where member_id is not null and member_id <> auth.uid();
  if v_member_count < 1 then raise exception 'Grup için en az bir kişi seçmelisin'; end if;
  if v_member_count > 49 then raise exception 'Bir gruba en fazla 50 kişi eklenebilir'; end if;
  if exists (
    select 1
    from unnest(coalesce(p_member_ids, array[]::uuid[])) as member_id
    left join public.profiles p on p.id = member_id
    where member_id is not null and member_id <> auth.uid() and p.id is null
  ) then raise exception 'Seçilen kullanıcılardan biri bulunamadı'; end if;

  insert into public.tikora_groups(name,created_by)
  values(trim(p_name),auth.uid()) returning id into v_group_id;

  insert into public.tikora_group_members(group_id,user_id,role)
  values(v_group_id,auth.uid(),'admin');

  insert into public.tikora_group_members(group_id,user_id,role)
  select v_group_id,member_id,'member'
  from (
    select distinct member_id
    from unnest(coalesce(p_member_ids, array[]::uuid[])) as member_id
    where member_id is not null and member_id <> auth.uid()
  ) selected_members;

  return v_group_id;
end;
$$;

create or replace function public.tikora_add_group_members(p_group_id uuid,p_member_ids uuid[])
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v_added integer;
begin
  if auth.uid() is null then raise exception 'Oturum gerekli'; end if;
  if not exists (
    select 1 from public.tikora_group_members
    where group_id=p_group_id and user_id=auth.uid() and role='admin'
  ) then raise exception 'Yalnızca grup yöneticisi üye ekleyebilir'; end if;
  if exists (
    select 1 from unnest(coalesce(p_member_ids,array[]::uuid[])) as member_id
    left join public.profiles p on p.id=member_id
    where member_id is not null and p.id is null
  ) then raise exception 'Seçilen kullanıcılardan biri bulunamadı'; end if;
  insert into public.tikora_group_members(group_id,user_id,role)
  select p_group_id,member_id,'member'
  from (
    select distinct member_id
    from unnest(coalesce(p_member_ids,array[]::uuid[])) as member_id
    where member_id is not null
  ) selected
  on conflict(group_id,user_id) do nothing;
  get diagnostics v_added = row_count;
  return v_added;
end;
$$;

create or replace function public.tikora_rename_group(p_group_id uuid,p_name text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null then raise exception 'Oturum gerekli'; end if;
  if p_name is null or char_length(trim(p_name)) < 1 or char_length(trim(p_name)) > 60 then
    raise exception 'Grup adı 1-60 karakter olmalı';
  end if;
  update public.tikora_groups
  set name=trim(p_name),updated_at=now()
  where id=p_group_id and exists (
    select 1 from public.tikora_group_members gm
    where gm.group_id=p_group_id and gm.user_id=auth.uid() and gm.role='admin'
  );
  if not found then raise exception 'Grup bulunamadı veya yönetici değilsin'; end if;
end;
$$;

revoke all on function public.tikora_create_group(text,uuid[]) from public;
revoke all on function public.tikora_add_group_members(uuid,uuid[]) from public;
revoke all on function public.tikora_rename_group(uuid,text) from public;
grant execute on function public.tikora_create_group(text,uuid[]) to authenticated;
grant execute on function public.tikora_add_group_members(uuid,uuid[]) to authenticated;
grant execute on function public.tikora_rename_group(uuid,text) to authenticated;

grant select on public.tikora_groups,public.tikora_group_members,public.tikora_group_messages to authenticated;
grant insert on public.tikora_group_messages to authenticated;

do $
begin
  if exists (select 1 from pg_publication where pubname='supabase_realtime') then
    begin
      execute 'alter publication supabase_realtime add table public.tikora_group_messages';
    exception when duplicate_object then
      null;
    end;
  end if;
end;
$;

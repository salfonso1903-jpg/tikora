-- Additive group-chat permissions and Realtime publication.
-- Existing tables, rows, and current one-to-one messaging policies remain untouched.
-- Group membership is controlled by the group creator; users cannot self-join arbitrary groups.
drop policy if exists tikora_group_members_join_self on public.group_members;
alter table public.chat_groups enable row level security;
alter table public.group_members enable row level security;
alter table public.group_messages enable row level security;

grant select, insert on public.chat_groups to authenticated;
grant select, insert on public.group_members to authenticated;
grant select, insert on public.group_messages to authenticated;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname='public' and tablename='group_members'
      and policyname='tikora_group_members_owner_add'
  ) then
    create policy tikora_group_members_owner_add
      on public.group_members
      for insert to authenticated
      with check (
        role = 'member'
        and exists (
          select 1 from public.chat_groups g
          where g.id = group_members.group_id
            and g.created_by = (select auth.uid())
        )
      );
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname='public' and tablename='group_members'
      and policyname='tikora_group_members_owner_read'
  ) then
    create policy tikora_group_members_owner_read
      on public.group_members
      for select to authenticated
      using (
        exists (
          select 1 from public.chat_groups g
          where g.id = group_members.group_id
            and g.created_by = (select auth.uid())
        )
      );
  end if;
end
$$;

do $$
begin
  if exists (select 1 from pg_publication where pubname='supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
       where pubname='supabase_realtime'
         and schemaname='public' and tablename='group_messages'
     ) then
    alter publication supabase_realtime add table public.group_messages;
  end if;
end
$$;
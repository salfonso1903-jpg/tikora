-- Secure and enable public discovery for the existing TIKORA group-chat tables.
-- No existing group, member, or message rows are deleted or rewritten.
drop policy if exists chat_groups_insert on public.chat_groups;
drop policy if exists chat_groups_select on public.chat_groups;
drop policy if exists tikora_groups_insert on public.chat_groups;
drop policy if exists tikora_groups_select on public.chat_groups;
create policy tikora_groups_authenticated_discovery
  on public.chat_groups for select to authenticated using (true);
create policy tikora_groups_create_as_self
  on public.chat_groups for insert to authenticated
  with check (created_by = auth.uid());

drop policy if exists group_members_insert on public.group_members;
drop policy if exists group_members_select on public.group_members;
drop policy if exists tikora_group_members_insert on public.group_members;
drop policy if exists tikora_group_members_select on public.group_members;
create policy tikora_group_members_read_self
  on public.group_members for select to authenticated
  using (user_id = auth.uid());
create policy tikora_group_members_join_self
  on public.group_members for insert to authenticated
  with check (user_id = auth.uid() and role = 'member');
create policy tikora_group_members_leave_self
  on public.group_members for delete to authenticated
  using (user_id = auth.uid());

drop policy if exists group_messages_insert on public.group_messages;
drop policy if exists group_messages_select on public.group_messages;
drop policy if exists tikora_group_messages_insert on public.group_messages;
drop policy if exists tikora_group_messages_select on public.group_messages;
create policy tikora_group_messages_read_members
  on public.group_messages for select to authenticated
  using (exists (
    select 1 from public.group_members gm
    where gm.group_id = group_messages.group_id
      and gm.user_id = auth.uid()
  ));
create policy tikora_group_messages_send_members
  on public.group_messages for insert to authenticated
  with check (
    sender_id = auth.uid()
    and exists (
      select 1 from public.group_members gm
      where gm.group_id = group_messages.group_id
        and gm.user_id = auth.uid()
    )
  );

create unique index if not exists group_members_group_user_unique
  on public.group_members(group_id,user_id);

grant select, insert on public.chat_groups to authenticated;
grant select, insert, delete on public.group_members to authenticated;
grant select, insert on public.group_messages to authenticated;

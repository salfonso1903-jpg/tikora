drop policy if exists tikora_prevent_direct_private_follows on public.follows;
create policy tikora_prevent_direct_private_follows
  on public.follows as restrictive for insert
  with check (
    exists (
      select 1 from public.profiles p
      where p.id = follows.following_id
        and coalesce(p.is_private,false) = false
    )
  );

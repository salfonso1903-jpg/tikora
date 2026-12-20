-- Evaluate the MFA gate once per statement, not once for every row, on
-- high-traffic user-content tables.
do $$
declare r record;
begin
  for r in
    select schemaname, tablename, policyname
    from pg_policies
    where schemaname='public'
      and policyname='tikora_require_aal2_when_mfa_enabled'
      and tablename = any(array[
        'posts','stories','follows','blocks','profiles','messages',
        'notifications','user_settings','comments','likes',
        'story_comments','story_likes'
      ])
  loop
    execute format(
      'alter policy %I on %I.%I using ((select private.tikora_mfa_access_allowed())) with check ((select private.tikora_mfa_access_allowed()))',
      r.policyname, r.schemaname, r.tablename
    );
  end loop;
end $$;

alter policy blocks_select on public.blocks
  using ((select auth.uid()) = blocker_id);
alter policy tikora_block_select on public.blocks
  using ((select auth.uid()) = blocker_id);

alter policy stories_select_active on public.stories
  using ((expires_at > now()) or (user_id = (select auth.uid())));

alter policy "participants read messages" on public.messages
  using (((select auth.uid()) = sender_id) or ((select auth.uid()) = receiver_id));
alter policy tikora_messages_read on public.messages
  using (((select auth.uid()) = sender_id) or ((select auth.uid()) = receiver_id));

alter policy notifications_select on public.notifications
  using ((select auth.uid()) = user_id);
alter policy tikora_notif_select on public.notifications
  using ((select auth.uid()) = user_id);
alter policy notifications_update on public.notifications
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
alter policy tikora_notif_update on public.notifications
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

alter policy user_settings_all on public.user_settings
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
alter policy tikora_user_settings_select on public.user_settings
  using ((select auth.uid()) = user_id);
alter policy tikora_user_settings_update on public.user_settings
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create index if not exists tikora_posts_video_feed_idx
  on public.posts (created_at desc)
  where media_type = 'video';
create index if not exists tikora_stories_recent_expiry_idx
  on public.stories (created_at desc, expires_at);

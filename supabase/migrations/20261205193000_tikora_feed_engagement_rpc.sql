-- Aggregate feed engagement in one indexed RPC instead of downloading every like/comment row.
-- SECURITY INVOKER preserves the caller's existing table RLS policies.
create or replace function public.tikora_get_post_engagement(p_post_ids uuid[])
returns table (
  post_id uuid,
  like_count bigint,
  comment_count bigint,
  viewer_liked boolean
)
language sql
stable
security invoker
set search_path = public
as $$
  select
    ids.post_id,
    (select count(*) from public.likes l where l.post_id = ids.post_id) as like_count,
    (select count(*) from public.comments c where c.post_id = ids.post_id) as comment_count,
    exists (
      select 1 from public.likes mine
      where mine.post_id = ids.post_id and mine.user_id = auth.uid()
    ) as viewer_liked
  from unnest(coalesce(p_post_ids, '{}'::uuid[])) as ids(post_id)
  where ids.post_id is not null;
$$;

grant execute on function public.tikora_get_post_engagement(uuid[]) to authenticated;

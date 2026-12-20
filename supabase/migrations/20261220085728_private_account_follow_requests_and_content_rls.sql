create table if not exists public.follow_requests (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references public.profiles(id) on delete cascade,
  receiver_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'pending'
    check (status in ('pending','accepted','rejected')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint follow_requests_no_self check (sender_id <> receiver_id)
);

create unique index if not exists follow_requests_one_pending_pair
  on public.follow_requests(sender_id, receiver_id)
  where status='pending';
create index if not exists follow_requests_receiver_pending
  on public.follow_requests(receiver_id, created_at desc)
  where status='pending';

alter table public.follow_requests enable row level security;
grant select, insert, delete on public.follow_requests to authenticated;

drop policy if exists follow_requests_select_participants on public.follow_requests;
create policy follow_requests_select_participants
  on public.follow_requests for select to authenticated
  using ((select auth.uid()) = sender_id or (select auth.uid()) = receiver_id);

drop policy if exists follow_requests_insert_private_only on public.follow_requests;
create policy follow_requests_insert_private_only
  on public.follow_requests for insert to authenticated
  with check (
    (select auth.uid()) = sender_id
    and sender_id <> receiver_id
    and exists (
      select 1 from public.profiles p
      where p.id = receiver_id and coalesce(p.is_private,false) = true
    )
    and not exists (
      select 1 from public.follows f
      where f.follower_id = sender_id and f.following_id = receiver_id
    )
  );

drop policy if exists follow_requests_delete_sender_pending on public.follow_requests;
create policy follow_requests_delete_sender_pending
  on public.follow_requests for delete to authenticated
  using ((select auth.uid()) = sender_id and status = 'pending');

create or replace function public.notify_private_follow_request()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.notifications(user_id, actor_id, type, reference_id, content, is_read)
  values (new.receiver_id, new.sender_id, 'follow_request', new.id, 'Sana takip isteği gönderdi', false);
  return new;
end;
$$;
revoke all on function public.notify_private_follow_request() from public, anon, authenticated;
drop trigger if exists trg_notify_private_follow_request on public.follow_requests;
create trigger trg_notify_private_follow_request
  after insert on public.follow_requests
  for each row execute function public.notify_private_follow_request();

create or replace function public.respond_to_follow_request(p_request_id uuid, p_accept boolean)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  request_row public.follow_requests%rowtype;
begin
  if (select auth.uid()) is null then
    raise exception 'Oturum açman gerekiyor.';
  end if;

  select * into request_row
  from public.follow_requests
  where id = p_request_id
    and receiver_id = (select auth.uid())
    and status = 'pending'
  for update;

  if not found then
    raise exception 'Bekleyen takip isteği bulunamadı veya daha önce yanıtlandı.';
  end if;

  if p_accept then
    insert into public.follows(follower_id, following_id)
    values (request_row.sender_id, request_row.receiver_id)
    on conflict (follower_id, following_id) do nothing;
  end if;

  update public.follow_requests
    set status = case when p_accept then 'accepted' else 'rejected' end,
        updated_at = now()
    where id = request_row.id;

  if p_accept then
    insert into public.notifications(user_id, actor_id, type, reference_id, content, is_read)
    values (
      request_row.sender_id,
      request_row.receiver_id,
      'follow_accepted',
      request_row.id,
      'Takip isteğin kabul edildi',
      false
    );
  end if;

  return true;
end;
$$;
revoke all on function public.respond_to_follow_request(uuid, boolean) from public, anon;
grant execute on function public.respond_to_follow_request(uuid, boolean) to authenticated;

drop policy if exists tikora_private_posts_visibility on public.posts;
create policy tikora_private_posts_visibility
  on public.posts as restrictive for select
  using (
    user_id = (select auth.uid())
    or exists (
      select 1 from public.profiles p
      where p.id = posts.user_id and coalesce(p.is_private,false) = false
    )
    or exists (
      select 1 from public.follows f
      where f.follower_id = (select auth.uid())
        and f.following_id = posts.user_id
    )
  );

drop policy if exists tikora_private_comments_visibility on public.comments;
create policy tikora_private_comments_visibility
  on public.comments as restrictive for select
  using (
    exists (select 1 from public.posts p where p.id = comments.post_id)
  );
drop policy if exists tikora_private_comments_insert_guard on public.comments;
create policy tikora_private_comments_insert_guard
  on public.comments as restrictive for insert
  with check (
    exists (select 1 from public.posts p where p.id = comments.post_id)
  );

drop policy if exists tikora_private_likes_visibility on public.likes;
create policy tikora_private_likes_visibility
  on public.likes as restrictive for select
  using (
    exists (select 1 from public.posts p where p.id = likes.post_id)
  );
drop policy if exists tikora_private_likes_insert_guard on public.likes;
create policy tikora_private_likes_insert_guard
  on public.likes as restrictive for insert
  with check (
    exists (select 1 from public.posts p where p.id = likes.post_id)
  );

drop policy if exists tikora_private_stories_visibility on public.stories;
create policy tikora_private_stories_visibility
  on public.stories as restrictive for select
  using (
    user_id = (select auth.uid())
    or exists (
      select 1 from public.profiles p
      where p.id = stories.user_id and coalesce(p.is_private,false) = false
    )
    or exists (
      select 1 from public.follows f
      where f.follower_id = (select auth.uid())
        and f.following_id = stories.user_id
    )
  );

drop policy if exists tikora_private_story_comments_visibility on public.story_comments;
create policy tikora_private_story_comments_visibility
  on public.story_comments as restrictive for select
  using (exists (select 1 from public.stories s where s.id = story_comments.story_id));
drop policy if exists tikora_private_story_likes_visibility on public.story_likes;
create policy tikora_private_story_likes_visibility
  on public.story_likes as restrictive for select
  using (exists (select 1 from public.stories s where s.id = story_likes.story_id));

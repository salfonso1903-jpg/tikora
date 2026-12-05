-- Additive indexes for the measured TIKORA profile and inbox query patterns.
-- No rows, columns, policies, or existing indexes are modified or removed.
create index if not exists follows_following_id_idx
  on public.follows (following_id);

create index if not exists posts_user_created_at_idx
  on public.posts (user_id, created_at desc);

create index if not exists message_hidden_for_user_user_id_idx
  on public.message_hidden_for_user (user_id);

create index if not exists conversation_clears_peer_id_idx
  on public.conversation_clears (peer_id);

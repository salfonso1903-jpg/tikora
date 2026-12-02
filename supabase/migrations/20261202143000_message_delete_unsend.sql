-- Additive message visibility and unsend support. Existing message rows are preserved.
create table if not exists public.message_hidden_for_user (message_id uuid not null references public.messages(id) on delete cascade,user_id uuid not null references auth.users(id) on delete cascade,created_at timestamptz not null default now(),primary key(message_id,user_id));
alter table public.message_hidden_for_user enable row level security;
grant select on public.message_hidden_for_user to authenticated;
drop policy if exists "users read own hidden messages" on public.message_hidden_for_user;
create policy "users read own hidden messages" on public.message_hidden_for_user for select to authenticated using (user_id=auth.uid());
create table if not exists public.conversation_clears (user_id uuid not null references auth.users(id) on delete cascade,peer_id uuid not null references auth.users(id) on delete cascade,cleared_at timestamptz not null default now(),primary key(user_id,peer_id),check(user_id<>peer_id));
alter table public.conversation_clears enable row level security;
grant select on public.conversation_clears to authenticated;
drop policy if exists "users read own conversation clears" on public.conversation_clears;
create policy "users read own conversation clears" on public.conversation_clears for select to authenticated using(user_id=auth.uid());
create or replace function public.tikora_delete_message_for_me(p_message_id uuid) returns void language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if auth.uid() is null then raise exception 'Oturum gerekli'; end if;
 if not exists(select 1 from public.messages m where m.id=p_message_id and auth.uid() in(m.sender_id,m.receiver_id)) then raise exception 'Mesaj bulunamadı veya erişim izni yok'; end if;
 insert into public.message_hidden_for_user(message_id,user_id) values(p_message_id,auth.uid()) on conflict do nothing;
end; $$;
create or replace function public.tikora_unsend_message(p_message_id uuid) returns void language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if auth.uid() is null then raise exception 'Oturum gerekli'; end if;
 update public.messages set body='Bu mesaj gönderimden geri alındı.',media_url=null,media_type=null where id=p_message_id and sender_id=auth.uid();
 if not found then raise exception 'Yalnızca kendi gönderdiğin mesajı geri alabilirsin'; end if;
end; $$;
create or replace function public.tikora_clear_chat_for_me(p_peer_id uuid) returns void language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if auth.uid() is null or p_peer_id is null or p_peer_id=auth.uid() then raise exception 'Geçersiz sohbet'; end if;
 insert into public.conversation_clears(user_id,peer_id,cleared_at) values(auth.uid(),p_peer_id,now()) on conflict(user_id,peer_id) do update set cleared_at=excluded.cleared_at;
end; $$;
revoke all on function public.tikora_delete_message_for_me(uuid) from public;
revoke all on function public.tikora_unsend_message(uuid) from public;
revoke all on function public.tikora_clear_chat_for_me(uuid) from public;
grant execute on function public.tikora_delete_message_for_me(uuid) to authenticated;
grant execute on function public.tikora_unsend_message(uuid) to authenticated;
grant execute on function public.tikora_clear_chat_for_me(uuid) to authenticated;

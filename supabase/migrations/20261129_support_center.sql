-- TIKORA support inbox
create table if not exists public.support_tickets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  category text not null default 'Genel destek',
  subject text not null check (char_length(subject) between 3 and 120),
  message text not null check (char_length(message) between 10 and 5000),
  status text not null default 'open' check (status in ('open','reviewing','resolved')),
  auto_reply text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists support_tickets_user_created_idx on public.support_tickets(user_id, created_at desc);
create index if not exists support_tickets_status_created_idx on public.support_tickets(status, created_at desc);
alter table public.support_tickets enable row level security;
drop policy if exists "Users create own support tickets" on public.support_tickets;
create policy "Users create own support tickets" on public.support_tickets
for insert to authenticated with check (auth.uid() = user_id);
drop policy if exists "Users and support admin read tickets" on public.support_tickets;
create policy "Users and support admin read tickets" on public.support_tickets
for select to authenticated using (
  auth.uid() = user_id or lower(coalesce(auth.jwt()->>'email','')) = '07alfonso15@gmail.com'
);
drop policy if exists "Support admin updates tickets" on public.support_tickets;
create policy "Support admin updates tickets" on public.support_tickets
for update to authenticated using (
  lower(coalesce(auth.jwt()->>'email','')) = '07alfonso15@gmail.com'
) with check (
  lower(coalesce(auth.jwt()->>'email','')) = '07alfonso15@gmail.com'
);

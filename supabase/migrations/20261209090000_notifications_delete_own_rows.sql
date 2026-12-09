create policy notifications_delete on public.notifications for delete to authenticated using (auth.uid() = user_id);

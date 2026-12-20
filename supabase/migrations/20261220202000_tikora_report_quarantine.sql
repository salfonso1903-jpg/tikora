-- Quarantine PLAY content when a serious safety or copyright report is submitted.
-- This is a temporary review hold, not an automatic finding of infringement.
create or replace function private.tikora_quarantine_reported_play_content()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.post_id is not null
     and new.report_type in ('copyright','child_safety','sexual_content','violence_hate','illegal_activity') then
    update public.tikora_play_rights
      set status = 'under_review',
          auto_flags = array(
            select distinct flag
            from unnest(
              coalesce(auto_flags, '{}'::text[])
              || array['user_report:' || new.report_type]::text[]
            ) as flag
          ),
          review_reason = 'Kullanıcı telif/güvenlik bildirimi nedeniyle geçici yönetici incelemesi bekliyor.'
      where post_id = new.post_id
        and status = 'active';
  end if;
  return new;
end;
$$;
revoke all on function private.tikora_quarantine_reported_play_content() from public, anon, authenticated;
drop trigger if exists trg_tikora_quarantine_reported_play_content on public.reports;
create trigger trg_tikora_quarantine_reported_play_content
  after insert on public.reports
  for each row
  execute function private.tikora_quarantine_reported_play_content();

-- Do not automatically publish video uploads until an audiovisual video-fingerprint provider is connected.
-- ACRCloud in this integration identifies music/audio; it is not a film/series visual fingerprint registry.
alter table public.tikora_play_rights
  add column if not exists video_fingerprint_status text not null default 'unavailable';

comment on column public.tikora_play_rights.video_fingerprint_status is
  'Audiovisual video fingerprint check. unavailable means no global video rights registry is connected; videos require human rights review before publication.';

create or replace function public.tikora_publish_play_post(
  p_caption text,
  p_media_url text,
  p_media_type text,
  p_content_kind text,
  p_rights_basis text,
  p_rights_details text,
  p_attribution text,
  p_license_url text,
  p_status text,
  p_auto_flags text[],
  p_evidence_storage_path text
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_user_id uuid := (select auth.uid());
  v_post_id uuid;
begin
  if v_user_id is null then
    raise exception 'Giriş yapman gerekiyor.';
  end if;
  if p_media_url is null or length(p_media_url) > 4096 then
    raise exception 'Geçerli medya bağlantısı gerekli.';
  end if;
  if p_media_type not in ('video','audio') then
    raise exception 'TIKORA PLAY yalnızca ses veya video dosyası kabul eder.';
  end if;
  if p_status <> 'under_review' then
    raise exception 'TIKORA PLAY yüklemeleri ilk olarak özel incelemeye alınmalıdır.';
  end if;
  if p_rights_basis not in ('original','authorized','public_domain','creative_commons') then
    raise exception 'Geçersiz hak dayanağı.';
  end if;
  if p_content_kind not in (
    'video','shorts','movie','series','cartoon','music','music_video',
    'podcast','trailer','documentary','sports','gaming','education','other'
  ) then
    raise exception 'Geçersiz içerik kategorisi.';
  end if;

  insert into public.posts(user_id, caption, media_url, media_type)
  values (v_user_id, p_caption, p_media_url, p_media_type)
  returning id into v_post_id;

  insert into public.tikora_play_rights(
    post_id, uploader_id, content_kind, rights_basis, rights_details,
    attribution, license_url, status, auto_flags, review_reason,
    evidence_storage_path, video_fingerprint_status
  ) values (
    v_post_id, v_user_id, p_content_kind, p_rights_basis, p_rights_details,
    p_attribution, p_license_url, 'under_review', coalesce(p_auto_flags,'{}'::text[]),
    'TIKORA PLAY yeni yüklemeleri özel karantinada başlar; telif ve güvenlik incelemesi tamamlanmadan yayınlanmaz.',
    p_evidence_storage_path,
    case when p_media_type = 'audio' then 'not_required' else 'unavailable' end
  );

  return v_post_id;
end;
$$;
revoke all on function public.tikora_publish_play_post(text,text,text,text,text,text,text,text,text,text[],text) from public, anon;
grant execute on function public.tikora_publish_play_post(text,text,text,text,text,text,text,text,text,text[],text) to authenticated;
notify pgrst, 'reload schema';

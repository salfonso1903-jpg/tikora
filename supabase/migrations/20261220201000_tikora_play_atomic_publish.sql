-- Atomically create a PLAY post and its rights record in one transaction.
-- This prevents a new upload from briefly appearing in public feeds before its rights row exists.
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
  if p_status not in ('active','under_review') then
    raise exception 'Geçersiz ilk inceleme durumu.';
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
    evidence_storage_path
  ) values (
    v_post_id, v_user_id, p_content_kind, p_rights_basis, p_rights_details,
    p_attribution, p_license_url, p_status, coalesce(p_auto_flags,'{}'::text[]),
    case when cardinality(coalesce(p_auto_flags,'{}'::text[])) > 0
      then 'Otomatik ön kontrol şüpheli içerik veya doğrulanması gereken hak belgesi işaretledi.'
      else 'Otomatik metadata ön kontrolü tamamlandı; parmak izi taraması değildir.'
    end,
    p_evidence_storage_path
  );

  return v_post_id;
end;
$$;
revoke all on function public.tikora_publish_play_post(text,text,text,text,text,text,text,text,text,text[],text) from public, anon;
grant execute on function public.tikora_publish_play_post(text,text,text,text,text,text,text,text,text,text[],text) to authenticated;
notify pgrst, 'reload schema';

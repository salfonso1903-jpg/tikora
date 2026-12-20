-- Prevent clients from writing directly into the publicly readable PLAY bucket.
-- The server-side moderator function is the only path that promotes approved files.
drop policy if exists tikora_play_media_owner_insert on storage.objects;
drop policy if exists tikora_play_media_owner_update on storage.objects;
revoke update on public.tikora_play_rights from authenticated;
drop policy if exists tikora_play_admin_review_rights on public.tikora_play_rights;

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
  v_quarantine_path text;
begin
  if v_user_id is null then
    raise exception 'Giriş yapman gerekiyor.';
  end if;
  if p_media_url is null or length(p_media_url) > 4096 or p_media_url not like 'quarantine://%' then
    raise exception 'TIKORA PLAY medyası önce özel karantina alanına yüklenmelidir.';
  end if;
  v_quarantine_path := substring(p_media_url from length('quarantine://') + 1);
  if v_quarantine_path is null
     or v_quarantine_path = ''
     or split_part(v_quarantine_path, '/', 1) <> v_user_id::text
     or position('..' in v_quarantine_path) > 0
     or position(chr(92) in v_quarantine_path) > 0 then
    raise exception 'Karantina dosya yolu veya dosya sahibi doğrulanamadı.';
  end if;
  if p_media_type not in ('video','audio') then
    raise exception 'TIKORA PLAY yalnızca ses veya video dosyası kabul eder.';
  end if;
  if p_status <> 'under_review' then
    raise exception 'TIKORA PLAY yüklemeleri yalnızca özel incelemeye alınabilir.';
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
  if p_rights_basis = 'authorized' and (
    coalesce(length(trim(p_rights_details)),0) < 12
    or coalesce(length(trim(p_attribution)),0) < 2
    or p_evidence_storage_path is null
  ) then
    raise exception 'Hak sahibinin yazılı izni, adı ve izin kapsamı zorunludur.';
  end if;
  if p_rights_basis in ('creative_commons','public_domain') and (
    coalesce(length(trim(p_rights_details)),0) < 12
    or p_license_url is null
    or p_license_url not like 'https://%'
  ) then
    raise exception 'Lisans/kamu malı kaynağı ve geçerli HTTPS bağlantısı zorunludur.';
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
    'Yeni PLAY yüklemesi özel karantinada. Telif ve güvenlik kontrolü tamamlanmadan yayımlanamaz.',
    p_evidence_storage_path,
    case when p_media_type = 'audio' then 'pending' else 'pending' end
  );

  return v_post_id;
end;
$$;
revoke all on function public.tikora_publish_play_post(text,text,text,text,text,text,text,text,text,text[],text) from public, anon;
grant execute on function public.tikora_publish_play_post(text,text,text,text,text,text,text,text,text,text[],text) to authenticated;
notify pgrst, 'reload schema';

-- TIKORA PLAY: upload every new media file into a private quarantine bucket.
-- Publication code promotes the file to tikora-play-media only after rights review.
update storage.buckets
set public = false,
    file_size_limit = 5368709120,
    allowed_mime_types = array[
      'video/mp4','video/quicktime','video/webm','video/x-matroska',
      'video/avi','video/x-msvideo','video/mpeg','video/ogg','video/3gpp',
      'video/x-ms-wmv','audio/mpeg','audio/mp4','audio/aac','audio/wav',
      'audio/x-wav','audio/ogg','audio/webm','audio/x-m4a','audio/flac','audio/x-flac',
      'application/octet-stream'
    ]::text[]
where id = 'tikora-play-quarantine';

-- Never make the quarantine bucket public, including on reruns.

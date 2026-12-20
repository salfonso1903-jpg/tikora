-- Extend common video/audio formats supported by the PLAY upload picker.
update storage.buckets
set allowed_mime_types = array[
  'video/mp4','video/quicktime','video/webm','video/x-matroska',
  'video/avi','video/x-msvideo','video/mpeg','video/ogg','video/3gpp',
  'video/x-ms-wmv','audio/mpeg','audio/mp4','audio/aac','audio/wav',
  'audio/x-wav','audio/ogg','audio/webm','audio/x-m4a','audio/flac','audio/x-flac'
]::text[]
where id='tikora-play-media';

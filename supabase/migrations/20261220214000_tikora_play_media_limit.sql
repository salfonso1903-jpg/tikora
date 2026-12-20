-- Raise the PLAY quarantine and publication object limits to a practical audio/video ceiling.
-- Supabase's project-wide Storage limit still takes precedence (Free projects are capped at 50 MB).
update storage.buckets
set file_size_limit = 471859200
where id in ('tikora-play-quarantine','media');

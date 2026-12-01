-- Additive TIKORA story editor and engagement support.
-- Existing stories and user data are preserved; no existing rows are deleted or rewritten.
ALTER TABLE public.stories
  ADD COLUMN IF NOT EXISTS text_overlay text,
  ADD COLUMN IF NOT EXISTS text_color text NOT NULL DEFAULT '#ffffff',
  ADD COLUMN IF NOT EXISTS music_url text,
  ADD COLUMN IF NOT EXISTS music_name text;

CREATE TABLE IF NOT EXISTS public.story_likes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  story_id uuid NOT NULL REFERENCES public.stories(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT story_likes_story_user_unique UNIQUE (story_id, user_id)
);

CREATE TABLE IF NOT EXISTS public.story_comments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  story_id uuid NOT NULL REFERENCES public.stories(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 1000),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS story_likes_story_id_idx ON public.story_likes(story_id);
CREATE INDEX IF NOT EXISTS story_comments_story_created_idx ON public.story_comments(story_id, created_at);

ALTER TABLE public.story_likes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.story_comments ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, DELETE ON public.story_likes TO authenticated;
GRANT SELECT, INSERT, DELETE ON public.story_comments TO authenticated;

CREATE POLICY story_likes_select_active
  ON public.story_likes FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.stories s
    WHERE s.id = story_likes.story_id
      AND (s.expires_at > now() OR s.user_id = auth.uid())
  ));

CREATE POLICY story_likes_insert_own_active
  ON public.story_likes FOR INSERT TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.stories s
      WHERE s.id = story_likes.story_id AND s.expires_at > now()
    )
  );

CREATE POLICY story_likes_delete_own
  ON public.story_likes FOR DELETE TO authenticated
  USING (user_id = auth.uid());

CREATE POLICY story_comments_select_active
  ON public.story_comments FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.stories s
    WHERE s.id = story_comments.story_id
      AND (s.expires_at > now() OR s.user_id = auth.uid())
  ));

CREATE POLICY story_comments_insert_own_active
  ON public.story_comments FOR INSERT TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    AND char_length(trim(body)) BETWEEN 1 AND 1000
    AND EXISTS (
      SELECT 1 FROM public.stories s
      WHERE s.id = story_comments.story_id AND s.expires_at > now()
    )
  );

CREATE POLICY story_comments_delete_own
  ON public.story_comments FOR DELETE TO authenticated
  USING (user_id = auth.uid());

-- Keep every existing MIME type and append common audio formats for story music.
UPDATE storage.buckets
SET allowed_mime_types = COALESCE(allowed_mime_types, ARRAY[]::text[]) ||
  ARRAY[
    'audio/mpeg','audio/mp4','audio/aac','audio/wav',
    'audio/x-wav','audio/ogg','audio/webm','audio/x-m4a'
  ]::text[]
WHERE id = 'media';

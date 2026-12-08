-- Additive story composer support for positioned stickers and interactive question/poll cards.
ALTER TABLE public.stories
  ADD COLUMN IF NOT EXISTS story_elements jsonb NOT NULL DEFAULT '[]'::jsonb;

CREATE TABLE IF NOT EXISTS public.story_interactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  story_id uuid NOT NULL UNIQUE REFERENCES public.stories(id) ON DELETE CASCADE,
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  interaction_type text NOT NULL CHECK (interaction_type IN ('question','poll')),
  prompt text NOT NULL CHECK (char_length(trim(prompt)) BETWEEN 1 AND 180),
  options jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((interaction_type = 'question' AND jsonb_typeof(options) = 'array' AND jsonb_array_length(options) = 0)
    OR (interaction_type = 'poll' AND jsonb_typeof(options) = 'array' AND jsonb_array_length(options) BETWEEN 2 AND 4))
);
CREATE TABLE IF NOT EXISTS public.story_interaction_responses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  interaction_id uuid NOT NULL REFERENCES public.story_interactions(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  response_text text NOT NULL CHECK (char_length(trim(response_text)) BETWEEN 1 AND 500),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT story_interaction_responses_once UNIQUE (interaction_id, user_id)
);
CREATE INDEX IF NOT EXISTS story_interactions_owner_idx ON public.story_interactions(owner_id, created_at DESC);
CREATE INDEX IF NOT EXISTS story_interaction_responses_interaction_idx ON public.story_interaction_responses(interaction_id, created_at DESC);
ALTER TABLE public.story_interactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.story_interaction_responses ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, DELETE ON public.story_interactions TO authenticated;
GRANT SELECT, INSERT ON public.story_interaction_responses TO authenticated;
CREATE POLICY story_interactions_select_active ON public.story_interactions FOR SELECT TO authenticated USING (
 EXISTS (SELECT 1 FROM public.stories s WHERE s.id=story_interactions.story_id AND (s.expires_at>now() OR s.user_id=auth.uid()))
);
CREATE POLICY story_interactions_insert_own_story ON public.story_interactions FOR INSERT TO authenticated WITH CHECK (
 owner_id=auth.uid() AND EXISTS (SELECT 1 FROM public.stories s WHERE s.id=story_interactions.story_id AND s.user_id=auth.uid())
);
CREATE POLICY story_interactions_delete_own ON public.story_interactions FOR DELETE TO authenticated USING (owner_id=auth.uid());
CREATE POLICY story_interaction_responses_select_participant ON public.story_interaction_responses FOR SELECT TO authenticated USING (
 user_id=auth.uid() OR EXISTS (SELECT 1 FROM public.story_interactions i WHERE i.id=story_interaction_responses.interaction_id AND i.owner_id=auth.uid())
);
CREATE POLICY story_interaction_responses_insert_active ON public.story_interaction_responses FOR INSERT TO authenticated WITH CHECK (
 user_id=auth.uid() AND EXISTS (
  SELECT 1 FROM public.story_interactions i JOIN public.stories s ON s.id=i.story_id
  WHERE i.id=story_interaction_responses.interaction_id AND s.expires_at>now() AND s.user_id<>auth.uid()
 )
);

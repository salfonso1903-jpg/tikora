-- Restore authenticated access to tagged-post features without changing any existing rows.
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.post_tags TO authenticated;

DROP POLICY IF EXISTS post_tags_update ON public.post_tags;
CREATE POLICY post_tags_update
  ON public.post_tags
  FOR UPDATE
  TO authenticated
  USING (tagged_by = auth.uid())
  WITH CHECK (tagged_by = auth.uid());

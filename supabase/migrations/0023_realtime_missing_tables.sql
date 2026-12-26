-- Live updates stopped arriving because two tables the app listens to were never added to the
-- realtime publication. A channel that includes such a table still reports that it's subscribed,
-- but delivers no changes at all, so issues, labels and statuses went stale with company_domains,
-- and the inbox and relations with item_subscriptions.

DO $$
DECLARE
  v_table text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    RETURN;
  END IF;
  FOREACH v_table IN ARRAY ARRAY['company_domains', 'item_subscriptions']
  LOOP
    IF to_regclass(format('public.%I', v_table)) IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = v_table
    ) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', v_table);
    END IF;
  END LOOP;
END;
$$;

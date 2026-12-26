-- New top-level issues reported by a client are marked for triage. Production already had this;
-- this file records it, so running it there changes nothing. The 'triage_change' activity type
-- that goes with it is in the list in migration 0022.

ALTER TABLE public.items
  ADD COLUMN IF NOT EXISTS triage_at timestamptz;

CREATE OR REPLACE FUNCTION public.route_client_request()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.parent_id IS NULL AND NEW.reporter_source = 'Client' AND NEW.archived_at IS NULL THEN
    NEW.triage_at := coalesce(NEW.triage_at, now());
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_route_client_request ON public.items;
CREATE TRIGGER trg_route_client_request
  BEFORE INSERT ON public.items
  FOR EACH ROW
  EXECUTE FUNCTION public.route_client_request();

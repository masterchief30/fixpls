-- Project status is now project health: On track, At risk, or Off track.
ALTER TABLE public.projects DROP CONSTRAINT IF EXISTS projects_status_check;

UPDATE public.projects
SET status = CASE status
  WHEN 'paused' THEN 'at_risk'
  WHEN 'canceled' THEN 'off_track'
  ELSE 'on_track'
END;

ALTER TABLE public.projects ALTER COLUMN status SET DEFAULT 'on_track';
ALTER TABLE public.projects
  ADD CONSTRAINT projects_status_check
  CHECK (status IN ('on_track', 'at_risk', 'off_track'));

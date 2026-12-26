-- Pins the search path of the trigger function from migration 0022, so nothing in another schema can
-- stand in for what it calls. It only uses built-ins, so an empty path is enough.
ALTER FUNCTION public.protect_planning_update() SET search_path = '';

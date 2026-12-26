-- Personal API tokens, for the MCP endpoint (/api/mcp) and the fixpls command line tool.
-- A token acts as the person who created it, in every workspace they belong to.
-- Only a SHA-256 hash is stored: the token itself is shown once, when it's created.

CREATE TABLE IF NOT EXISTS public.api_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 80),
  token_hash text NOT NULL UNIQUE,
  -- The first characters of the token, to tell tokens apart in the list.
  token_prefix text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz
);

CREATE INDEX IF NOT EXISTS api_tokens_user_id_idx ON public.api_tokens (user_id);

ALTER TABLE public.api_tokens ENABLE ROW LEVEL SECURITY;

-- People see and revoke their own tokens. Rows are only created by create_api_token.
DROP POLICY IF EXISTS "API tokens viewable by owner" ON public.api_tokens;
CREATE POLICY "API tokens viewable by owner"
  ON public.api_tokens FOR SELECT
  TO authenticated
  USING (user_id = auth.uid());

DROP POLICY IF EXISTS "API tokens deletable by owner" ON public.api_tokens;
CREATE POLICY "API tokens deletable by owner"
  ON public.api_tokens FOR DELETE
  TO authenticated
  USING (user_id = auth.uid());

REVOKE ALL ON public.api_tokens FROM anon, authenticated;
GRANT SELECT (id, user_id, name, token_prefix, created_at, last_used_at) ON public.api_tokens TO authenticated;
GRANT DELETE ON public.api_tokens TO authenticated;

-- Creates a token for the signed-in person and returns it. This is the only time it can be read.
CREATE OR REPLACE FUNCTION public.create_api_token(p_name text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_name text := btrim(coalesce(p_name, ''));
  v_token text;
  v_row public.api_tokens;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Sign in to create an API token';
  END IF;
  IF v_name = '' THEN
    RAISE EXCEPTION 'Give the token a name';
  END IF;
  IF (SELECT count(*) FROM public.api_tokens WHERE user_id = v_user_id) >= 25 THEN
    RAISE EXCEPTION 'You have 25 API tokens already. Revoke one first.';
  END IF;

  -- 244 random bits from two v4 UUIDs.
  v_token := 'fpk_' || replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');

  INSERT INTO public.api_tokens (user_id, name, token_hash, token_prefix)
  VALUES (v_user_id, left(v_name, 80), encode(sha256(convert_to(v_token, 'UTF8')), 'hex'), left(v_token, 10))
  RETURNING * INTO v_row;

  RETURN jsonb_build_object(
    'id', v_row.id,
    'name', v_row.name,
    'token', v_token,
    'token_prefix', v_row.token_prefix,
    'created_at', v_row.created_at
  );
END;
$$;

REVOKE ALL ON FUNCTION public.create_api_token(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_api_token(text) TO authenticated;

-- Looks a token up by its hash and notes that it was used. Server only.
CREATE OR REPLACE FUNCTION public.use_api_token(p_token_hash text)
RETURNS uuid
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  UPDATE public.api_tokens
  SET last_used_at = now()
  WHERE token_hash = p_token_hash
  RETURNING user_id;
$$;

REVOKE ALL ON FUNCTION public.use_api_token(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.use_api_token(text) TO service_role;

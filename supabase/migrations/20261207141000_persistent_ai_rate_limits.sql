-- Migración: Cuotas persistentes y atómicas en PostgreSQL para Edge Functions de IA
-- Evita el reinicio de límites de uso ante cold starts o múltiples isolates en Deno.

CREATE TABLE IF NOT EXISTS public.ai_rate_limit_buckets (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  bucket_key text NOT NULL CHECK (char_length(trim(bucket_key)) > 0),
  window_started_at timestamptz NOT NULL DEFAULT now(),
  window_ms integer NOT NULL CHECK (window_ms > 0),
  request_count integer NOT NULL DEFAULT 0 CHECK (request_count >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, bucket_key)
);

CREATE INDEX IF NOT EXISTS idx_ai_rate_limit_buckets_updated_at
  ON public.ai_rate_limit_buckets (updated_at);

ALTER TABLE public.ai_rate_limit_buckets ENABLE ROW LEVEL SECURITY;

-- Cero acceso directo desde cliente (anon/authenticated); solo service_role vía RPC.
REVOKE ALL ON TABLE public.ai_rate_limit_buckets FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.consume_ai_rate_limit(
  p_user_id uuid,
  p_bucket_key text,
  p_limit integer,
  p_window_ms integer
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_now timestamptz := clock_timestamp();
  v_clean_key text := trim(coalesce(p_bucket_key, ''));
  v_window_start timestamptz;
  v_count integer;
  v_expires_at timestamptz;
  v_retry_after integer;
BEGIN
  IF p_user_id IS NULL OR v_clean_key = '' OR p_limit < 1 OR p_window_ms < 1 THEN
    RAISE EXCEPTION 'INVALID_RATE_LIMIT_ARGS';
  END IF;

  INSERT INTO public.ai_rate_limit_buckets (
    user_id,
    bucket_key,
    window_started_at,
    window_ms,
    request_count,
    updated_at
  )
  VALUES (p_user_id, v_clean_key, v_now, p_window_ms, 0, v_now)
  ON CONFLICT (user_id, bucket_key) DO NOTHING;

  SELECT window_started_at, request_count
  INTO v_window_start, v_count
  FROM public.ai_rate_limit_buckets
  WHERE user_id = p_user_id
    AND bucket_key = v_clean_key
  FOR UPDATE;

  v_expires_at := v_window_start + (p_window_ms * interval '1 millisecond');

  IF v_expires_at <= v_now THEN
    UPDATE public.ai_rate_limit_buckets
    SET
      window_started_at = v_now,
      window_ms = p_window_ms,
      request_count = 1,
      updated_at = v_now
    WHERE user_id = p_user_id
      AND bucket_key = v_clean_key;

    RETURN jsonb_build_object(
      'allowed', true,
      'retryAfter', 0,
      'remaining', GREATEST(0, p_limit - 1)
    );
  END IF;

  IF v_count >= p_limit THEN
    v_retry_after := GREATEST(1, CEIL(EXTRACT(EPOCH FROM (v_expires_at - v_now)))::integer);
    RETURN jsonb_build_object(
      'allowed', false,
      'retryAfter', v_retry_after,
      'remaining', 0
    );
  END IF;

  UPDATE public.ai_rate_limit_buckets
  SET
    window_ms = p_window_ms,
    request_count = v_count + 1,
    updated_at = v_now
  WHERE user_id = p_user_id
    AND bucket_key = v_clean_key;

  RETURN jsonb_build_object(
    'allowed', true,
    'retryAfter', 0,
    'remaining', GREATEST(0, p_limit - (v_count + 1))
  );
END;
$$;

REVOKE ALL ON FUNCTION public.consume_ai_rate_limit(uuid, text, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_ai_rate_limit(uuid, text, integer, integer) TO service_role;

-- Run once in the existing project's SQL editor before enabling generation.
-- No chat text is persisted. Only per-user/day counters and minute counters.
BEGIN;
CREATE SCHEMA IF NOT EXISTS dj_safety_ai_internal;
REVOKE ALL ON SCHEMA dj_safety_ai_internal FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA dj_safety_ai_internal TO service_role;
CREATE TABLE IF NOT EXISTS dj_safety_ai_internal.generation_budget (
  day date NOT NULL,
  subject text NOT NULL,
  requests integer NOT NULL DEFAULT 0 CHECK (requests >= 0),
  minute_at timestamptz,
  minute_requests integer NOT NULL DEFAULT 0 CHECK (minute_requests >= 0),
  PRIMARY KEY(day,subject)
);
ALTER TABLE dj_safety_ai_internal.generation_budget ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE dj_safety_ai_internal.generation_budget FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE dj_safety_ai_internal.generation_budget TO service_role;
CREATE OR REPLACE FUNCTION public.dj_safety_ai_reserve_generation(p_user uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  v_day date := (now() AT TIME ZONE 'UTC')::date;
  v_minute timestamptz := date_trunc('minute',now());
  v_subject text := p_user::text;
  v_total integer;
  v_user integer;
  v_last timestamptz;
  v_minute_count integer;
BEGIN
  IF p_user IS NULL THEN RETURN false; END IF;
  INSERT INTO dj_safety_ai_internal.generation_budget(day,subject) VALUES(v_day,'global') ON CONFLICT DO NOTHING;
  SELECT requests INTO v_total FROM dj_safety_ai_internal.generation_budget WHERE day=v_day AND subject='global' FOR UPDATE;
  IF v_total >= 1000 THEN RETURN false; END IF;
  INSERT INTO dj_safety_ai_internal.generation_budget(day,subject) VALUES(v_day,v_subject) ON CONFLICT DO NOTHING;
  SELECT requests,minute_at,minute_requests INTO v_user,v_last,v_minute_count FROM dj_safety_ai_internal.generation_budget WHERE day=v_day AND subject=v_subject FOR UPDATE;
  IF v_user >= 100 OR (v_last=v_minute AND v_minute_count>=10) THEN RETURN false; END IF;
  UPDATE dj_safety_ai_internal.generation_budget SET requests=requests+1 WHERE day=v_day AND subject='global';
  UPDATE dj_safety_ai_internal.generation_budget SET requests=requests+1,minute_at=v_minute,minute_requests=CASE WHEN v_last=v_minute THEN v_minute_count+1 ELSE 1 END WHERE day=v_day AND subject=v_subject;
  DELETE FROM dj_safety_ai_internal.generation_budget WHERE day<v_day-7;
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.dj_safety_ai_reserve_generation(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.dj_safety_ai_reserve_generation(uuid) TO service_role;
COMMIT;

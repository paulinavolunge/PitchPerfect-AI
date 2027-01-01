-- A practice round only counts toward a streak when the server scored it.
-- The app saves the round itself, so check each save against the scoring
-- record the server keeps (ai_rounds) and never trust the dates it sends.
CREATE OR REPLACE FUNCTION public.verify_practice_session_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN
  IF coalesce(auth.role(), '') NOT IN ('anon', 'authenticated') THEN
    RETURN NEW; -- trusted server writes
  END IF;

  -- No backdating or future-dating.
  NEW.created_at := now();
  NEW.completed_at := now();
  NEW.updated_at := now();

  IF NEW.status = 'scored' AND NOT EXISTS (
    SELECT 1 FROM public.ai_rounds
    WHERE subject = 'user:' || auth.uid()::text
      AND scores > 0
      AND last_used_at > now() - interval '30 minutes'
  ) THEN
    NEW.status := 'failed';
    NEW.reason := 'unverified_score';
    NEW.score := NULL;
  END IF;

  RETURN NEW;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.verify_practice_session_insert() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS verify_practice_session_insert ON public.practice_sessions;
CREATE TRIGGER verify_practice_session_insert
  BEFORE INSERT ON public.practice_sessions
  FOR EACH ROW EXECUTE FUNCTION public.verify_practice_session_insert();
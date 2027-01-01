-- Security phase 3: AI use is tied to a practice round the caller is entitled to,
-- purchases only reach confirmed email owners, and remaining ownership checks.

CREATE TABLE IF NOT EXISTS public.ai_rounds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subject text NOT NULL,
  user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  session_key text,
  turns integer NOT NULL DEFAULT 0,
  tts_chars integer NOT NULL DEFAULT 0,
  stt_calls integer NOT NULL DEFAULT 0,
  scores integer NOT NULL DEFAULT 0,
  charged_at timestamptz,
  acknowledged_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS ai_rounds_session ON public.ai_rounds (subject, session_key) WHERE session_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS ai_rounds_recent ON public.ai_rounds (subject, last_used_at DESC);
CREATE INDEX IF NOT EXISTS ai_rounds_user ON public.ai_rounds (user_id) WHERE user_id IS NOT NULL;
ALTER TABLE public.ai_rounds ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ai_rounds FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.ai_rounds TO service_role;

-- Returns 'ok', or why not: no_entitlement, no_round, round_limit.
CREATE OR REPLACE FUNCTION public.admit_ai_round(
  p_feature text, p_subject text, p_user_id uuid, p_session text, p_cost integer
) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $function$
DECLARE
  r public.ai_rounds%ROWTYPE;
  v_premium boolean := false;
  v_credits integer := 0;
  v_used integer;
BEGIN
  IF p_feature NOT IN ('roleplay', 'tts', 'stt', 'scoring') OR p_cost IS NULL OR p_cost < 1 THEN
    RETURN 'round_limit';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(p_subject, 0));
  IF p_user_id IS NOT NULL THEN
    SELECT coalesce(is_premium, false), credits_remaining INTO v_premium, v_credits
    FROM public.user_profiles WHERE id = p_user_id FOR UPDATE;
    v_premium := coalesce(v_premium, false); v_credits := coalesce(v_credits, 0);
  END IF;

  IF p_session IS NOT NULL THEN
    SELECT * INTO r FROM public.ai_rounds
    WHERE subject = p_subject AND session_key = p_session AND created_at > now() - interval '2 hours';
    IF NOT FOUND THEN
      -- Voice can start a round before the first AI reply; take that one over.
      SELECT * INTO r FROM public.ai_rounds
      WHERE subject = p_subject AND session_key IS NULL AND scores = 0 AND last_used_at > now() - interval '15 minutes'
      ORDER BY last_used_at DESC LIMIT 1;
      IF FOUND THEN UPDATE public.ai_rounds SET session_key = p_session WHERE id = r.id; END IF;
    END IF;
  ELSE
    SELECT * INTO r FROM public.ai_rounds
    WHERE subject = p_subject AND last_used_at > now() - interval '15 minutes'
      AND created_at > now() - interval '2 hours'
      -- A finished round only lends its last line of audio, not a new one.
      AND (scores = 0 OR p_feature = 'scoring' OR last_used_at > now() - interval '1 minute')
    ORDER BY last_used_at DESC LIMIT 1;
  END IF;

  IF r.id IS NULL THEN
    IF p_feature = 'scoring' THEN RETURN 'no_round'; END IF;
    IF p_user_id IS NULL THEN
      SELECT count(*) INTO v_used FROM public.ai_rounds WHERE subject = p_subject AND created_at > now() - interval '24 hours';
      IF v_used >= 3 THEN RETURN 'round_limit'; END IF;
    ELSIF v_premium THEN
      SELECT count(*) INTO v_used FROM public.ai_rounds WHERE subject = p_subject AND created_at > now() - interval '24 hours';
      IF v_used >= 60 THEN RETURN 'round_limit'; END IF;
    ELSE
      IF v_credits <= 0 THEN RETURN 'no_entitlement'; END IF;
      -- Rounds left before scoring are not charged, so only allow a few a day.
      SELECT count(*) INTO v_used FROM public.ai_rounds
      WHERE subject = p_subject AND charged_at IS NULL AND created_at > now() - interval '24 hours';
      IF v_used >= 5 THEN RETURN 'round_limit'; END IF;
    END IF;
    INSERT INTO public.ai_rounds (subject, user_id, session_key) VALUES (p_subject, p_user_id, p_session) RETURNING * INTO r;
  END IF;

  IF (p_feature = 'roleplay' AND r.turns + p_cost > 40)
     OR (p_feature = 'tts' AND r.tts_chars + p_cost > 6000)
     OR (p_feature = 'stt' AND r.stt_calls + p_cost > 40)
     OR (p_feature = 'scoring' AND r.scores + p_cost > 2) -- the app retries scoring once
  THEN RETURN 'round_limit'; END IF;

  IF p_feature = 'scoring' AND p_user_id IS NOT NULL AND NOT v_premium AND r.charged_at IS NULL THEN
    IF v_credits <= 0 THEN RETURN 'no_entitlement'; END IF;
    PERFORM set_config('app.trusted_billing_write', 'on', true);
    UPDATE public.user_profiles SET credits_remaining = credits_remaining - 1, updated_at = now() WHERE id = p_user_id;
    PERFORM set_config('app.trusted_billing_write', 'off', true);
    INSERT INTO public.usage_log (user_id, feature_used, credits_used) VALUES (p_user_id, 'practice_session', 1);
    UPDATE public.ai_rounds SET charged_at = now() WHERE id = r.id;
  END IF;

  UPDATE public.ai_rounds SET last_used_at = now(),
    turns = turns + CASE WHEN p_feature = 'roleplay' THEN p_cost ELSE 0 END,
    tts_chars = tts_chars + CASE WHEN p_feature = 'tts' THEN p_cost ELSE 0 END,
    stt_calls = stt_calls + CASE WHEN p_feature = 'stt' THEN p_cost ELSE 0 END,
    scores = scores + CASE WHEN p_feature = 'scoring' THEN p_cost ELSE 0 END
  WHERE id = r.id;
  IF random() < 0.01 THEN DELETE FROM public.ai_rounds WHERE created_at < now() - interval '30 days'; END IF;
  RETURN 'ok';
END;
$function$;

-- The app still calls this after each round. If the server already charged the
-- round, acknowledge it instead of charging twice.
CREATE OR REPLACE FUNCTION public.secure_deduct_credits_and_log_usage(p_user_id uuid, p_feature_used text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE
  current_credits integer;
  credits_to_deduct integer := 1;
  v_round uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'Not authenticated');
  END IF;
  IF p_user_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'unauthorized: cannot deduct credits for another user';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('user:' || p_user_id, 0));
  SELECT credits_remaining INTO current_credits FROM public.user_profiles WHERE id = p_user_id FOR UPDATE;
  IF current_credits IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'User profile not found', 'available', 0, 'required', credits_to_deduct);
  END IF;

  IF p_feature_used = 'practice_session' THEN
    UPDATE public.ai_rounds SET acknowledged_at = now() WHERE id = (
      SELECT id FROM public.ai_rounds WHERE subject = 'user:' || p_user_id
        AND charged_at > now() - interval '30 minutes' AND acknowledged_at IS NULL
      ORDER BY charged_at DESC LIMIT 1) RETURNING id INTO v_round;
    IF v_round IS NOT NULL THEN
      RETURN jsonb_build_object('success', true, 'credits_used', 1, 'remaining_credits', current_credits);
    END IF;
  END IF;

  IF current_credits < credits_to_deduct THEN
    RETURN jsonb_build_object('success', false, 'error', 'Insufficient credits', 'available', current_credits, 'required', credits_to_deduct);
  END IF;
  PERFORM set_config('app.trusted_billing_write', 'on', true);
  UPDATE public.user_profiles SET credits_remaining = credits_remaining - credits_to_deduct, updated_at = now() WHERE id = p_user_id;
  PERFORM set_config('app.trusted_billing_write', 'off', true);
  INSERT INTO public.usage_log (user_id, feature_used, credits_used) VALUES (p_user_id, left(p_feature_used, 100), credits_to_deduct);
  IF p_feature_used = 'practice_session' THEN
    UPDATE public.ai_rounds SET charged_at = now(), acknowledged_at = now() WHERE id = (
      SELECT id FROM public.ai_rounds WHERE subject = 'user:' || p_user_id AND charged_at IS NULL
      ORDER BY last_used_at DESC LIMIT 1);
  END IF;
  PERFORM public.log_security_event('credits_deducted',
    jsonb_build_object('feature', left(p_feature_used, 100), 'credits_used', credits_to_deduct,
      'remaining_credits', current_credits - credits_to_deduct), p_user_id);
  RETURN jsonb_build_object('success', true, 'credits_used', credits_to_deduct, 'remaining_credits', current_credits - credits_to_deduct);
END;
$function$;

-- Purchases made before signup reach an account only once its email is confirmed.
CREATE OR REPLACE FUNCTION public.grant_pending_purchases(p_user_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $function$
DECLARE
  v_email text;
  v_credits integer;
  v_plan public.pending_credits%ROWTYPE;
BEGIN
  SELECT email INTO v_email FROM auth.users WHERE id = p_user_id AND email_confirmed_at IS NOT NULL;
  IF v_email IS NULL OR NOT EXISTS (SELECT 1 FROM public.user_profiles WHERE id = p_user_id) THEN RETURN; END IF;
  PERFORM 1 FROM public.pending_credits WHERE lower(email) = lower(v_email) AND consumed_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RETURN; END IF;

  SELECT coalesce(sum(credits), 0) INTO v_credits FROM public.pending_credits
  WHERE lower(email) = lower(v_email) AND consumed_at IS NULL AND purchase_type = 'pack';
  SELECT * INTO v_plan FROM public.pending_credits
  WHERE lower(email) = lower(v_email) AND consumed_at IS NULL AND purchase_type = 'unlimited'
  ORDER BY created_at DESC LIMIT 1;

  PERFORM set_config('app.trusted_billing_write', 'on', true);
  UPDATE public.user_profiles SET credits_remaining = coalesce(credits_remaining, 0) + v_credits, updated_at = now()
  WHERE id = p_user_id AND v_credits > 0;
  IF v_plan.id IS NOT NULL THEN
    UPDATE public.user_profiles SET is_premium = true, subscription_plan = 'solo',
      stripe_customer_id = coalesce(v_plan.stripe_customer_id, stripe_customer_id),
      stripe_subscription_id = coalesce(v_plan.stripe_subscription_id, stripe_subscription_id), updated_at = now()
    WHERE id = p_user_id;
  END IF;
  PERFORM set_config('app.trusted_billing_write', 'off', true);
  UPDATE public.pending_credits SET consumed_at = now(), consumed_user_id = p_user_id
  WHERE lower(email) = lower(v_email) AND consumed_at IS NULL;
END;
$function$;

CREATE OR REPLACE FUNCTION public.handle_pending_credits()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $function$
BEGIN
  PERFORM public.grant_pending_purchases(NEW.id);
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.handle_email_confirmed()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $function$
BEGIN
  BEGIN
    PERFORM public.grant_pending_purchases(NEW.id);
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'pending purchase grant failed: %', SQLERRM; -- never block sign-in
  END;
  RETURN NEW;
END;
$function$;
DROP TRIGGER IF EXISTS grant_purchases_on_email_confirmed ON auth.users;
CREATE TRIGGER grant_purchases_on_email_confirmed AFTER UPDATE OF email_confirmed_at ON auth.users
  FOR EACH ROW WHEN (OLD.email_confirmed_at IS NULL AND NEW.email_confirmed_at IS NOT NULL)
  EXECUTE FUNCTION public.handle_email_confirmed();

CREATE OR REPLACE FUNCTION public.get_user_id_by_email(p_email text)
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $function$
  SELECT id FROM auth.users WHERE lower(email) = lower(p_email) AND email_confirmed_at IS NOT NULL LIMIT 1;
$function$;

-- Only ever looks at the caller's own requests; the supplied id and address are ignored.
CREATE OR REPLACE FUNCTION public.check_rate_limit(p_user_id uuid, p_ip_address inet, p_action text DEFAULT 'api_call'::text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $function$
DECLARE
  v_user uuid := auth.uid();
  v_max integer := 100;
  v_count integer;
BEGIN
  IF v_user IS NULL THEN RETURN jsonb_build_object('allowed', false, 'reason', 'not_authenticated'); END IF;
  SELECT count(*) INTO v_count FROM public.voice_rate_limits
  WHERE user_id = v_user AND window_start > now() - interval '1 hour';
  IF v_count >= v_max THEN
    RETURN jsonb_build_object('allowed', false, 'reason', 'rate_limit_exceeded', 'current_requests', v_count, 'max_requests', v_max);
  END IF;
  INSERT INTO public.voice_rate_limits (user_id, ip_address, request_count, window_start) VALUES (v_user, '0.0.0.0', 1, now());
  RETURN jsonb_build_object('allowed', true, 'current_requests', v_count + 1, 'max_requests', v_max);
END;
$function$;

-- Say explicitly that an edited record must stay with its owner.
DROP POLICY IF EXISTS "pitch_recordings_update_secure" ON public.pitch_recordings;
CREATE POLICY "pitch_recordings_update_secure" ON public.pitch_recordings FOR UPDATE TO authenticated
  USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
DROP POLICY IF EXISTS "user_performance_update_secure" ON public.user_performance;
CREATE POLICY "user_performance_update_secure" ON public.user_performance FOR UPDATE TO authenticated
  USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
DROP POLICY IF EXISTS "Users can update own upgrade prompt events" ON public.upgrade_prompt_events;
CREATE POLICY "Users can update own upgrade prompt events" ON public.upgrade_prompt_events FOR UPDATE TO authenticated
  USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

REVOKE EXECUTE ON FUNCTION public.admit_ai_round(text, text, uuid, text, integer), public.grant_pending_purchases(uuid),
  public.handle_pending_credits(), public.handle_email_confirmed(), public.get_user_id_by_email(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admit_ai_round(text, text, uuid, text, integer), public.grant_pending_purchases(uuid),
  public.get_user_id_by_email(text) TO service_role;
REVOKE EXECUTE ON FUNCTION public.check_rate_limit(uuid, inet, text), public.secure_deduct_credits_and_log_usage(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.check_rate_limit(uuid, inet, text), public.secure_deduct_credits_and_log_usage(uuid, text) TO authenticated, service_role;

-- Security phase 2. Forward-only.

-- 1) Credit deduction and log cleanup (already applied live as
--    security_lock_credit_deduction_and_log_cleanup; repeated here idempotently).
REVOKE EXECUTE ON FUNCTION public.atomic_deduct_credits(uuid, text, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.atomic_deduct_credits(uuid, text, integer) TO service_role;
REVOKE EXECUTE ON FUNCTION public.cleanup_old_log_data() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cleanup_old_log_data() TO service_role;

-- 2) Refunds and lost disputes on one-time credit packs.
ALTER TABLE public.pending_credits
  ADD COLUMN IF NOT EXISTS reversed_at timestamptz,
  ADD COLUMN IF NOT EXISTS reversal_reason text;

CREATE OR REPLACE FUNCTION public.reverse_credit_pack(p_stripe_session_id text, p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $function$
DECLARE
  pack public.pending_credits%ROWTYPE;
  v_premium boolean;
  v_balance integer;
  v_removed integer := 0;
BEGIN
  SELECT * INTO pack FROM public.pending_credits
  WHERE stripe_session_id = p_stripe_session_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('status', 'not_found'); END IF;
  IF pack.purchase_type <> 'pack' THEN RETURN jsonb_build_object('status', 'not_a_pack'); END IF;
  IF pack.reversed_at IS NOT NULL THEN RETURN jsonb_build_object('status', 'already_reversed'); END IF;

  IF pack.consumed_user_id IS NOT NULL THEN
    PERFORM set_config('app.trusted_billing_write', 'on', true);
    SELECT coalesce(is_premium, false), credits_remaining INTO v_premium, v_balance
    FROM public.user_profiles WHERE id = pack.consumed_user_id FOR UPDATE;
    -- An active plan's balance is not made of pack credits, so leave it alone.
    IF FOUND AND NOT v_premium THEN
      v_removed := least(greatest(v_balance, 0), pack.credits);
      UPDATE public.user_profiles SET credits_remaining = credits_remaining - v_removed, updated_at = now()
      WHERE id = pack.consumed_user_id;
    END IF;
    PERFORM set_config('app.trusted_billing_write', 'off', true);
  END IF;

  -- consumed_at also stops an unclaimed pack from being granted at signup.
  UPDATE public.pending_credits
  SET reversed_at = now(), reversal_reason = left(p_reason, 100), consumed_at = coalesce(consumed_at, now())
  WHERE id = pack.id;
  RETURN jsonb_build_object('status', 'reversed', 'credits_removed', v_removed);
END;
$function$;
REVOKE EXECUTE ON FUNCTION public.reverse_credit_pack(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reverse_credit_pack(text, text) TO service_role;

-- 3) Durable daily limits for AI, voice and scoring.
CREATE TABLE IF NOT EXISTS public.ai_usage_daily (
  day date NOT NULL,
  bucket text NOT NULL,
  units integer NOT NULL CHECK (units >= 0),
  PRIMARY KEY (day, bucket)
);
ALTER TABLE public.ai_usage_daily ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ai_usage_daily FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.ai_usage_daily TO service_role;

CREATE OR REPLACE FUNCTION public.consume_ai_quota(
  p_feature text, p_subject text, p_cost integer, p_limit integer, p_global_limit integer DEFAULT NULL
) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $function$
DECLARE
  v_day date := (now() AT TIME ZONE 'UTC')::date;
  v_bucket text := p_feature || ':' || p_subject;
  v_all text := p_feature || ':guest:all';
BEGIN
  IF p_cost IS NULL OR p_cost < 1 OR p_limit IS NULL OR p_cost > p_limit
     OR (p_global_limit IS NOT NULL AND p_cost > p_global_limit) THEN
    RETURN false;
  END IF;
  INSERT INTO public.ai_usage_daily AS u (day, bucket, units) VALUES (v_day, v_bucket, p_cost)
  ON CONFLICT (day, bucket) DO UPDATE SET units = u.units + excluded.units
    WHERE u.units + excluded.units <= p_limit;
  IF NOT FOUND THEN RETURN false; END IF;

  IF p_global_limit IS NOT NULL THEN
    INSERT INTO public.ai_usage_daily AS u (day, bucket, units) VALUES (v_day, v_all, p_cost)
    ON CONFLICT (day, bucket) DO UPDATE SET units = u.units + excluded.units
      WHERE u.units + excluded.units <= p_global_limit;
    IF NOT FOUND THEN
      UPDATE public.ai_usage_daily SET units = units - p_cost WHERE day = v_day AND bucket = v_bucket;
      RETURN false;
    END IF;
  END IF;

  IF random() < 0.01 THEN DELETE FROM public.ai_usage_daily WHERE day < v_day - 30; END IF;
  RETURN true;
END;
$function$;
REVOKE EXECUTE ON FUNCTION public.consume_ai_quota(text, text, integer, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_ai_quota(text, text, integer, integer, integer) TO service_role;

-- 4) A browser may create its own missing profile, but never with credits or a plan.
CREATE OR REPLACE FUNCTION public.protect_billing_fields_on_insert()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $function$
BEGIN
  IF coalesce(auth.role(), '') IN ('anon', 'authenticated') THEN
    NEW.credits_remaining := 0;
    NEW.trial_used := false;
    NEW.is_premium := false;
    NEW.subscription_plan := 'free';
    NEW.stripe_customer_id := NULL;
    NEW.stripe_subscription_id := NULL;
    NEW.streak_freezes_available := 0;
  END IF;
  RETURN NEW;
END;
$function$;
DROP TRIGGER IF EXISTS protect_billing_fields_on_insert ON public.user_profiles;
CREATE TRIGGER protect_billing_fields_on_insert BEFORE INSERT ON public.user_profiles
  FOR EACH ROW EXECUTE FUNCTION public.protect_billing_fields_on_insert();

CREATE OR REPLACE FUNCTION public.protect_billing_fields()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
BEGIN
  IF auth.role() = 'service_role'
     OR current_setting('app.trusted_billing_write', true) = 'on'
     OR public.is_verified_admin()
  THEN
    RETURN NEW;
  END IF;
  NEW.credits_remaining := OLD.credits_remaining;
  NEW.is_premium := OLD.is_premium;
  NEW.subscription_plan := OLD.subscription_plan;
  NEW.stripe_customer_id := OLD.stripe_customer_id;
  NEW.stripe_subscription_id := OLD.stripe_subscription_id;
  NEW.streak_freezes_available := OLD.streak_freezes_available;
  RETURN NEW;
END;
$function$;

-- Guest (anonymous) sign-ins must not mint free credits.
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
BEGIN
  INSERT INTO public.user_profiles (id, credits_remaining, trial_used)
  VALUES (NEW.id, CASE WHEN coalesce(NEW.is_anonymous, false) THEN 0 ELSE 5 END, FALSE)
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$function$;

-- 5) These helpers trusted a caller-supplied user id. Use the real caller.
DO $do$
DECLARE f regprocedure; d text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'public.check_rate_limit(uuid,inet,text)', 'public.validate_content_safety(text,uuid)',
    'public.validate_voice_input(text,uuid)', 'public.validate_file_upload(text,bigint,text,uuid)',
    'public.secure_validate_file_upload(text,bigint,text,uuid)']::regprocedure[]
  LOOP
    d := pg_get_functiondef(f);
    IF d NOT LIKE '%p_user_id := auth.uid();%' THEN
      d := regexp_replace(d, E'\nBEGIN\r?\n', E'\nBEGIN\n  p_user_id := auth.uid(); -- never trust the supplied id\n');
      IF d NOT LIKE '%p_user_id := auth.uid();%' THEN RAISE EXCEPTION 'could not patch %', f; END IF;
      EXECUTE d;
    END IF;
  END LOOP;
END $do$;

CREATE OR REPLACE FUNCTION public.check_user_permission(p_user_id uuid, p_required_role text DEFAULT 'user'::text)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
BEGIN
  IF public.is_verified_admin() THEN RETURN true; END IF;
  IF auth.uid() IS NULL OR p_user_id IS DISTINCT FROM auth.uid() THEN RETURN false; END IF;
  RETURN EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = p_user_id AND role = p_required_role);
END;
$function$;

CREATE OR REPLACE FUNCTION public.cleanup_expired_rate_limits()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE deleted_count integer;
BEGIN
  IF coalesce(auth.role(), '') IN ('anon', 'authenticated') AND NOT public.is_verified_admin() THEN
    RAISE EXCEPTION 'permission denied' USING ERRCODE = '42501';
  END IF;
  DELETE FROM public.voice_rate_limits
  WHERE created_at < (now() - INTERVAL '24 hours') AND (blocked_until IS NULL OR blocked_until < now());
  GET DIAGNOSTICS deleted_count = ROW_COUNT;
  PERFORM public.log_security_event('rate_limit_cleanup', jsonb_build_object('records_cleaned', deleted_count));
  RETURN deleted_count;
END;
$function$;

-- 6) Close privileged functions to visitors and, where the app never calls them, to users.
DO $do$
DECLARE r record;
  app_functions text[] := ARRAY['check_rate_limit','check_user_permission','cleanup_expired_rate_limits',
    'get_user_streak','get_user_weakest_area','is_admin','is_verified_admin','report_client_security_event',
    'secure_deduct_credits_and_log_usage','secure_validate_file_upload','security_health_check',
    'validate_content_safety','validate_file_upload','validate_voice_input'];
BEGIN
  FOR r IN SELECT p.oid::regprocedure AS f, p.proname FROM pg_proc p
           WHERE p.pronamespace = 'public'::regnamespace AND p.prosecdef
  LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon, authenticated', r.f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', r.f);
    IF r.proname = ANY (app_functions) THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', r.f);
    END IF;
  END LOOP;
END $do$;

-- 7) Records only the server should write; the app has no direct writer for these.
DROP POLICY IF EXISTS "System can insert admin activity" ON public.admin_activity_log;
DROP POLICY IF EXISTS "System can insert usage logs" ON public.usage_log;
DROP POLICY IF EXISTS "Allow insert by authenticated users" ON public.login_events;
DROP POLICY IF EXISTS "Users can update their own practice sessions" ON public.practice_sessions;
-- Exposed other people's signed-out security events; users_read_own_security_logs remains.
DROP POLICY IF EXISTS "Users can view their own security logs" ON public.security_logs;

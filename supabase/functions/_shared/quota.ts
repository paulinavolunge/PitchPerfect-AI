// Access control for paid AI providers, stored in Postgres: every request must
// belong to a practice round the caller is entitled to (admit_ai_round), and
// stay inside durable daily limits (consume_ai_quota).
// The in-memory limiter in rateLimit.ts only smooths bursts on one instance;
// this is the real spending limit. Call it BEFORE any OpenAI/ElevenLabs request.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getClientIp } from "./rateLimit.ts";

export type Feature = "roleplay" | "tts" | "stt" | "scoring";
export type Tier = "guest" | "credits" | "premium";

// Units: tts counts characters, everything else counts requests.
// guest = signed out: 3 free demo rounds a day. Signed-in accounts need credits
// or a plan to start a round.
export const DAILY_LIMITS: Record<Tier, Record<Feature, number>> = {
  guest: { roleplay: 45, tts: 8_000, stt: 45, scoring: 6 },
  credits: { roleplay: 300, tts: 30_000, stt: 300, scoring: 40 },
  premium: { roleplay: 800, tts: 80_000, stt: 800, scoring: 130 },
};
// Ceiling across ALL guests together, so many addresses cannot drain the budget.
export const GUEST_DAILY_TOTAL: Record<Feature, number> = {
  roleplay: 1_500, tts: 25_000, stt: 400, scoring: 300,
};

type Caller = { id: string; is_anonymous?: boolean } | null;

export function pickTier(
  user: Caller,
  profile: { is_premium?: boolean | null; credits_remaining?: number | null } | null,
): Tier {
  if (!user || user.is_anonymous) return "guest";
  return profile?.is_premium ? "premium" : "credits";
}

async function hashIp(ip: string, key: string): Promise<string> {
  const enc = new TextEncoder();
  const k = await crypto.subtle.importKey("raw", enc.encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", k, enc.encode(ip));
  return Array.from(new Uint8Array(sig).slice(0, 16), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Returns null when the request may proceed, otherwise the response to send. */
export async function enforceQuota(
  req: Request,
  user: Caller,
  feature: Feature,
  cost: number,
  corsHeaders: Record<string, string>,
  sessionId?: unknown,
): Promise<Response | null> {
  const deny = (status: number, code: string, error: string) =>
    new Response(JSON.stringify({ error, code }), {
      status, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  let tier: Tier = "guest";
  try {
    const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const db = createClient(Deno.env.get("SUPABASE_URL")!, key, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    if (user && !user.is_anonymous) {
      const { data, error } = await db.from("user_profiles")
        .select("is_premium").eq("id", user.id).maybeSingle();
      if (error) throw error;
      tier = pickTier(user, data);
    }
    const subject = user && !user.is_anonymous
      ? `user:${user.id}`
      : `ip:${await hashIp(getClientIp(req), key)}`;
    const units = Math.max(1, Math.ceil(cost));
    const session = typeof sessionId === "string" && /^[A-Za-z0-9_-]{1,100}$/.test(sessionId) ? sessionId : null;
    const round = await db.rpc("admit_ai_round", {
      p_feature: feature, p_subject: subject, p_session: session, p_cost: units,
      p_user_id: user && !user.is_anonymous ? user.id : null,
    });
    if (round.error) throw round.error;
    if (round.data === "no_entitlement") return deny(402, "PAYMENT_REQUIRED", "You need credits or a plan to practice.");
    if (round.data === "no_round") return deny(403, "NO_ACTIVE_ROUND", "Start a practice round first.");
    if (round.data !== "ok") return deny(429, "QUOTA_EXCEEDED", "Practice limit reached. Please try again later.");

    const { data, error } = await db.rpc("consume_ai_quota", {
      p_feature: feature,
      p_subject: `${tier}:${subject}`,
      p_cost: units,
      p_limit: DAILY_LIMITS[tier][feature],
      p_global_limit: tier === "guest" ? GUEST_DAILY_TOTAL[feature] : null,
    });
    if (error) throw error;
    if (data === true) return null;
    return deny(429, "QUOTA_EXCEEDED", "Daily practice limit reached. Please try again tomorrow.");
  } catch (error) {
    console.error("[quota] check failed", feature, tier, (error as Error)?.message ?? error);
    // Subscribers keep working through an outage of this check; everyone else waits.
    if (tier === "premium") return null;
    return deny(503, "QUOTA_UNAVAILABLE", "Service temporarily unavailable");
  }
}

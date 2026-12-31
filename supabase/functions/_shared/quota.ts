// Durable daily usage limits for paid AI providers, stored in Postgres.
// The in-memory limiter in rateLimit.ts only smooths bursts on one instance;
// this is the real spending limit. Call it BEFORE any OpenAI/ElevenLabs request.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getClientIp } from "./rateLimit.ts";

export type Feature = "roleplay" | "tts" | "stt" | "scoring" | "demo";
export type Tier = "guest" | "credits" | "premium";

// Units: tts counts characters, everything else counts requests.
// guest = signed out, anonymous, or signed in without credits or a plan:
// enough for about 3 full rounds a day.
export const DAILY_LIMITS: Record<Tier, Record<Feature, number>> = {
  guest: { roleplay: 45, tts: 8_000, stt: 45, scoring: 6, demo: 5 },
  credits: { roleplay: 300, tts: 30_000, stt: 300, scoring: 40, demo: 20 },
  premium: { roleplay: 800, tts: 80_000, stt: 800, scoring: 100, demo: 20 },
};
// Ceiling across ALL guests together, so many addresses cannot drain the budget.
export const GUEST_DAILY_TOTAL: Record<Feature, number> = {
  roleplay: 1_500, tts: 25_000, stt: 400, scoring: 300, demo: 50,
};

type Caller = { id: string; is_anonymous?: boolean } | null;

export function pickTier(
  user: Caller,
  profile: { is_premium?: boolean | null; credits_remaining?: number | null } | null,
): Tier {
  if (!user || user.is_anonymous) return "guest";
  if (profile?.is_premium) return "premium";
  return (profile?.credits_remaining ?? 0) > 0 ? "credits" : "guest";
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
        .select("is_premium, credits_remaining").eq("id", user.id).maybeSingle();
      if (error) throw error;
      tier = pickTier(user, data);
    }
    const subject = user && !user.is_anonymous
      ? `user:${user.id}`
      : `ip:${await hashIp(getClientIp(req), key)}`;
    const { data, error } = await db.rpc("consume_ai_quota", {
      p_feature: feature,
      p_subject: `${tier}:${subject}`,
      p_cost: Math.max(1, Math.ceil(cost)),
      p_limit: DAILY_LIMITS[tier][feature],
      p_global_limit: tier === "guest" ? GUEST_DAILY_TOTAL[feature] : null,
    });
    if (error) throw error;
    if (data === true) return null;
    return deny(429, "QUOTA_EXCEEDED", "Daily practice limit reached. Please try again tomorrow.");
  } catch (error) {
    console.error("[quota] check failed", feature, tier, (error as Error)?.message ?? error);
    // Paying users keep working through a quota outage; everyone else waits.
    if (tier !== "guest") return null;
    return deny(503, "QUOTA_UNAVAILABLE", "Service temporarily unavailable");
  }
}

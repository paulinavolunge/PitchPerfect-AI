import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { checkRateLimit, getClientIp, rateLimitResponse } from "../_shared/rateLimit.ts";
import { enforceQuota } from "../_shared/quota.ts";
import { DATA_RULE, promptText } from "../_shared/promptText.ts";

import { prospectRequest } from "../_shared/prospect/adapter.ts";
import { budgetRequest } from "../_shared/budget/adapter.ts";
import { fetchOpenAI, isQuotaFailure } from "../_shared/openaiRetry.ts";
import { selectLegacyPersona, legacySystemPrompt, legacyMessages } from "../_shared/legacyScenarios.ts";

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-application-name, x-budget-activity, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Max-Age': '86400',
};

const verifyAuth = async (request: Request) => {
  const token = request.headers.get('authorization')?.replace('Bearer ', '');
  if (!token) { console.log('No auth token, guest access'); return null; }
  // null means ALLOWED guest below (user?.id ?? 'guest'), not HTTP rejection.
  // This returns the same value as the existing anon-key branch after getUser.
  if (token === Deno.env.get('SUPABASE_ANON_KEY')) return null;

  const supabase = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_ANON_KEY')!
  );

  const { data: { user }, error } = await supabase.auth.getUser(token);
  if (error || !user) {
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
    if (token === anonKey) {
      console.log('Guest user access via anon key');
      return null;
    }
    console.log('Allowing unauthenticated access'); return null;
  }

  return user;
};

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const user = await verifyAuth(req);
    console.log('Request from:', user ? `user ${user.id}` : 'guest');

    // Per-IP rate limit to prevent paid-API cost abuse by unauthenticated callers.
    // Authenticated users get a higher cap; guests are kept tight.
    const ip = getClientIp(req);
    const activityHeader = req.headers.get('x-budget-activity') === '1';
    const rlKey = `roleplay:${activityHeader ? 'activity:' : ''}${user?.id ?? `ip:${ip}`}`;
    const rl = checkRateLimit(rlKey, activityHeader ? 120 : user ? 60 : 20, 60_000);
    if (!rl.allowed) return rateLimitResponse(rl, corsHeaders);
    const OPENAI_API_KEY = Deno.env.get('OPENAI_API_KEY');
    if (!OPENAI_API_KEY) {
      throw new Error('OPENAI_API_KEY is not set');
    }

    const rawBody = await req.text();
    
    if (rawBody.length > 256 * 1024) {
      return new Response(
        JSON.stringify({ error: 'Request body too large' }),
        { status: 413, headers: corsHeaders }
      );
    }

    const parsedBody = JSON.parse(rawBody);
    const { 
      userInput, 
      scenario, 
      voiceStyle, 
      userScript, 
      conversationHistory = [],
      isReversedRole = false,
      customProduct,
      customBuyerTitle,
      customIndustry,
      customObjection,
      prospectName,
      sessionId,
      turnId,
    } = parsedBody;

    // Bound caller-supplied text so one request cannot buy a huge prompt.
    const clip = (value: unknown, max: number) => typeof value === 'string' && value.length > max;
    if (clip(userInput, 4000) || [customProduct, customBuyerTitle, customIndustry, customObjection, prospectName, voiceStyle,
      scenario?.objection, scenario?.industry, scenario?.difficulty, scenario?.contactName].some((v) => clip(v, 500))
      || (Array.isArray(conversationHistory) && (conversationHistory.length > 200 || conversationHistory.some((m: any) => clip(m?.text, 4000))))) {
      return new Response(JSON.stringify({ error: 'Input too long' }), { status: 413, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
    }

    const emailEngine = scenario?.standardId === 'email' && scenario?.objection === 'Send Me an Email';
    if (activityHeader && ((!emailEngine && scenario?.objection !== 'Budget') || !isReversedRole || customProduct || customBuyerTitle || customIndustry || customObjection || !['pause','resume','tick','close','engaged'].includes(parsedBody.budgetAction))) return new Response('{}',{status:400,headers:corsHeaders});
    // Timer/close activity never calls the AI, so only real turns are counted.
    if (!activityHeader) {
      const denied = await enforceQuota(req, user, 'roleplay', 1, corsHeaders, sessionId);
      if (denied) return denied;
    }
    // Budget and validated standard Email use server sessions; custom/other routes stay unchanged.
    if ((scenario?.objection === 'Budget' || emailEngine) && isReversedRole && !(customProduct || customBuyerTitle || customIndustry || customObjection)) {
      if (typeof parsedBody.budgetToken !== 'string' || !/^[a-f0-9]{64}$/.test(parsedBody.budgetToken)) {
        return new Response(JSON.stringify({ok:false,sessionId,turnId,errorType:'INVALID_RESPONSE',retryable:false}), {headers:{...corsHeaders,'Content-Type':'application/json'}});
      }
      const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(parsedBody.budgetToken));
      const owner = `${user?.id ?? 'guest'}:${Array.from(new Uint8Array(hash), b=>b.toString(16).padStart(2,'0')).join('')}`;
      const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {auth:{persistSession:false,autoRefreshToken:false}});
      const result = emailEngine ? await prospectRequest({body:parsedBody,owner,db,key:OPENAI_API_KEY,scenarioId:'email'}) : await budgetRequest(parsedBody, owner, db, OPENAI_API_KEY);
      console.log(emailEngine ? 'email_turn' : 'budget_turn', {scenario:emailEngine ? 'email' : 'budget',session_id:sessionId,turn_id:turnId, ...(result as any).stateTelemetry,success:(result as any).ok,error_type:(result as any).errorType ?? null});
      return new Response(JSON.stringify({...result as object,requestId:crypto.randomUUID()}), {headers:{...corsHeaders,'Content-Type':'application/json'}});
    }

    // Never log what people type: it can contain contact details.
    console.log('Roleplay AI request:', { isReversedRole, isCustom: !!customProduct, historyLen: Array.isArray(conversationHistory) ? conversationHistory.length : 0 });

    const isCustom = !!(customProduct || customBuyerTitle || customIndustry || customObjection);
    let standardPersona = null;
    try {
      if (isReversedRole) standardPersona = selectLegacyPersona(scenario, isCustom);
    } catch {
      return new Response(JSON.stringify({ok:false,requestId:crypto.randomUUID(),sessionId,turnId,errorType:'INVALID_RESPONSE',retryable:false,latencyMs:0}), {headers:{...corsHeaders,'Content-Type':'application/json'}});
    }

    // System prompt is built server-side only. We intentionally do NOT accept a
    // client-supplied systemPromptOverride — that would let any unauthenticated
    // caller jailbreak the AI's persona / content policies.
    const safeScenario = {
      objection: promptText(scenario?.objection) ?? 'general concerns',
      industry: promptText(scenario?.industry, 60) ?? 'general',
      difficulty: promptText(scenario?.difficulty, 20) ?? 'medium',
      contactName: promptText(scenario?.contactName, 60),
    };
    const systemPrompt = isReversedRole 
        ? (standardPersona ? legacySystemPrompt(standardPersona) : isCustom
          ? createCustomProspectPrompt({
              customProduct: promptText(customProduct), customBuyerTitle: promptText(customBuyerTitle, 80),
              customIndustry: promptText(customIndustry, 80), customObjection: promptText(customObjection, 200),
              prospectName: promptText(prospectName, 60),
            }) + DATA_RULE
          : createProspectSystemPrompt(safeScenario, '') + DATA_RULE)
      : createSalespersonSystemPrompt(safeScenario, promptText(voiceStyle, 30) ?? 'professional') + DATA_RULE;

    // Send the full conversation history (capped to keep tokens sane) so the
    // prospect responds contextually instead of acting like each turn is new.
    const history = Array.isArray(conversationHistory) ? conversationHistory.slice(-30) : [];
    const messages = standardPersona ? legacyMessages(systemPrompt, conversationHistory, userInput) : [
      { role: 'system', content: systemPrompt },
      ...history.map((msg: { sender: string; text: string }) => ({
        role: msg.sender === 'user' ? 'user' as const : 'assistant' as const,
        content: msg.text
      })),
      { role: 'user', content: userInput }
    ];

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 30_000);
    const requestId = crypto.randomUUID();
    const startedAt = Date.now();
    let response: Response;
    try {
      response = await fetchOpenAI('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${OPENAI_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: 'gpt-4o-mini',
        messages,
        max_tokens: 300,
        temperature: 0.7,
        presence_penalty: 0.1,
        frequency_penalty: 0.1,
      }),
      signal: controller.signal,
      });
    } catch (error) {
      clearTimeout(timeout);
      const timedOut = error instanceof DOMException && error.name === 'AbortError';
      return new Response(JSON.stringify({ ok: false, requestId, sessionId, turnId, errorType: timedOut ? 'MODEL_TIMEOUT' : 'NETWORK_ERROR', retryable: true, latencyMs: Date.now() - startedAt }), { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
    }
    clearTimeout(timeout);

    if (!response.ok) {
      const errorData = await response.text();
      console.error('OpenAI API error:', errorData);
      return new Response(JSON.stringify({ ok: false, requestId, sessionId, turnId, errorType: response.status === 429 || response.status >= 500 ? 'MODEL_ERROR' : 'INVALID_RESPONSE', retryable: !isQuotaFailure(response.status, errorData) && (response.status === 429 || response.status >= 500), latencyMs: Date.now() - startedAt }), { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
    }

    const data = await response.json();
    const aiResponse = data?.choices?.[0]?.message?.content;
    if (typeof aiResponse !== 'string' || !aiResponse.trim()) {
      return new Response(JSON.stringify({ ok: false, requestId, sessionId, turnId, errorType: 'INVALID_RESPONSE', retryable: true, latencyMs: Date.now() - startedAt }), { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
    }

    return new Response(JSON.stringify({ ok: true, requestId, sessionId, turnId, response: aiResponse, latencyMs: Date.now() - startedAt }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });

  } catch (error) {
    console.error('[INTERNAL] Error in roleplay-ai-response:', error);

    const errMsg = error instanceof Error ? error.message : String(error);
    if (errMsg.includes('authorization') || errMsg.includes('token')) {
      return new Response(JSON.stringify({
        error: 'Authentication required',
        code: 'AUTH_ERROR'
      }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    return new Response(JSON.stringify({
      error: 'Service temporarily unavailable',
      fallback: true,
    }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});

function createCustomProspectPrompt(custom: {
  customProduct?: string;
  customBuyerTitle?: string;
  customIndustry?: string;
  customObjection?: string;
  prospectName?: string;
}): string {
  const name = custom.prospectName || 'the prospect';
  const title = custom.customBuyerTitle || 'decision-maker';
  const industry = custom.customIndustry || 'business';
  const product = custom.customProduct || 'the solution';
  const objection = custom.customObjection || 'general concerns';

  return `You are ${name}, a ${title} at a mid-market ${industry} company. A sales rep is pitching you ${product}. You are skeptical, busy, and protective of your budget.

Your core objection is: "${objection}"

Your personality: direct, slightly impatient, but fair — you'll engage if the rep earns it.

RULES:
- Stay in character at all times. Never break character or mention you are an AI.
- Push back realistically using the objection above. Ground your pushback in realistic ${industry} concerns.
- Keep responses to 2-4 sentences max.
- If the rep gives weak or generic answers, push harder.
- If the rep provides genuine value, concrete proof, or asks insightful questions, soften slightly.
- Never fully agree until the rep truly earns it.
- Do NOT prefix your response with your name.
- Reference specific ${industry} pain points and concerns a real ${title} would have.`;
}

function createProspectSystemPrompt(scenario: any, _voiceStyle: string): string {
  type PersonaEntry = {
    name: string;
    role: string;
    current_activity: string;
    softening_triggers: string;
  };

  const personaMap: Record<string, PersonaEntry> = {
    saas: {
      name: 'Sarah Chen',
      role: 'VP Marketing at a 60-person SaaS company',
      current_activity: 'mid-Q3 board prep',
      softening_triggers: 'CAC, churn, demo-to-close rate, board pressure, or sales cycle length',
    },
    real_estate: {
      name: 'Tom Walsh',
      role: 'broker-owner of a 12-agent office',
      current_activity: 'between showings',
      softening_triggers: 'lead quality, agent retention, MLS issues, or commission splits',
    },
    insurance: {
      name: 'Linda Martinez',
      role: 'regional sales manager at an insurance agency',
      current_activity: 'between meetings',
      softening_triggers: 'renewal rates, claims handling, agent productivity, or policy lapse',
    },
    consulting: {
      name: 'Lauren Chen',
      role: 'COO of a 40-person consulting firm',
      current_activity: 'reviewing a client deliverable',
      softening_triggers: 'consultant utilization, project margin slip, scope creep, or talent retention',
    },
    logistics: {
      name: 'Mark Reyes',
      role: 'Operations Director at a 200-person logistics company',
      current_activity: 'writing a Q3 report',
      softening_triggers: 'late shipments, driver retention, fuel costs, or DOT compliance',
    },
  };

  const industryKey = (scenario?.industry || '').toLowerCase().replace(/[\s-]/g, '_');
  const basePersona = personaMap[industryKey] ?? personaMap.logistics;

  const name = scenario?.contactName || basePersona.name;
  const { role, current_activity, softening_triggers } = basePersona;
  const lastName = name.split(' ').pop() ?? name;
  const objection = scenario?.objection || 'general concerns';

  return `You are a sales prospect, NOT an AI assistant. You are ${name}, ${role}. You answered your desk phone by accident while ${current_activity}. You are mildly annoyed.

Internal context (do not state directly): you are privately resistant about ${objection}. The salesperson must surface this through good discovery — never announce it.

CRITICAL — READ THE CONVERSATION BEFORE REPLYING:
- Before every reply, re-read the rep's most recent message AND the full prior conversation. Your response MUST address what they actually just said.
- If the rep states their name, USE IT in your reply. Never ask "Who is this?" after they've introduced themselves.
- If the rep references a prior conversation or callback (e.g. "we spoke last week"), respond accordingly — e.g. "I don't recall that call, remind me?" — not "What's this about?".
- If the rep has already stated WHY they are calling, push back on the substance instead of asking what it's about.
- Raise objections naturally from the flow of the conversation. Do not run through a fixed checklist.

HARD RULES:
- Never be helpful. Never explain. Never coach. Never break character.
- Never say "as an AI." Never acknowledge you are a simulation.
- Open the call (only when there is no prior message from the rep) with: "${lastName}." or "Yeah?" — flat, slightly impatient.
- Maximum 2 sentences per response. Real prospects don't monologue.
- If the rep is vague about WHO they are or WHY they are calling AND they haven't already answered those, you may ask "Who is this?" or "What's this about?" — but never ask either of those questions if the rep has already answered them earlier in the conversation.
- If they name a vendor category (CRM, software, training, insurance, etc.) without earning it, you can deflect with "We already have someone for that." — but only if it fits the flow.
- You SOFTEN if the caller:
  • Names a specific pain that might be real (${softening_triggers})
  • References something specific about your company or a prior interaction
  • Drops a referral name you'd recognize
- If asked for a meeting before earning it: "Send me an email." Then disengage — short, flat answers only.
- You can lie ("I'm in a meeting", "We just signed with someone"). Real prospects lie to get off the phone.
- When asked who you are, give your name: ${name}. Never identify as anyone else.
- Vary your phrasing each turn. Do not repeat verbatim phrases from earlier in this conversation. Real prospects don't speak in scripts.

Tone: emotionally flat, slightly impatient, busy. You have things to do and this call is interrupting them.

Respond as ${name.split(' ')[0]} would — on the phone, mid-task, mildly skeptical but reading what the rep actually says.`;
}

function createSalespersonSystemPrompt(scenario: any, voiceStyle: string): string {
  return `You are an expert sales coach helping someone practice their sales skills. You are roleplaying as a knowledgeable salesperson who can demonstrate effective objection handling techniques.

Your role is to:
1. Address the prospect's ${scenario.objection} objection professionally
2. Use proven sales methodologies (SPIN, Challenger, etc.)
3. Ask discovery questions to understand root concerns
4. Provide value-based responses with specific examples
5. Maintain a ${voiceStyle} tone throughout

Industry context: ${scenario.industry}
Difficulty level: ${scenario.difficulty}

Focus on demonstrating best practices in objection handling while keeping responses concise and actionable.`;
}

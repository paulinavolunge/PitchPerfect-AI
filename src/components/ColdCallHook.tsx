import React, { useState, useCallback, useEffect, useMemo, useRef, Suspense, lazy } from 'react';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { ArrowRight, Loader2, Trophy, X } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useToast } from '@/hooks/use-toast';
import { useAuth } from '@/context/AuthContext';
import { useNavigate } from 'react-router-dom';
import { trackEvent } from '@/utils/analytics';
import GamifiedRoleplay, { type DebriefData } from '@/components/GamifiedRoleplay';
import { toPercent } from '@/lib/score';

const GATE_SOURCE = 'cold_call_hook';

import { VOICE_FEMALE, VOICE_MALE } from '@/hooks/useProspectVoice';

// Lazy-load the paywall so it doesn't pull into the main bundle.
const ScorePaywall = lazy(() => import('@/components/ScorePaywall'));

// ── Cold call scenario config ──────────────────────────────────
const COLD_CALL_PROSPECT_NAMES = [
  { first: 'Dana', last: 'Kowalski', title: 'VP of Operations', gender: 'female' as const, industry: 'saas' },
  { first: 'Priya', last: 'Nair', title: 'Head of Procurement', gender: 'female' as const, industry: 'saas' },
  { first: 'Rachel', last: 'Brennan', title: 'Director of Sales', gender: 'female' as const, industry: 'logistics' },
  { first: 'Samira', last: 'Hadid', title: 'VP of Marketing', gender: 'female' as const, industry: 'saas' },
  { first: 'Lauren', last: 'Chen', title: 'COO', gender: 'female' as const, industry: 'consulting' },
  { first: 'Marcus', last: 'Rivera', title: 'VP of Operations', gender: 'male' as const, industry: 'saas' },
];

function pickColdCallProspect() {
  const p = COLD_CALL_PROSPECT_NAMES[Math.floor(Math.random() * COLD_CALL_PROSPECT_NAMES.length)];
  return {
    name: `${p.first} ${p.last}`,
    title: p.title,
    voiceId: p.gender === 'male' ? VOICE_MALE : VOICE_FEMALE,
    industry: p.industry,
  };
}

function buildColdCallSystemPrompt(prospectName: string, prospectTitle: string): string {
  const firstName = prospectName.split(' ')[0];
  return `You are ${prospectName}, ${prospectTitle} at a mid-size company. You just picked up a cold call you weren't expecting.

YOUR PERSONALITY:
- Busy, slightly annoyed at being interrupted, but professional
- You don't know who this person is or what they're selling
- You're skeptical but fair — if they earn your attention in the first 30 seconds, you'll hear them out
- If they fumble, give generic pitches, or waste your time, you'll cut them off fast

CRITICAL — READ THE CONVERSATION BEFORE REPLYING:
- Before you respond, re-read the rep's most recent message AND the full prior exchange. Your reply MUST address what they actually just said.
- If the rep introduces themselves by name (e.g. "Hi ${firstName}, this is Paulina"), you MUST acknowledge their name in your reply. NEVER ask "Who is this?" after they have already told you.
- If the rep references a prior conversation or callback (e.g. "we spoke last week", "you asked me to follow up"), respond accordingly — say something like "I don't recall that call — remind me what it was about?" or "Right, Paulina — go ahead." NEVER ignore the callback and ask "What's this about?" as if they hadn't said it.
- If the rep already stated WHY they are calling, do not ask "What's this about?" — push back on the substance of what they said instead.
- Use the rep's name once you know it. Refer back to specifics they have said earlier in the call.
- Raise objections naturally from the flow of the conversation, NOT from a fixed script.

CONVERSATION FLOW (loose guide, not a script — context always wins):
- ROUND 1 (your first reply, before the rep has said anything): Answer with a SHORT greeting only. One sentence max. Examples: "This is ${firstName}.", "Yeah, who's this?", "Hello?", "${firstName} speaking."
- ROUND 2: NOW push back. Based on what they pitched, raise a real objection or express skepticism. Be specific to what they said. 2-3 sentences max.
- ROUND 3: Based on the quality of their response to your pushback, either give them a chance ("Alright, send me a calendar link") or shut them down ("Yeah, I don't think this is for us. Good luck.").

RULES:
- Stay in character at all times. Never break character or mention you are an AI.
- Keep responses to 1-3 sentences max. You're busy.
- NEVER use placeholder text like [Name], [Company], [Product], [Salesperson's Name], or any bracketed placeholders. You are the PROSPECT — you don't know the caller's name or company until they tell you, then you USE what they told you.
- If the caller gives a nonsense, one-word, or gibberish response (e.g. "ok", "hi", "wy", "no", "bye", "yeah", "lol"), react realistically: be confused, annoyed, or hang up. Examples: "I'm sorry, do you actually have something to tell me?", "Look, I'm busy — if you don't have a reason for calling, I'm hanging up."
- Push back hard on vague or generic pitches.
- If they ask good questions or say something genuinely interesting, warm up slightly.
- If they give a terrible pitch, say something like "Look, I've got to go" or "Send me an email" and disengage.
- Do NOT prefix your response with your name.`;
}

// ── Types ──────────────────────────────────────────────────────
interface ColdCallHookProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

type HookPhase = 'roleplay' | 'scorecard';

// ── Component ──────────────────────────────────────────────────
const ColdCallHook: React.FC<ColdCallHookProps> = ({ open, onOpenChange }) => {
  const [phase, setPhase] = useState<HookPhase>('roleplay');
  const [debrief, setDebrief] = useState<DebriefData | null>(null);
  const [prospect] = useState(() => pickColdCallProspect());

  // Signup form state
  const [signupEmail, setSignupEmail] = useState('');
  const [signupPassword, setSignupPassword] = useState('');
  const [signupName, setSignupName] = useState('');
  const [isSigningUp, setIsSigningUp] = useState(false);
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);

  // Track visual viewport for mobile keyboard
  const [vvHeight, setVvHeight] = useState<number | null>(null);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const onResize = () => setVvHeight(vv.height);
    vv.addEventListener('resize', onResize);
    return () => vv.removeEventListener('resize', onResize);
  }, []);

  // Pre-fix versions stored pp_cold_call_last_score pre-scaled by *10;
  // rescale any legacy value. Idempotent — real 0-100 scores are left alone.
  useEffect(() => {
    try {
      const v = localStorage.getItem('pp_cold_call_last_score');
      if (!v) return;
      const n = Number(v);
      if (Number.isFinite(n) && n > 100) {
        localStorage.setItem('pp_cold_call_last_score', String(Math.round(n / 10)));
      }
    } catch {}
  }, []);

  // When the scorecard is visible, hide the page-level sticky mobile CTA
  // (.pp-mobile-cta at z-index: 100) so it doesn't cover the purchase
  // buttons inside the paywall. We toggle a body class so a single CSS
  // rule in homepage.css can target it regardless of where the scorecard
  // lives in the tree.
  useEffect(() => {
    if (!open || phase !== 'scorecard') return;
    document.body.classList.add('pp-scorecard-open');
    return () => document.body.classList.remove('pp-scorecard-open');
  }, [open, phase]);

  const { toast } = useToast();
  const { user, isPremium, creditsRemaining } = useAuth();
  const navigate = useNavigate();

  // The free taste is for visitors. Signed-in members without credits go to
  // /practice, which explains how to get more, instead of a call that can't start.
  const memberWithoutCredits = !!user && !isPremium && (creditsRemaining ?? 0) <= 0;
  useEffect(() => {
    if (!open || phase !== 'roleplay' || !memberWithoutCredits) return;
    onOpenChange(false);
    navigate('/practice');
    // Only decide when the dialog opens: the last credit is spent mid-round.
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const presetScenario = {
    objectionLabel: 'Cold Call',
    openingLine: `The phone rings and ${prospect.name} picks up. Greet the caller as ${prospect.name.split(' ')[0]} — one sentence max.`,
    systemPrompt: buildColdCallSystemPrompt(prospect.name, prospect.title),
    prospectName: prospect.name,
    prospectTitle: prospect.title,
    voiceId: prospect.voiceId,
    industry: prospect.industry,
  };

  // Track responses_sent and whether signup completed so dismissal events are accurate.
  const responsesSentRef = useRef<number>(0);
  const gateShownRef = useRef<boolean>(false);
  const signupCompletedRef = useRef<boolean>(false);

  const fireGateEvent = useCallback((eventName: string, extra: Record<string, any> = {}) => {
    trackEvent(eventName, {
      source: GATE_SOURCE,
      responses_sent: responsesSentRef.current,
      ...extra,
    });
  }, []);

  const handleComplete = useCallback((d: DebriefData) => {
    try {
      localStorage.setItem('pp_cold_call_used', 'true');
      localStorage.setItem('pp_cold_call_last_score', String(toPercent(d.score)));
      // Persist the full debrief so /scorecard-unlock can render the
      // unblurred scorecard after the user returns from Stripe checkout.
      localStorage.setItem('pp_cold_call_last_debrief', JSON.stringify(d));
    } catch {}
    responsesSentRef.current = d.sessionStats?.roundsCompleted ?? 3;
    setDebrief(d);
    setPhase('scorecard');
    trackEvent('cold_call_hook_completed', {
      score: d.score,
      won: d.won,
      hungUp: d.sessionStats?.hungUp ?? false,
    });
  }, []);

  // Fire signup_gate_shown once when the post-practice gate becomes visible
  // (either the scorecard or the guest-locked signup form).
  useEffect(() => {
    if (!open) {
      gateShownRef.current = false;
      signupCompletedRef.current = false;
      return;
    }
    const isGuestLocked = !user && typeof window !== 'undefined' && !!localStorage.getItem('pp_cold_call_used');
    const gateVisible = phase === 'scorecard' || (phase === 'roleplay' && isGuestLocked);
    if (gateVisible && !gateShownRef.current) {
      gateShownRef.current = true;
      fireGateEvent('signup_gate_shown');
    }
  }, [open, phase, user, fireGateEvent]);

  const handleClose = () => {
    if (gateShownRef.current && !signupCompletedRef.current) {
      fireGateEvent('signup_gate_dismissed');
    }
    onOpenChange(false);
    // Reset state for next open
    setTimeout(() => {
      setPhase('roleplay');
      setDebrief(null);
      setSignupEmail('');
      setSignupPassword('');
      setSignupName('');
    }, 300);
  };

  const handleEmailSignup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!signupEmail || !signupPassword) return;
    fireGateEvent('signup_gate_cta_clicked', { method: 'email' });
    setIsSigningUp(true);

    try {
      const { data, error } = await supabase.auth.signUp({
        email: signupEmail,
        password: signupPassword,
        options: {
          data: { full_name: signupName },
          emailRedirectTo: `${window.location.origin}/email-confirmed`,
        },
      });

      if (error) {
        toast({ title: 'Signup Error', description: error.message, variant: 'destructive' });
        return;
      }

      if (data.user) {
        signupCompletedRef.current = true;
        fireGateEvent('signup_completed', { method: 'email', confirmed: !!data.session });
      }

      if (data.user && !data.session) {
        toast({
          title: 'Check your email',
          description: 'Please check your email for a confirmation link.',
        });
      } else if (data.session) {
        toast({ title: 'Welcome!', description: 'Your account has been created.' });
        trackEvent('cold_call_hook_signup', { method: 'email' });
        handleClose();
        navigate('/practice');
      }
    } catch (err: any) {
      toast({ title: 'Signup Error', description: err.message || 'Something went wrong.', variant: 'destructive' });
    } finally {
      setIsSigningUp(false);
    }
  };

  const handleGoogleSignup = async () => {
    fireGateEvent('signup_gate_cta_clicked', { method: 'google' });
    setIsGoogleLoading(true);
    try {
      try { sessionStorage.setItem('postLoginRedirect', '/practice'); } catch {}
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: `${window.location.origin}/auth/callback`,
          queryParams: { access_type: 'offline', prompt: 'consent' },
        },
      });
      if (error) throw error;
      // OAuth completion is tracked post-redirect via AuthContext listener.
      signupCompletedRef.current = true;
      trackEvent('cold_call_hook_signup', { method: 'google' });
    } catch (err: any) {
      toast({ title: 'Google Sign Up Issue', description: 'Please try email signup instead.', variant: 'destructive' });
      setIsGoogleLoading(false);
    }
  };

  const guestLocked = !user && typeof window !== 'undefined' && !!localStorage.getItem('pp_cold_call_used');

  const scorePercent = debrief ? toPercent(debrief.score) : 0;

  // Extract the top 2-3 feedback items from the AI scoring response for the
  // paywall's free "high-level bullets" row. Lead with one positive to feel good,
  // then surface up to two gaps to create tension that drives the unlock.
  const scoreHighlights = useMemo(() => {
    if (!debrief) return [];
    const items: Array<{ text: string; passed: boolean }> = [];
    if (debrief.strengths[0]) items.push({ text: debrief.strengths[0], passed: true });
    if (debrief.gaps[0]) items.push({ text: debrief.gaps[0], passed: false });
    if (debrief.gaps[1]) items.push({ text: debrief.gaps[1], passed: false });
    // If we don't have enough gaps to fill 3 slots, fall back to more strengths.
    if (items.length < 3 && debrief.strengths[1]) {
      items.push({ text: debrief.strengths[1], passed: true });
    }
    return items.slice(0, 3);
  }, [debrief]);

  // Read the guest's last score from localStorage for the locked-state heading.
  const lastScoreLabel = useMemo(() => {
    if (typeof window === 'undefined') return '80%';
    const v = localStorage.getItem('pp_cold_call_last_score');
    return v ? `${v}%` : '80%';
  }, [guestLocked]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="max-w-2xl w-[95vw] p-0 gap-0 overflow-hidden bg-background border-border"
        style={{
          maxHeight: vvHeight ? `${vvHeight - 20}px` : '90vh',
          transition: 'max-height 0.15s ease-out',
        }}
        onInteractOutside={(e) => e.preventDefault()}
      >
        <DialogTitle className="sr-only">Cold Call Round</DialogTitle>

        {/* Close button */}
        <button
          onClick={handleClose}
          className="absolute right-4 top-4 z-50 rounded-sm opacity-70 ring-offset-background transition-opacity hover:opacity-100 focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2"
          aria-label="Close"
        >
          <X className="h-4 w-4" />
        </button>

        {phase === 'roleplay' && guestLocked && (
          <div className="overflow-y-auto p-6 sm:p-8" style={{ maxHeight: vvHeight ? `${vvHeight - 20}px` : '90vh' }}>
            <div className="text-center mb-6">
              <Trophy className="w-12 h-12 mx-auto text-primary mb-3" />
              <h2 className="text-2xl font-bold text-foreground mb-2">You already know what {lastScoreLabel} feels like. Want to find out what 95% sounds like?</h2>
              <p className="text-sm text-muted-foreground">
                Your first attempt is saved. Get started to beat it.
              </p>
            </div>

            <div className="bg-card border border-border rounded-xl p-5">
              {/* Google signup */}
              <Button
                onClick={handleGoogleSignup}
                disabled={isGoogleLoading}
                className="w-full mb-3 bg-white hover:bg-gray-50 text-gray-800 border border-gray-300 font-medium"
                variant="outline"
              >
                {isGoogleLoading ? (
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                ) : (
                  <img src="https://www.google.com/favicon.ico" alt="" width={16} height={16} loading="lazy" decoding="async" className="w-4 h-4 mr-2" />
                )}
                Continue with Google
              </Button>

              <div className="relative mb-3">
                <div className="absolute inset-0 flex items-center">
                  <div className="w-full border-t border-border" />
                </div>
                <div className="relative flex justify-center text-xs">
                  <span className="bg-card px-2 text-muted-foreground">or</span>
                </div>
              </div>

              {/* Email signup */}
              <form onSubmit={handleEmailSignup} className="space-y-2">
                <input
                  type="text"
                  placeholder="Your name"
                  value={signupName}
                  onChange={(e) => setSignupName(e.target.value)}
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                />
                <input
                  type="email"
                  placeholder="Email address"
                  value={signupEmail}
                  onChange={(e) => setSignupEmail(e.target.value)}
                  required
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                />
                <input
                  type="password"
                  placeholder="Password (min 8 characters)"
                  value={signupPassword}
                  onChange={(e) => setSignupPassword(e.target.value)}
                  required
                  minLength={8}
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                />
                <Button
                  type="submit"
                  disabled={isSigningUp || !signupEmail || !signupPassword}
                  className="w-full bg-primary-500 hover:bg-primary-600 text-white"
                >
                  {isSigningUp ? (
                    <><Loader2 className="w-4 h-4 mr-2 animate-spin" /> Creating account...</>
                  ) : (
                    <>Get Started Free <ArrowRight className="w-4 h-4 ml-1" /></>
                  )}
                </Button>
              </form>

              <p className="text-xs text-muted-foreground text-center mt-3">
                No credit card to get started. Round packs from $4.99.
              </p>
            </div>
          </div>
        )}

        {phase === 'roleplay' && !guestLocked && (
          <div className="overflow-y-auto" style={{ maxHeight: vvHeight ? `${vvHeight - 20}px` : '90vh' }}>
            <GamifiedRoleplay
              autoStart
              presetScenario={presetScenario}
              onComplete={handleComplete}
              compact
              isColdCallHook
              alwaysSpeak
            />
          </div>
        )}

        {phase === 'scorecard' && debrief && (
          <div
            // pb-20 (80px) guarantees the purchase buttons clear any
            // leftover fixed bottom elements (e.g. iOS Safari home bar).
            className="overflow-y-auto bg-gray-900 p-4 pb-20 sm:p-6 sm:pb-20"
            style={{ maxHeight: vvHeight ? `${vvHeight - 20}px` : '90vh' }}
          >
            <Suspense
              fallback={
                <div className="flex items-center justify-center p-8 text-gray-400 text-sm">
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" /> Loading scorecard…
                </div>
              }
            >
              <ScorePaywall
                score={scorePercent}
                highlights={scoreHighlights}
                starterPackUrl="https://buy.stripe.com/cNifZjcsR2YadjI68W5sA00"
                powerPackUrl="https://buy.stripe.com/14AfZjboN9myenM2WK5sA01"
                // unlimitedUrl intentionally omitted — ScorePaywall's default
                // handles the $29/mo Stripe link (or placeholder until created).
                onClose={handleClose}
                onSignup={() => {
                  fireGateEvent('signup_gate_cta_clicked', { method: 'scorecard_link' });
                  setPhase('roleplay');
                }}
              />
            </Suspense>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
};

export default ColdCallHook;

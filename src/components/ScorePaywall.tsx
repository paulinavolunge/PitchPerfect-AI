import React from 'react';
import { X } from 'lucide-react';

export interface ScoreHighlight {
  text: string;
  passed: boolean;
}

export interface ScorePaywallProps {
  score: number;
  highlights: ScoreHighlight[];
  starterPackUrl?: string;
  powerPackUrl?: string;
  unlimitedUrl?: string;
  /** Dismiss the scorecard without starting another round. */
  onClose?: () => void;
  /** Open the existing signup flow. */
  onSignup?: () => void;
}

// Stripe Payment Link for the $29/mo Unlimited Pro subscription.
const DEFAULT_UNLIMITED_URL = 'https://buy.stripe.com/14A14pakJ7eq4NceFs5sA02';

/**
 * Post-cold-call paywall. Shows the user's score + a handful of free
 * high-level bullets, then offers the full scorecard as a one-time
 * payment CTA. NO signup, email field, or account creation — payment only.
 *
 * This component is intentionally a default export so the parent can
 * lazy-load it via `React.lazy(() => import('@/components/ScorePaywall'))`.
 */
const ScorePaywall: React.FC<ScorePaywallProps> = ({
  score,
  highlights,
  starterPackUrl = 'https://buy.stripe.com/cNifZjcsR2YadjI68W5sA00',
  powerPackUrl = 'https://buy.stripe.com/14AfZjboN9myenM2WK5sA01',
  unlimitedUrl = DEFAULT_UNLIMITED_URL,
  onClose,
  onSignup,
}) => {
  const scoreGradient =
    score < 50
      ? 'from-red-400 to-red-600'
      : score <= 75
        ? 'from-yellow-300 to-amber-500'
        : 'from-green-400 to-emerald-500';

  return (
    <div className="relative bg-white text-gray-900 rounded-2xl p-5 sm:p-8 w-full max-w-lg mx-auto shadow-2xl border border-gray-200">
      {onClose && (
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="absolute right-3 top-3 sm:right-4 sm:top-4 text-gray-600 hover:text-gray-900 rounded-sm focus:outline-none focus:ring-2 focus:ring-gray-500"
        >
          <X className="w-5 h-5" />
        </button>
      )}

      {/* Score */}
      <div className="text-center mb-6">
        <div className="uppercase tracking-[0.2em] text-[10px] sm:text-xs text-gray-700 mb-2">
          Your Score
        </div>
        <div
          className={`inline-block bg-gradient-to-br ${scoreGradient} bg-clip-text text-transparent font-black leading-none`}
          style={{ fontSize: 'clamp(3.5rem, 14vw, 5.5rem)' }}
        >
          {score}
          <span className="text-2xl sm:text-3xl text-gray-600 font-bold ml-1">/100</span>
        </div>
      </div>

      {/* Free high-level bullets */}
      <ul className="space-y-2 mb-6" role="list">
        {highlights.map((h, i) => (
          <li key={i} className="flex items-start gap-3 text-sm sm:text-base">
            <span
              className={`shrink-0 font-bold ${h.passed ? 'text-green-500' : 'text-red-500'}`}
              aria-hidden="true"
            >
              {h.passed ? '✓' : '✗'}
            </span>
            <span className="text-gray-700">{h.text}</span>
          </li>
        ))}
      </ul>

      {/* Explain what is locked without inventing feedback about this call. */}
      <div className="rounded-xl mb-6 border border-gray-200 bg-gray-50 p-5 text-center">
        <div className="text-3xl mb-1" aria-hidden="true">🔒</div>
        <div className="text-[10px] tracking-[0.25em] font-bold text-gray-600">
          FULL SCORECARD
        </div>
        <div className="text-xl font-black text-gray-900">Locked</div>
        <p className="mt-2 text-sm text-gray-600">
          Unlock the detailed feedback for this round.
        </p>
      </div>

      {/* Primary CTA */}
      <a
        href={starterPackUrl}
        className="block w-full text-center rounded-xl bg-gradient-to-r from-green-400 to-emerald-500 hover:from-green-500 hover:to-emerald-600 text-gray-900 font-extrabold py-4 px-5 text-base sm:text-lg shadow-lg shadow-emerald-500/30 transition-colors animate-pulse"
      >
        🔓 Unlock Scorecard + 5 Rounds for $4.99
      </a>

      {/* Secondary CTA */}
      <a
        href={powerPackUrl}
        className="block w-full text-center mt-3 rounded-xl border border-gray-300 hover:border-gray-400 text-gray-900 font-semibold py-3 px-5 text-sm sm:text-base transition-colors"
      >
        Get 15 rounds for $9.99
      </a>

      {/* Tertiary link */}
      <a
        href={unlimitedUrl}
        className="block text-center mt-3 text-xs sm:text-sm text-gray-700 hover:text-gray-900 underline underline-offset-2"
      >
        Go unlimited for $29/mo
      </a>

      {/* Reassurance */}
      <p className="text-center text-[11px] sm:text-xs text-gray-600 mt-4">
        No subscription required. One-time purchase.
      </p>

      {(onClose || onSignup) && (
        <div className="mt-5 pt-4 border-t border-gray-200 flex flex-col items-center gap-2">
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="text-xs sm:text-sm text-gray-700 hover:text-gray-900 underline underline-offset-2"
            >
              Back to homepage
            </button>
          )}
          {onSignup && (
            <button
              type="button"
              onClick={onSignup}
              className="text-xs sm:text-sm text-gray-700 hover:text-gray-900 underline underline-offset-2"
            >
              Create a free account to practice more →
            </button>
          )}
        </div>
      )}
    </div>
  );
};

export default ScorePaywall;

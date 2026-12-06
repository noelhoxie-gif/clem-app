import { Link, useRouterState } from "@tanstack/react-router";
import { answerAiConsent, useAiConsentRequested } from "@/lib/vesti/ai-consent";

/**
 * Asks, in plain words, before anything is sent to a third-party AI service.
 * Mounted once at the app root; opened by ensureAiConsent() the first time an AI feature runs.
 */
export function AiConsentDialog() {
  const open = useAiConsentRequested();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  // Step aside while the policy is open so it can be read; the question stays pending.
  if (!open || pathname === "/privacy") return null;

  return (
    <div
      className="fixed inset-0 z-[100] bg-ink/50 backdrop-blur-sm flex items-end sm:items-center justify-center"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ai-consent-title"
    >
      <div className="w-full max-w-md max-h-[92vh] overflow-y-auto bg-cream rounded-t-2xl sm:rounded-2xl px-6 pt-6 pb-[max(env(safe-area-inset-bottom),1.5rem)] shadow-2xl">
        <p className="text-[10px] uppercase tracking-[0.28em] text-mauve mb-2">Before we start</p>
        <h2 id="ai-consent-title" className="font-serif italic text-[26px] leading-[1.15] text-ink mb-3">
          Clem uses AI services
        </h2>
        <p className="text-sm text-ink/75 font-light leading-relaxed mb-4">
          To tag your clothes, edit photos and suggest outfits, Clem sends some of your content to
          third-party AI providers. It is only sent when you use one of these features.
        </p>

        <p className="text-[10px] uppercase tracking-[0.22em] text-ink/50 mb-2">What may be sent</p>
        <ul className="list-disc pl-5 space-y-1.5 text-sm text-ink/80 font-light mb-4">
          <li>Photos of clothing you add or edit.</li>
          <li>A face photo, only if you choose to use colour analysis.</li>
          <li>Item names, brands, colours and your style profile, for outfit ideas.</li>
          <li>Receipt email text, only if you connect Gmail.</li>
        </ul>

        <p className="text-[10px] uppercase tracking-[0.22em] text-ink/50 mb-2">Who receives it</p>
        <ul className="list-disc pl-5 space-y-1.5 text-sm text-ink/80 font-light mb-4">
          <li>Google (Gemini): tagging, photo edits, outfits, colour analysis and wishlist search.</li>
          <li>Replicate (xAI Grok image model): AI studio photos.</li>
          <li>Groq: reading receipt emails.</li>
        </ul>

        <p className="text-xs text-ink/60 font-light leading-relaxed mb-5">
          Clem doesn't sell your data or use it for advertising. You can turn AI features off any
          time in Profile. Read the details in our{" "}
          <Link to="/privacy" className="underline underline-offset-2 text-ink">
            privacy policy
          </Link>
          .
        </p>

        <button
          type="button"
          onClick={() => answerAiConsent(true)}
          className="w-full bg-ink text-cream text-[11px] uppercase tracking-[0.24em] py-4 rounded-sm hover:bg-ink/90 transition"
        >
          I agree
        </button>
        <button
          type="button"
          onClick={() => answerAiConsent(false)}
          className="mt-2 w-full text-[11px] uppercase tracking-[0.24em] text-ink/55 py-3"
        >
          Not now
        </button>
      </div>
    </div>
  );
}

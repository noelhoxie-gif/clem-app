// Permission to send your content to third-party AI services (App Store guideline 5.1.2(i)).
// Nothing is sent to Gemini, Groq or Replicate until the user has agreed on this device.
// Stored under a `clem.` key, so deleting the account clears it with the rest of local data.
import { useEffect, useState } from "react";

const KEY = "clem.aiConsent.v1";
const CHANGED = "clem.aiConsent.changed";
const REQUESTED = "clem.aiConsent.requested";
/** After a "Not now", don't ask again for this long (a scan can trigger many AI calls in a row). */
const DECLINE_COOLDOWN_MS = 60_000;

export const AI_DECLINED_MESSAGE =
  "AI features are off. Turn them on in Profile → AI features to use this.";

let pending: Promise<boolean> | null = null;
let settle: ((accepted: boolean) => void) | null = null;
let declinedAt = 0;

export function hasAiConsent(): boolean {
  try {
    const raw = localStorage.getItem(KEY);
    return !!raw && (JSON.parse(raw) as { accepted?: boolean }).accepted === true;
  } catch {
    return false;
  }
}

export function setAiConsent(accepted: boolean): void {
  try {
    if (accepted) localStorage.setItem(KEY, JSON.stringify({ accepted: true, at: Date.now() }));
    else localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
  window.dispatchEvent(new CustomEvent(CHANGED));
}

/**
 * Resolves true once the user has agreed. Opens the consent dialog if they haven't yet;
 * concurrent callers share one dialog. Resolves false if they decline.
 */
export function ensureAiConsent(opts: { force?: boolean } = {}): Promise<boolean> {
  if (typeof window === "undefined") return Promise.resolve(false);
  if (hasAiConsent()) return Promise.resolve(true);
  if (!opts.force && Date.now() - declinedAt < DECLINE_COOLDOWN_MS) return Promise.resolve(false);
  if (!pending) {
    pending = new Promise<boolean>((resolve) => {
      settle = resolve;
    });
    window.dispatchEvent(new CustomEvent(REQUESTED));
  }
  return pending;
}

/** Called by the consent dialog with the user's choice. */
export function answerAiConsent(accepted: boolean): void {
  if (accepted) declinedAt = 0;
  else declinedAt = Date.now();
  setAiConsent(accepted);
  settle?.(accepted);
  pending = null;
  settle = null;
}

/** True while the consent dialog should be on screen. */
export function useAiConsentRequested(): boolean {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const onRequest = () => setOpen(true);
    const onChange = () => setOpen(false);
    window.addEventListener(REQUESTED, onRequest);
    window.addEventListener(CHANGED, onChange);
    return () => {
      window.removeEventListener(REQUESTED, onRequest);
      window.removeEventListener(CHANGED, onChange);
    };
  }, []);
  return open;
}

/** Live "has the user agreed" flag for settings screens. */
export function useAiConsent(): boolean {
  const [granted, setGranted] = useState(false);
  useEffect(() => {
    const read = () => setGranted(hasAiConsent());
    read();
    window.addEventListener(CHANGED, read);
    return () => window.removeEventListener(CHANGED, read);
  }, []);
  return granted;
}

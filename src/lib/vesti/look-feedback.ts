import { useEffect, useState, useSyncExternalStore } from "react";
import type { Outfit } from "./looks";
import { NO_LEARNED, pairKey, type LearnedAdjustments } from "./look-signals";
import { applyReasons, pairingWeight, type ReasonId } from "./look-reasons";

// "Not for me" taps and the reasons given. Kept on this device; the engine uses them to stop
// suggesting the same pairings again and to nudge what it aims for.
interface FeedbackState {
  /** Pair key to how many times that pairing was rejected (a reason about context counts half). */
  dislikes: Record<string, number>;
  /** What the reasons have taught the engine. */
  learned: LearnedAdjustments;
}

const KEY = "clem.look-feedback.v1";
const empty: FeedbackState = { dislikes: {}, learned: NO_LEARNED };

function parseLearned(value: unknown): LearnedAdjustments {
  if (!value || typeof value !== "object") return NO_LEARNED;
  const v = value as Partial<LearnedAdjustments>;
  const record = (input: unknown): Record<string, number> => {
    if (!input || typeof input !== "object") return {};
    const out: Record<string, number> = {};
    for (const [key, n] of Object.entries(input as Record<string, unknown>)) {
      if (typeof n === "number" && Number.isFinite(n)) out[key] = n;
    }
    return out;
  };
  return {
    formality: typeof v.formality === "number" && Number.isFinite(v.formality) ? v.formality : 0,
    warmth: record(v.warmth),
    busy: typeof v.busy === "number" && Number.isFinite(v.busy) ? v.busy : 0,
    clashes: record(v.clashes),
    items: record(v.items),
  };
}

function load(): FeedbackState {
  if (typeof window === "undefined") return empty;
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return empty;
    const parsed = JSON.parse(raw) as Partial<FeedbackState>;
    return {
      dislikes: parsed.dislikes && typeof parsed.dislikes === "object" ? parsed.dislikes : {},
      learned: parseLearned(parsed.learned),
    };
  } catch {
    return empty;
  }
}

let state: FeedbackState = load();
const listeners = new Set<() => void>();
let didHydrate = false;

function persist() {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    /* storage full or unavailable */
  }
  listeners.forEach((l) => l());
}

export const lookFeedback = {
  subscribe(cb: () => void) {
    listeners.add(cb);
    return () => listeners.delete(cb);
  },
  get() {
    return state;
  },
  /**
   * Remember that these pieces shouldn't be paired together, and why. Accessories aren't judged.
   * `pack` is the current weather ("Warm" or "Cold"), so warmth feedback is remembered per weather.
   */
  dislike(outfit: Outfit, reasons: ReasonId[] = [], pack?: string) {
    const ids = [outfit.outer, outfit.top, outfit.bottom, outfit.shoes]
      .filter(Boolean)
      .map((item) => item!.id);
    const weight = pairingWeight(reasons);
    const dislikes = { ...state.dislikes };
    for (let i = 0; i < ids.length; i += 1) {
      for (let j = i + 1; j < ids.length; j += 1) {
        const key = pairKey(ids[i], ids[j]);
        dislikes[key] = Math.min((dislikes[key] ?? 0) + weight, 3);
      }
    }
    state = { dislikes, learned: applyReasons(state.learned, outfit, reasons, pack) };
    persist();
  },
  /** Forget everything learned from "Not for me" taps. */
  clear() {
    state = { dislikes: {}, learned: NO_LEARNED };
    persist();
  },
};

export function useLookFeedback(): FeedbackState {
  const [, setHydrated] = useState(false);
  useEffect(() => {
    if (!didHydrate) {
      didHydrate = true;
      state = load();
      listeners.forEach((l) => l());
    }
    setHydrated(true);
  }, []);
  return useSyncExternalStore(lookFeedback.subscribe, lookFeedback.get, () => empty);
}

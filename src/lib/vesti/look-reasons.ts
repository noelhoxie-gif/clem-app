// Why someone said "Not for me". Each reason teaches the engine something different, so a look
// that was "too formal" does not make the pieces themselves unwearable. Pure functions only.
import type { Outfit } from "./looks";
import { NEUTRAL_FAMILIES, colorFamily } from "./looks";
import { clashKey, type LearnedAdjustments } from "./look-signals";

export type ReasonId =
  | "too-formal"
  | "too-casual"
  | "too-warm"
  | "not-warm-enough"
  | "colours-clash"
  | "too-busy"
  | "shoes"
  | "not-my-style";

export const REASONS: Array<{ id: ReasonId; label: string }> = [
  { id: "too-formal", label: "Too formal" },
  { id: "too-casual", label: "Too casual" },
  { id: "too-warm", label: "Too warm" },
  { id: "not-warm-enough", label: "Not warm enough" },
  { id: "colours-clash", label: "Colours clash" },
  { id: "too-busy", label: "Too busy" },
  { id: "shoes", label: "Not these shoes" },
  { id: "not-my-style", label: "Not my style" },
];

/** Most a few taps can move the engine. */
const FORMALITY_STEP = 0.25;
const FORMALITY_CAP = 1;
const WARMTH_STEP = 0.5;
const WARMTH_CAP = 1.5;

const CONTEXT_ONLY: ReadonlySet<ReasonId> = new Set(["too-formal", "too-casual", "too-warm", "not-warm-enough", "too-busy"]);

/**
 * How strongly the pairing itself is marked down. A look that was only too formal or too warm
 * is not a bad pairing, so it counts for less. No reason given, or a taste reason, counts in full.
 */
export function pairingWeight(reasons: ReasonId[]): number {
  if (reasons.length === 0) return 1;
  return reasons.every((reason) => CONTEXT_ONLY.has(reason)) ? 0.5 : 1;
}

const clamp = (value: number, cap: number) => Math.max(-cap, Math.min(cap, value));

type LookPieces = Pick<Outfit, "outer" | "top" | "bottom" | "shoes">;

/**
 * Returns the learned adjustments after these reasons. `pack` is the current weather ("Warm" or
 * "Cold"); warmth feedback is only learned for a known pack, so "too warm" said in summer does
 * not make winter looks lighter.
 */
export function applyReasons(
  learned: LearnedAdjustments,
  look: LookPieces,
  reasons: ReasonId[],
  pack?: string,
): LearnedAdjustments {
  const next: LearnedAdjustments = {
    ...learned,
    warmth: { ...learned.warmth },
    clashes: { ...learned.clashes },
    items: { ...learned.items },
  };
  for (const reason of new Set(reasons)) {
    if (reason === "too-formal") next.formality = clamp(next.formality - FORMALITY_STEP, FORMALITY_CAP);
    if (reason === "too-casual") next.formality = clamp(next.formality + FORMALITY_STEP, FORMALITY_CAP);
    if ((reason === "too-warm" || reason === "not-warm-enough") && (pack === "Warm" || pack === "Cold")) {
      const delta = reason === "too-warm" ? -WARMTH_STEP : WARMTH_STEP;
      next.warmth[pack] = clamp((next.warmth[pack] ?? 0) + delta, WARMTH_CAP);
    }
    if (reason === "too-busy") next.busy = Math.min(next.busy + 1, 3);
    if (reason === "shoes" && look.shoes) {
      next.items[look.shoes.id] = Math.min((next.items[look.shoes.id] ?? 0) + 1, 3);
    }
    if (reason === "colours-clash") {
      // Neutrals go with nearly everything, so a clash is between the colours that stand out.
      const families = [
        ...new Set(
          [look.outer, look.top, look.bottom, look.shoes]
            .map((item) => (item ? colorFamily(item.color) : null))
            .filter((family): family is string => Boolean(family) && !NEUTRAL_FAMILIES.has(family!)),
        ),
      ];
      for (let i = 0; i < families.length; i += 1) {
        for (let j = i + 1; j < families.length; j += 1) {
          const key = clashKey(families[i], families[j]);
          next.clashes[key] = Math.min((next.clashes[key] ?? 0) + 1, 3);
        }
      }
    }
  }
  return next;
}

/** True when nothing has been learned yet. */
export function hasLearned(learned: LearnedAdjustments): boolean {
  return (
    learned.formality !== 0 ||
    learned.busy > 0 ||
    Object.values(learned.warmth).some((value) => value !== 0) ||
    Object.keys(learned.clashes).length > 0 ||
    Object.keys(learned.items).length > 0
  );
}

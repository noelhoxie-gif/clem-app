// Describes the user's taste in plain words, from the style profile, the style dial and what
// their hearts, wears and "Not for me" reasons have taught the engine. Derived, never stored,
// so it always matches what the engine is really doing. Pure functions, easy to test.
import type { Item } from "./store";
import type { LearnedAdjustments, TasteSignals } from "./look-signals";
import { hasLearned } from "./look-reasons";

export interface TasteProfile {
  styleIdentities?: string[];
  colors?: string[];
  avoidColors?: string;
  boldness?: number;
  patternTolerance?: number;
  dressLevel?: number;
}

export interface TasteSummaryInput {
  profile: TasteProfile;
  taste: TasteSignals;
  learned: LearnedAdjustments;
  items: Item[];
  /** Times each piece was worn (past days only). */
  wearCounts: Record<string, number>;
  /** Number of past days with something logged. */
  wornDays: number;
  heartedCount: number;
}

export interface TasteSummary {
  intro: string;
  points: Array<{ label: string; text: string }>;
  /** How much the summary rests on real behaviour. */
  stage: "new" | "learning" | "established";
}

/** "a", "a and b", "a, b and c". */
export function joinWords(words: string[]): string {
  if (words.length <= 1) return words[0] ?? "";
  return `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
}

const WEATHER_WORDS: Record<string, string> = { Warm: "warm days", Cold: "cold days" };

function dialClauses(profile: TasteProfile): string[] {
  const clauses: string[] = [];
  const boldness = typeof profile.boldness === "number" ? profile.boldness : 3;
  if (boldness <= 2) clauses.push("keep colour quiet");
  else if (boldness === 4) clauses.push("like a little colour");
  else if (boldness >= 5) clauses.push("are happy to be bold with colour");

  if (profile.patternTolerance === 1) clauses.push("stay with solids");
  else if (profile.patternTolerance === 3) clauses.push("enjoy pattern");

  const dress = typeof profile.dressLevel === "number" ? profile.dressLevel : 0;
  if (dress >= 2) clauses.push("dress up whenever you can");
  else if (dress === 1) clauses.push("dress on the polished side");
  else if (dress === -1) clauses.push("keep things relaxed");
  else if (dress <= -2) clauses.push("go as relaxed as possible");
  return clauses;
}

function topEntries(map: Map<string, number>, min: number, count: number): string[] {
  return [...map.entries()]
    .filter(([, score]) => score >= min)
    .sort((a, b) => b[1] - a[1])
    .slice(0, count)
    .map(([key]) => key);
}

function feedbackSentences(learned: LearnedAdjustments, byId: Map<string, Item>): string[] {
  const out: string[] = [];
  if (learned.formality <= -0.25) out.push("You've called looks too formal, so Clem is dressing them down a little.");
  else if (learned.formality >= 0.25) out.push("You've called looks too casual, so Clem is dressing them up a little.");

  for (const [pack, shift] of Object.entries(learned.warmth)) {
    const days = WEATHER_WORDS[pack];
    if (!days || Math.abs(shift) < 0.4) continue;
    out.push(
      shift < 0
        ? `On ${days} you find looks too warm, so Clem is choosing lighter pieces.`
        : `On ${days} you want more warmth, so Clem is choosing warmer pieces.`,
    );
  }

  if (learned.busy > 0) out.push("Busy looks have bothered you, so Clem is keeping things calmer.");

  const clashes = Object.entries(learned.clashes)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 2)
    .map(([key]) => key.split("|").join(" with "));
  if (clashes.length > 0) out.push(`You've flagged ${joinWords(clashes)} as a clash.`);

  const passed = Object.keys(learned.items)
    .map((id) => byId.get(id)?.name)
    .filter((name): name is string => Boolean(name))
    .slice(0, 2);
  if (passed.length > 0) out.push(`You've passed on ${joinWords(passed)}.`);
  return out;
}

export function buildTasteSummary({
  profile,
  taste,
  learned,
  items,
  wearCounts,
  wornDays,
  heartedCount,
}: TasteSummaryInput): TasteSummary {
  const byId = new Map(items.map((item) => [item.id, item]));

  const identities = (profile.styleIdentities ?? []).slice(0, 2).map((name) => name.toLowerCase());
  const lead = identities.length > 0 ? `You lean ${joinWords(identities)}. ` : "";
  const clauses = dialClauses(profile);
  const dialSentence =
    clauses.length > 0
      ? `You ${joinWords(clauses)}.`
      : "Colour, pattern and polish are all set to balanced.";
  const intro = `${lead}${dialSentence}`;

  const points: Array<{ label: string; text: string }> = [];

  // Colour: what the user said, then what their behaviour shows.
  const colourBits: string[] = [];
  const likedFamilies = topEntries(taste.colors, 1.5, 3);
  if (likedFamilies.length > 0) colourBits.push(`What you heart and wear points to ${joinWords(likedFamilies)}.`);
  const palettes = (profile.colors ?? []).filter((name) => name !== "I avoid colour").slice(0, 2);
  if (palettes.length > 0) colourBits.push(`You said you love ${joinWords(palettes.map((p) => p.toLowerCase()))}.`);
  if ((profile.colors ?? []).includes("I avoid colour")) colourBits.push("You keep to neutrals.");
  const avoid = (profile.avoidColors ?? "").trim();
  if (avoid) colourBits.push(`You steer clear of ${avoid.toLowerCase()}.`);
  if (colourBits.length > 0) points.push({ label: "Colour", text: colourBits.join(" ") });

  // Pieces worn the most.
  const goTo = Object.entries(wearCounts)
    .filter(([id, count]) => count >= 2 && byId.has(id))
    .sort((a, b) => b[1] - a[1])
    .slice(0, 2)
    .map(([id]) => byId.get(id)!.name.trim());
  if (goTo.length > 0) points.push({ label: "Go-to pieces", text: `You reach for ${joinWords(goTo)} most.` });

  // Brands the behaviour keeps pointing to, shown the way the closet spells them.
  const displayBrand = new Map<string, string>();
  for (const item of items) if (item.brand) displayBrand.set(item.brand.toLowerCase(), item.brand);
  const brands = topEntries(taste.brands, 1.5, 2).map((key) => displayBrand.get(key) ?? key);
  if (brands.length > 0) points.push({ label: "Brands", text: `You keep coming back to ${joinWords(brands)}.` });

  const feedback = feedbackSentences(learned, byId);
  if (feedback.length > 0) points.push({ label: "From your feedback", text: feedback.join(" ") });

  const evidence = heartedCount + wornDays;
  const stage: TasteSummary["stage"] =
    evidence === 0 && !hasLearned(learned) ? "new" : evidence >= 15 ? "established" : "learning";

  return { intro, points, stage };
}

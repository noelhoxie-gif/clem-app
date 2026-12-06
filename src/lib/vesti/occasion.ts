import type { Category, Item, Season } from "./store";
import { getAttributes } from "./attributes";

export interface OccasionMatch {
  query: string;
  intent: string;
  season: Season | null;
  preferredCategories: Category[];
  preferredColors: string[];
  avoidColors: string[];
  /** Dressiness every piece must reach (1 to 5), or null when any piece will do. */
  minFormality: number | null;
  /** Whether the time of year calls for an outer layer. */
  wantsLayer: boolean;
  results: Item[];
  answer: string;
}

/** What the user said after the occasion: where, and when. */
export interface OccasionContext {
  location?: string;
  timeOfYear?: string;
}

interface Rule {
  keywords: string[];
  intent: string;
  season?: Season;
  prefer?: Category[];
  colors?: string[];
  avoid?: string[];
  /** The least dressy a piece can be and still count for this occasion. */
  minFormality?: number;
}

// Light-weight keyword rules — no LLM needed.
const RULES: Rule[] = [
  {
    keywords: ["beach", "pool", "swim", "seaside", "coast", "tropical", "vacation", "resort", "cabo", "tulum", "ibiza"],
    intent: "Beach / resort",
    season: "Warm",
    prefer: ["Tops", "Bottoms", "Accessories", "Shoes"],
    colors: ["cream", "ivory", "butter", "sage", "champagne", "tan", "camel", "white"],
  },
  {
    keywords: ["wedding", "bridal", "ceremony", "reception", "black tie", "gala", "formal"],
    intent: "Wedding / formal evening",
    prefer: ["Tops", "Bottoms", "Shoes", "Accessories"],
    colors: ["black", "champagne", "ivory", "gold", "espresso"],
    avoid: ["white"],
    // Guests dress at least smart casual: joggers, jeans and casual shirts are left out.
    minFormality: 3,
  },
  {
    keywords: ["work", "office", "meeting", "interview", "presentation", "boardroom"],
    intent: "Work / office",
    prefer: ["Outerwear", "Tops", "Bottoms", "Shoes"],
    colors: ["black", "charcoal", "camel", "ivory", "sage", "espresso", "chocolate"],
  },
  {
    keywords: ["date", "dinner", "drinks", "cocktail", "evening", "night out"],
    intent: "Date night",
    prefer: ["Tops", "Bottoms", "Shoes", "Accessories"],
    colors: ["black", "butter", "champagne", "espresso", "chocolate", "gold"],
  },
  {
    keywords: ["brunch", "lunch", "coffee", "weekend", "casual", "errand"],
    intent: "Easy weekend",
    prefer: ["Tops", "Bottoms", "Shoes"],
    colors: ["cream", "ivory", "sage", "camel", "indigo"],
  },
  {
    keywords: ["ski", "snow", "winter", "cold", "alps", "aspen"],
    intent: "Cold weather",
    season: "Cold",
    prefer: ["Outerwear", "Tops", "Bottoms", "Shoes"],
  },
  {
    keywords: ["bachelorette", "girls trip", "vegas", "miami", "party"],
    intent: "Bachelorette / party",
    season: "Warm",
    prefer: ["Tops", "Bottoms", "Shoes", "Accessories"],
    colors: ["butter", "champagne", "gold", "black", "ivory"],
  },
  {
    keywords: ["travel", "trip", "flight", "airport", "plane"],
    intent: "Travel day",
    prefer: ["Outerwear", "Tops", "Bottoms", "Shoes"],
    colors: ["cream", "camel", "black", "charcoal", "sage"],
  },
];

const SEASON_HINTS: Array<{ words: string[]; season: Season }> = [
  { words: ["warm", "hot", "summer", "spring", "tropical", "beach"], season: "Warm" },
  { words: ["cold", "winter", "snow", "chilly", "freezing"], season: "Cold" },
];

/** When the user says "fall", "December" and so on: a season, and whether to add a layer. */
const TIME_HINTS: Array<{ re: RegExp; season?: Season; layer?: boolean }> = [
  { re: /\b(winter|december|dec|january|jan|february|feb)\b/, season: "Cold", layer: true },
  { re: /\b(fall|autumn|september|sept|sep|october|oct|november|nov)\b/, layer: true },
  { re: /\b(summer|june|jun|july|jul|august|aug)\b/, season: "Warm" },
];

function timeHint(text: string | undefined): { season?: Season; layer: boolean } {
  const t = (text ?? "").toLowerCase();
  const hit = TIME_HINTS.find((h) => h.re.test(t));
  return { season: hit?.season, layer: Boolean(hit?.layer) };
}

export function matchOccasion(query: string, items: Item[], context: OccasionContext = {}): OccasionMatch {
  const q = query.toLowerCase();
  const matchedRules = RULES.filter((r) => r.keywords.some((k) => q.includes(k)));
  const when = timeHint(`${query} ${context.timeOfYear ?? ""}`);

  // Reflect the user's words back as the label, with the place when they gave one.
  const place = context.location?.trim();
  const intent = (query.trim() || "From your closet") + (place ? ` in ${place}` : "");
  let season: Season | null = matchedRules.find((r) => r.season)?.season ?? when.season ?? null;

  if (!season) {
    const hint = SEASON_HINTS.find((h) => h.words.some((w) => q.includes(w)));
    if (hint) season = hint.season;
  }

  const minFormality = matchedRules.reduce<number | null>(
    (best, r) => (r.minFormality !== undefined ? Math.max(best ?? 0, r.minFormality) : best),
    null,
  );

  const preferredCategories = Array.from(
    new Set([...matchedRules.flatMap((r) => r.prefer ?? []), ...(when.layer ? (["Outerwear"] as Category[]) : [])]),
  ) as Category[];
  const preferredColors = Array.from(
    new Set(matchedRules.flatMap((r) => r.colors ?? []).map((c) => c.toLowerCase())),
  );
  const avoidColors = Array.from(
    new Set(matchedRules.flatMap((r) => r.avoid ?? []).map((c) => c.toLowerCase())),
  );

  // Pieces below the occasion's dressiness are left out, whatever their colour or category.
  const eligible = minFormality === null ? items : items.filter((i) => getAttributes(i).formality >= minFormality);

  const scored = eligible
    .map((item) => {
      let score = 0;
      const color = (item.color ?? "").toLowerCase();
      const name = item.name.toLowerCase();
      const brand = (item.brand ?? "").toLowerCase();

      // Direct keyword in name/brand
      if (q.split(/\s+/).some((w) => w.length > 2 && (name.includes(w) || brand.includes(w)))) {
        score += 4;
      }
      if (season && (item.season === season || item.season === "Year-round")) score += 2;
      if (season && item.season !== season && item.season !== "Year-round") score -= 3;
      if (preferredCategories.includes(item.category)) score += 2;
      if (color && preferredColors.includes(color)) score += 3;
      if (color && avoidColors.includes(color)) score -= 5;
      return { item, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score);

  // Take top results, diversified by category (max 2 per category, 8 total)
  const results: Item[] = [];
  const perCat = new Map<Category, number>();
  for (const { item } of scored) {
    if (results.length >= 8) break;
    const n = perCat.get(item.category) ?? 0;
    if (n >= 2) continue;
    results.push(item);
    perCat.set(item.category, n + 1);
  }

  const answer = buildAnswer(intent, results, minFormality, when.layer);

  return {
    query,
    intent,
    season,
    preferredCategories,
    preferredColors,
    avoidColors,
    minFormality,
    wantsLayer: when.layer,
    results,
    answer,
  };
}

/**
 * The words under the results. This is a quick keyword match, not Clem's stylist, so it says
 * what it checked and what the closet is short of, rather than sounding certain.
 */
function buildAnswer(intent: string, results: Item[], minFormality: number | null, wantsLayer: boolean): string {
  const what = intent;
  if (results.length === 0) {
    return minFormality !== null
      ? `Nothing in your closet is dressy enough for ${what} yet. A tailored top, trousers or a pair of smart shoes would help.`
      : "Nothing in your closet feels quite right for this. A new piece might be worth considering.";
  }
  const cats = new Set(results.map((r) => r.category));
  const missing: string[] = [];
  if (!cats.has("Tops")) missing.push("a top");
  if (!cats.has("Bottoms")) missing.push("a bottom");
  if (!cats.has("Shoes")) missing.push("shoes");
  if (wantsLayer && !cats.has("Outerwear")) missing.push("a layer for the weather");

  const count = `${results.length} piece${results.length === 1 ? "" : "s"}`;
  const opener = minFormality !== null
    ? `Quick match from your closet, without Clem's full stylist: ${count} ${results.length === 1 ? "is" : "are"} dressy enough for ${what}.`
    : `Quick match from your closet, without Clem's full stylist: ${count} for ${what}.`;
  const gap = missing.length > 0 ? ` You're light on ${joinWords(missing)}.` : "";
  return opener + gap;
}

function joinWords(words: string[]): string {
  if (words.length <= 1) return words.join("");
  return `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
}

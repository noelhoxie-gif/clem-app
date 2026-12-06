import type { Item, Season } from "./store";
import { getAttributes } from "./attributes";
import { EMPTY_SIGNALS, NO_LEARNED, clashKey, pairKey, type LearnedAdjustments, type LookSignals, type TasteSignals } from "./look-signals";

export interface Outfit {
  title: string;
  vibe: string;
  /** Which occasion the look was built for, such as "work". */
  occasion?: string;
  /** Average formality of the look's clothes, 1 (loungewear) to 5 (formal). */
  formality?: number;
  outer?: Item;
  top?: Item;
  bottom?: Item;
  shoes?: Item;
  accessory?: Item;
}

const STYLE_WORDS = {
  polished: /blazer|tailor|trouser|(?:^|[^-\w])shirt|silk|satin|loafer|heel|pump|structured|pearl/i,
  casual: /jean|denim|tee|t-shirt|sneaker|hoodie|sweat|cargo|canvas|baseball/i,
  sporty: /legging|running|trainer|athletic|sport|track|performance|gym/i,
  romantic: /lace|ruffle|floral|slip|satin|silk|sequin|sheer|chiffon|velvet/i,
  relaxed: /linen|crochet|flowy|relaxed|oversized|wide|slouch|sandal|espadrille|straw/i,
} as const;

type Style = keyof typeof STYLE_WORDS;

export interface Occasion {
  id: string;
  title: string;
  vibe: string;
  /** How dressy the look should be, 1 to 5. */
  formality: number;
  styles: Partial<Record<Style, number>>;
}

export const OCCASIONS: Occasion[] = [
  { id: "work", title: "Workday", vibe: "Polished and put-together for the office or a meeting.", formality: 3.5, styles: { polished: 3, casual: -1, sporty: -3 } },
  { id: "smart", title: "Smart Casual", vibe: "Elevated everyday, ready for lunch or a gallery.", formality: 3, styles: { polished: 1, casual: 1, relaxed: 1, sporty: -2 } },
  { id: "evening", title: "Dinner Out", vibe: "Dressed up for the evening.", formality: 4, styles: { polished: 2, romantic: 2, casual: -2, sporty: -3 } },
  { id: "casual", title: "Coffee & Errands", vibe: "Easy and comfortable for a full day out.", formality: 2, styles: { casual: 2, relaxed: 1, sporty: -1 } },
  { id: "weekend", title: "Weekend Easy", vibe: "Relaxed layers for a slow day.", formality: 1.7, styles: { relaxed: 2, casual: 2, polished: -1 } },
];

/** Older callers only need the titles and descriptions. */
export const VIBES = OCCASIONS.map(({ title, vibe }) => ({ title, vibe }));

/** Occasions in the order they suit today: office first on weekdays, easy first on weekends. */
export function occasionOrder(now: Date = new Date()): Occasion[] {
  const day = now.getDay();
  const order =
    day === 0 || day === 6
      ? ["weekend", "casual", "smart", "evening", "work"]
      : day === 5
        ? ["work", "smart", "evening", "casual", "weekend"]
        : ["work", "smart", "casual", "evening", "weekend"];
  return order.map((id) => OCCASIONS.find((o) => o.id === id)!);
}

const COLOR_FAMILIES: Array<[string, RegExp]> = [
  ["white", /white|cream|ivory|ecru|bone|oat|vanilla/],
  ["black", /black|charcoal|graphite|onyx/],
  ["grey", /grey|gray|silver|pewter|slate/],
  ["brown", /brown|chocolate|espresso|cognac|camel|tan|beige|taupe|sand|nude/],
  ["navy", /navy|midnight/],
  ["denim", /denim|indigo/],
  ["blue", /blue|cobalt|azure|teal/],
  ["green", /green|sage|olive|khaki|emerald|mint/],
  ["red", /red|burgundy|wine|merlot|crimson|maroon/],
  ["pink", /pink|rose|blush|mauve|fuchsia/],
  ["purple", /purple|violet|lavender|lilac|plum/],
  ["yellow", /yellow|butter|mustard|gold|champagne/],
  ["orange", /orange|rust|terracotta|coral|peach/],
];

export const NEUTRAL_FAMILIES = new Set(["white", "black", "grey", "brown", "navy", "denim"]);
const HARMONIOUS_ACCENTS = new Set([
  "blue:brown",
  "blue:orange",
  "blue:green",
  "brown:green",
  "brown:orange",
  "brown:red",
  "green:yellow",
  "pink:red",
  "pink:purple",
  "purple:yellow",
]);

function text(item: Item): string {
  return `${item.name} ${item.brand ?? ""} ${item.color ?? ""}`;
}

const styleCache = new Map<string, Set<Style>>();

function styles(item: Item): Set<Style> {
  const value = text(item);
  const cached = styleCache.get(value);
  if (cached) return cached;
  if (styleCache.size > 2000) styleCache.clear();
  const result = new Set(
    (Object.entries(STYLE_WORDS) as Array<[Style, RegExp]>)
      .filter(([, pattern]) => pattern.test(value))
      .map(([style]) => style),
  );
  styleCache.set(value, result);
  return result;
}

export function colorFamily(color?: string): string | null {
  if (!color) return null;
  const normalized = color.toLowerCase();
  return COLOR_FAMILIES.find(([, pattern]) => pattern.test(normalized))?.[0] ?? normalized;
}

function pairCompatibility(a: Item, b: Item): number {
  let score = 0;

  // A wardrobe marked for opposite seasons can still layer, but is less likely
  // to form a coherent head-to-toe look.
  if (a.season === b.season) score += 2;
  else if (a.season === "Year-round" || b.season === "Year-round") score += 1;
  else score -= 2;

  const aColor = colorFamily(a.color);
  const bColor = colorFamily(b.color);
  if (aColor && bColor) {
    if (aColor === bColor) score += 4;
    else if (NEUTRAL_FAMILIES.has(aColor) || NEUTRAL_FAMILIES.has(bColor)) score += 2;
    else {
      const key = [aColor, bColor].sort().join(":");
      score += HARMONIOUS_ACCENTS.has(key) ? 2 : -3;
    }
  }

  const aStyles = styles(a);
  const bStyles = styles(b);
  if ([...aStyles].some((style) => bStyles.has(style))) score += 2;
  if (
    (aStyles.has("sporty") && (bStyles.has("polished") || bStyles.has("romantic"))) ||
    (bStyles.has("sporty") && (aStyles.has("polished") || aStyles.has("romantic")))
  ) {
    score -= 4;
  }

  return score;
}

function silhouetteCompatibility(a: Item, b: Item): number {
  const combined = `${a.name} ${b.name}`.toLowerCase();
  const looseCount = [a, b].filter((item) =>
    /oversized|wide|relaxed|slouch|boxy|maxi/.test(item.name.toLowerCase()),
  ).length;
  const fittedCount = [a, b].filter((item) =>
    /slim|fitted|skinny|mini|tailored|straight|crop/.test(item.name.toLowerCase()),
  ).length;
  if (looseCount === 1 && fittedCount === 1) return 3;
  if (looseCount === 2 && !/belt|waist/.test(combined)) return -2;
  return 0;
}

function layeringCompatibility(outer: Item, top: Item): number {
  const outerText = outer.name.toLowerCase();
  const topText = top.name.toLowerCase();
  const bulkyOuter = /puffer|shearling|oversized|faux fur|teddy/.test(outerText);
  const bulkyTop = /chunky|cable|oversized|hoodie|heavy/.test(topText);
  if (bulkyOuter && bulkyTop) return -3;
  if (/blazer|trench|coat|jacket/.test(outerText) && /shirt|blouse|tee|turtleneck|tank|camisole/.test(topText)) {
    return 3;
  }
  return 0;
}

/** Prefer pieces that match today's weather pack; keep Year-round as a soft yes. */
function seasonFit(item: Item, pack?: Season): number {
  if (!pack || pack === "Year-round") return 0;
  if (item.season === pack) return 3;
  if (item.season === "Year-round") return 1;
  return -4;
}

// ── What the user prefers ────────────────────────────────────────────────────

export interface ProfileLike {
  styleIdentities?: string[];
  colors?: string[];
  avoidColors?: string;
  boldness?: number;
  /** Style dial: 1 solids only, 2 some pattern (automatic), 3 loves pattern. */
  patternTolerance?: number;
  /** Style dial: -2 very relaxed to +2 very polished. */
  dressLevel?: number;
}

export interface LookPrefs {
  avoidFamilies: Set<string>;
  preferredFamilies: Set<string>;
  neutralsOnly: boolean;
  /** How many accent colours one look can carry before it is marked down. */
  accentLimit: number;
  /** Most patterned pieces one look can have. */
  patternLimit: number;
  patternPenalty: number;
  styleWeights: Partial<Record<Style, number>>;
  /** Added to an occasion's formality target: the dial plus what "too formal / too casual" taught. */
  formalityShift: number;
  /** Added to the warmth target for a weather pack; negative means lighter pieces. */
  warmthShift: Record<string, number>;
  /** Colour-family pair to a score penalty, from combinations called a clash. */
  clashPenalties: Map<string, number>;
}

const COLOR_GROUPS: Record<string, string[]> = {
  Neutrals: ["white", "grey", "brown", "black", "navy", "denim"],
  "Earth tones": ["brown", "orange", "green"],
  "Black & white": ["black", "white", "grey"],
  "Blush & rose": ["pink", "white"],
  "Deep jewel tones": ["purple", "green", "blue", "red"],
  "Navy & cobalt": ["navy", "blue", "denim"],
  "Warm reds": ["red", "orange", "pink"],
  "Olive & sage": ["green", "brown"],
};

const IDENTITY_STYLES: Record<string, Partial<Record<Style, number>>> = {
  "Classic & timeless": { polished: 2, sporty: -2 },
  "Romantic & feminine": { romantic: 3, polished: 1 },
  Minimalist: { polished: 1, casual: 1 },
  Bohemian: { relaxed: 3, romantic: 1 },
  "Editorial & bold": { polished: 1 },
  "Casual chic": { casual: 2, polished: 1 },
};

const NO_PREFS: LookPrefs = {
  avoidFamilies: new Set(),
  preferredFamilies: new Set(),
  neutralsOnly: false,
  accentLimit: 2,
  patternLimit: 1,
  patternPenalty: 0,
  styleWeights: {},
  formalityShift: 0,
  warmthShift: {},
  clashPenalties: new Map(),
};

/** Turns the style profile into numbers the engine can use. */
export function profilePrefs(profile?: ProfileLike | null, learned: LearnedAdjustments = NO_LEARNED): LookPrefs {
  if (!profile) return { ...NO_PREFS, ...learnedPrefs(learned, 0) };
  const avoidFamilies = new Set<string>();
  // Match whole words only, so "colored" is not read as the colour red.
  for (const token of (profile.avoidColors ?? "").toLowerCase().split(/[^a-z]+/).filter(Boolean)) {
    const word = token.replace(/s$/, "");
    for (const [family, pattern] of COLOR_FAMILIES) {
      if (new RegExp(`^(?:${pattern.source})$`).test(word)) avoidFamilies.add(family);
    }
  }
  const preferredFamilies = new Set<string>();
  for (const group of profile.colors ?? []) for (const family of COLOR_GROUPS[group] ?? []) preferredFamilies.add(family);

  const identities = profile.styleIdentities ?? [];
  const boldness = typeof profile.boldness === "number" ? profile.boldness : 3;
  let accentLimit = boldness <= 2 ? 1 : boldness >= 5 ? 3 : 2;
  const minimalist = identities.includes("Minimalist");
  const bold = identities.includes("Editorial & bold");
  if (minimalist) accentLimit = Math.min(accentLimit, 1);
  if (bold) accentLimit = Math.min(3, accentLimit + 1);

  const styleWeights: Partial<Record<Style, number>> = {};
  for (const identity of identities) {
    for (const [style, weight] of Object.entries(IDENTITY_STYLES[identity] ?? {}) as Array<[Style, number]>) {
      styleWeights[style] = (styleWeights[style] ?? 0) + weight;
    }
  }

  // The pattern dial is explicit, so it wins over what the style identities imply.
  // 2 is the automatic setting and keeps the identity-based behaviour.
  let patternLimit = bold || boldness >= 5 ? 2 : 1;
  let patternPenalty = minimalist ? 3 : 0;
  if (profile.patternTolerance === 1) {
    patternLimit = 0;
    patternPenalty = Math.max(patternPenalty, 3);
  } else if (profile.patternTolerance === 3) {
    patternLimit = 3;
    patternPenalty = 0;
  }
  const dressLevel = typeof profile.dressLevel === "number" ? Math.max(-2, Math.min(2, profile.dressLevel)) : 0;

  const learnedPart = learnedPrefs(learned, dressLevel * 0.4);
  return {
    avoidFamilies,
    preferredFamilies,
    neutralsOnly: (profile.colors ?? []).includes("I avoid colour"),
    accentLimit,
    patternLimit,
    patternPenalty: patternPenalty + Math.min(learned.busy, 2) * 1.5,
    styleWeights,
    ...learnedPart,
  };
}

/** What "Not for me" reasons add on top of the style profile. */
function learnedPrefs(
  learned: LearnedAdjustments,
  dialShift: number,
): Pick<LookPrefs, "formalityShift" | "warmthShift" | "clashPenalties"> {
  const clashPenalties = new Map<string, number>();
  for (const [key, count] of Object.entries(learned.clashes)) clashPenalties.set(key, Math.min(count, 2) * 4);
  return {
    formalityShift: Math.max(-1.6, Math.min(1.6, dialShift + learned.formality)),
    warmthShift: learned.warmth,
    clashPenalties,
  };
}

export interface LookOptions {
  prefs?: LookPrefs;
  signals?: LookSignals;
  /** Decides which occasions come first (by day of week). */
  now?: Date;
  /** Colour and brand taste, used when picking things to buy for a look. */
  taste?: TasteSignals;
}

interface ScoreContext {
  occasion: Occasion;
  pack?: Season;
  prefs: LookPrefs;
  signals: LookSignals;
}

// ── Scoring ──────────────────────────────────────────────────────────────────

function styleScore(item: Item, weights: Partial<Record<Style, number>>): number {
  let sum = 0;
  for (const style of styles(item)) sum += weights[style] ?? 0;
  return sum;
}

function itemScore(item: Item, ctx: ScoreContext): number {
  const family = colorFamily(item.color);
  let score =
    styleScore(item, ctx.occasion.styles) +
    styleScore(item, ctx.prefs.styleWeights) * 0.5 +
    seasonFit(item, ctx.pack) +
    (item.favorite ? 1.5 : 0) +
    (ctx.signals.items.get(item.id) ?? 0);
  if (family) {
    if (ctx.prefs.avoidFamilies.has(family)) score -= 8;
    if (ctx.prefs.preferredFamilies.has(family)) score += 1.5;
    if (ctx.prefs.neutralsOnly && !NEUTRAL_FAMILIES.has(family)) score -= 3;
  }
  return score;
}

/** The pieces whose formality, pattern and warmth define a look (not the accessory). */
function mainPieces(o: Pick<Outfit, "outer" | "top" | "bottom" | "shoes">): Item[] {
  return [o.outer, o.top, o.bottom, o.shoes].filter(Boolean) as Item[];
}

function averageOf(items: Item[], pick: (item: Item) => number): number {
  return items.length ? items.reduce((sum, item) => sum + pick(item), 0) / items.length : 0;
}

const WARMTH_TARGET: Record<Season, number | null> = { Warm: 1.8, Cold: 4, "Year-round": null };

function scoreLook(outfit: Outfit, ctx: ScoreContext): number {
  const pieces = lookPieceList(outfit);
  let score = pieces.reduce((sum, item) => sum + itemScore(item, ctx), 0);

  for (let i = 0; i < pieces.length; i += 1) {
    for (let j = i + 1; j < pieces.length; j += 1) {
      score += pairCompatibility(pieces[i], pieces[j]);
      score += ctx.signals.pairs.get(pairKey(pieces[i].id, pieces[j].id)) ?? 0;
    }
  }
  if (outfit.top && outfit.bottom) score += silhouetteCompatibility(outfit.top, outfit.bottom);
  if (outfit.outer && outfit.top) score += layeringCompatibility(outfit.outer, outfit.top);

  const accentFamilies = new Set(
    pieces
      .map((item) => colorFamily(item.color))
      .filter((family): family is string => Boolean(family) && !NEUTRAL_FAMILIES.has(family!)),
  );
  if (accentFamilies.size > ctx.prefs.accentLimit) score -= (accentFamilies.size - ctx.prefs.accentLimit) * 5;

  const main = mainPieces(outfit);
  const formalityTarget = ctx.occasion.formality + ctx.prefs.formalityShift;
  score -= Math.abs(averageOf(main, (i) => getAttributes(i).formality) - formalityTarget) * 3;
  // A top much dressier than the shoes reads as dressed-up sneakers (or dressed-down heels), so the
  // average above is not enough on its own to forgive it.
  if (outfit.top && outfit.shoes) {
    const topGap = getAttributes(outfit.top).formality - getAttributes(outfit.shoes).formality;
    if (topGap > 1) score -= (topGap - 1) * 3;
  }

  // A coat only earns its place when it is cold (otherwise every extra piece just adds pairing points).
  if (outfit.outer) score += ctx.pack === "Cold" ? 2 : -6;

  // Pieces in one look should suit the same temperature (no puffer over linen shorts).
  const warmths = main.map((i) => getAttributes(i).warmth);
  if (warmths.length > 1) score -= (Math.max(...warmths) - Math.min(...warmths)) * 1.5;

  const baseWarmth = ctx.pack ? WARMTH_TARGET[ctx.pack] : null;
  if (baseWarmth !== null && ctx.pack) {
    const warmthTarget = baseWarmth + (ctx.prefs.warmthShift[ctx.pack] ?? 0);
    score -= Math.abs(averageOf(main, (i) => getAttributes(i).warmth) - warmthTarget) * 0.8;
  }

  // Colour combinations the user called a clash.
  if (ctx.prefs.clashPenalties.size > 0) {
    const families = main.map((item) => colorFamily(item.color));
    for (let i = 0; i < families.length; i += 1) {
      for (let j = i + 1; j < families.length; j += 1) {
        const a = families[i];
        const b = families[j];
        if (a && b && a !== b) score -= ctx.prefs.clashPenalties.get(clashKey(a, b)) ?? 0;
      }
    }
  }

  if (ctx.prefs.patternPenalty) {
    score -= ctx.prefs.patternPenalty * main.filter((i) => getAttributes(i).pattern !== "solid").length;
  }
  return score;
}

// ── Rules a look must follow ─────────────────────────────────────────────────

/** Sporty pieces never share a look with dressy (polished or romantic) ones. */
function mixesSportyWithDressy(pieces: Item[]): boolean {
  let sporty = false;
  let dressy = false;
  for (const piece of pieces) {
    const s = styles(piece);
    if (s.has("sporty")) sporty = true;
    if (s.has("polished") || s.has("romantic")) dressy = true;
  }
  return sporty && dressy;
}

/** Pieces worn as a layer. A look with an outer layer never gets one of these as its top. */
const LAYER_NAME_RE = /\b(cardigans?|hoodies?|sweatshirts?|fleece|blazers?|jackets?|coats?|vests?|gilets?|overshirts?|shackets?|trench(?:es)?|parkas?|puffers?)\b/i;
const OPEN_SHOE_RE = /\b(sandals?|flip[- ]?flops?|slides?|espadrilles?)\b/i;
const HEAVY_SHOE_RE = /\b(boots?|booties|shearling|ugg)\b/i;

/** True when a look follows the pairing rules: no sporty with dressy, and no layer under an outer layer. */
export function lookIsCoherent(o: Outfit): boolean {
  if (mixesSportyWithDressy(lookPieceList(o))) return false;
  if (o.outer && o.top && LAYER_NAME_RE.test(o.top.name)) return false;
  return true;
}

/** How strict the pairing rules are. The builder relaxes them in steps only if nothing passes. */
interface Strictness {
  /** Biggest allowed formality gap between top, bottom and shoes. */
  formalityGap: number;
  patterns: number;
  weather: boolean;
}

function strictnessLevels(prefs: LookPrefs): Strictness[] {
  return [
    { formalityGap: 1.5, patterns: prefs.patternLimit, weather: true },
    { formalityGap: 2.5, patterns: prefs.patternLimit, weather: true },
    { formalityGap: Infinity, patterns: Infinity, weather: false },
  ];
}

function followsRules(o: Outfit, ctx: ScoreContext, level: Strictness): boolean {
  if (!lookIsCoherent(o)) return false;
  const core = [o.top, o.bottom, o.shoes].filter(Boolean) as Item[];
  if (core.length > 1) {
    const formalities = core.map((i) => getAttributes(i).formality);
    if (Math.max(...formalities) - Math.min(...formalities) > level.formalityGap) return false;
  }
  const patterned = [o.top, o.bottom, o.outer].filter((i) => i && getAttributes(i).pattern !== "solid").length;
  if (patterned > level.patterns) return false;
  if (level.weather && o.outer && ctx.pack !== "Cold") {
    // Outside cold weather, a coat must not be much heavier than what is under it (no trench over shorts).
    const inner = core.map((i) => getAttributes(i).warmth);
    if (inner.length && getAttributes(o.outer).warmth - averageOf(core, (i) => getAttributes(i).warmth) > 1) return false;
  }
  if (level.weather && ctx.pack) {
    if (ctx.pack === "Cold" && o.shoes && OPEN_SHOE_RE.test(o.shoes.name)) return false;
    if (ctx.pack === "Warm") {
      if (o.shoes && HEAVY_SHOE_RE.test(o.shoes.name)) return false;
      if ([o.top, o.bottom].some((i) => i && getAttributes(i).warmth >= 4)) return false;
    }
  }
  return true;
}

// ── Building looks ───────────────────────────────────────────────────────────

/** Pieces per slot that are worth combining, judged on their own (keeps the search small). */
const SHORTLIST = { top: 8, bottom: 4, shoes: 4, outer: 5, accessory: 5 } as const;
/** Each reuse of a piece in an earlier look costs this many points, so looks vary. */
const REUSE_PENALTY = 5;
/** How many clearly different looks a reshuffle can choose between for each occasion. */
const RESHUFFLE_POOL = 6;

function shortlist(items: Item[], size: number, ctx: ScoreContext): Item[] {
  return items
    .map((item) => ({ item, score: itemScore(item, ctx) }))
    .sort((x, y) => y.score - x.score)
    .slice(0, size)
    .map((x) => x.item);
}

function lookKey(o: Outfit): string {
  return [o.outer, o.top, o.bottom, o.shoes, o.accessory].map((i) => i?.id ?? "-").join("|");
}

/** The clothes themselves: two looks with the same top and bottom read as the same look. */
function lookCoreKey(o: Outfit): string {
  return `${o.top?.id ?? "-"}|${o.bottom?.id ?? "-"}`;
}

/** Keys that identify a look, for remembering which looks the user has already seen. */
export function lookKeys(o: Outfit): string[] {
  return [`full:${lookKey(o)}`, `core:${lookCoreKey(o)}`];
}

/** Repeatable pseudo-random index, so a given reshuffle number always gives the same result. */
function pickIndex(seedNum: number, slot: number, size: number): number {
  if (seedNum === 0 || size <= 1) return 0; // first view shows the best look for each occasion
  let h = (Math.imul(seedNum, 2654435761) + Math.imul(slot + 1, 40503)) >>> 0;
  h ^= h >>> 15;
  h = Math.imul(h, 2246822519) >>> 0;
  h ^= h >>> 13;
  return (h >>> 0) % size;
}

function lookPieceList(o: Pick<Outfit, "outer" | "top" | "bottom" | "shoes" | "accessory">): Item[] {
  return [o.outer, o.top, o.bottom, o.shoes, o.accessory].filter(Boolean) as Item[];
}

/**
 * Build the lookbook: one look per occasion (workday, dinner out, weekend...), ordered by
 * what suits today. A look is a top (or a dress on its own), bottoms, shoes, and optional
 * outerwear and an accessory. Whole looks are compared at once, and each is held to the
 * pairing rules (no sporty with dressy, one layer at a time, similar formality, at most one
 * pattern, weather-appropriate). Pieces are spread across looks, and a reshuffle rotates
 * through clearly different options and skips looks already shown (`avoid`).
 *
 * When `pack` is known from outdoor weather:
 * - Warm (≥ ~72°F): skip jackets/coats and heavy pieces, prefer warm-season pieces
 * - Cold (≤ ~54°F): prefer cold-season pieces, keep outerwear, no open shoes
 */
export function buildOutfits(
  items: Item[],
  seedNum = 0,
  pack?: Season,
  avoid?: ReadonlySet<string>,
  options: LookOptions = {},
): Outfit[] {
  if (items.length === 0) return [];
  const prefs = options.prefs ?? NO_PREFS;
  const signals = options.signals ?? EMPTY_SIGNALS;

  // Colours the user avoids are left out entirely, unless that would leave a slot with nothing.
  const usable = (list: Item[]): Item[] => {
    const kept = list.filter((i) => {
      const family = colorFamily(i.color);
      return !(family && prefs.avoidFamilies.has(family));
    });
    return kept.length > 0 ? kept : list;
  };
  const by = (...categories: Item["category"][]) =>
    usable(items.filter((item) => categories.includes(item.category)));
  const tops = by("Tops", "Sweaters");
  const dresses = by("Dresses");
  const bottoms = by("Bottoms");
  const shoes = by("Shoes");
  // At 74°F a jacket is wrong — only layer when it's not a warm pack.
  const outers = pack === "Warm" ? [] : by("Outerwear");
  const accessories = by("Accessories");

  if (tops.length + dresses.length + bottoms.length === 0) return [];

  const levels = strictnessLevels(prefs);

  const usedCount = new Map<string, number>();
  const seenFull = new Set<string>();
  const seenCore = new Set<string>();
  const looks: Outfit[] = [];

  occasionOrder(options.now).forEach((occasion, slot) => {
    const ctx: ScoreContext = { occasion, pack, prefs, signals };

    const topOptions: Array<Item | undefined> = [
      ...shortlist(tops, SHORTLIST.top, ctx),
      ...shortlist(dresses, SHORTLIST.top, ctx),
    ];
    if (topOptions.length === 0) topOptions.push(undefined);
    const bottomOptions: Array<Item | undefined> = bottoms.length
      ? shortlist(bottoms, SHORTLIST.bottom, ctx)
      : [undefined];
    const shoeOptions: Array<Item | undefined> = shoes.length ? shortlist(shoes, SHORTLIST.shoes, ctx) : [undefined];
    const outerOptions: Array<Item | undefined> = outers.length
      ? [...shortlist(outers, SHORTLIST.outer, ctx), undefined]
      : [undefined];
    const accessoryOptions: Array<Item | undefined> = accessories.length
      ? [...shortlist(accessories, SHORTLIST.accessory, ctx), undefined]
      : [undefined];

    // Build every combination once, then keep those that pass the strictest rules possible.
    const combos: Outfit[] = [];
    for (const top of topOptions) {
      // A dress is worn on its own, so it takes no bottoms.
      const bottomChoices = top?.category === "Dresses" ? [undefined] : bottomOptions;
      for (const bottom of bottomChoices) {
        for (const shoe of shoeOptions) {
          for (const outer of outerOptions) {
            for (const accessory of accessoryOptions) {
              combos.push({ title: occasion.title, vibe: occasion.vibe, occasion: occasion.id, top, bottom, shoes: shoe, outer, accessory });
            }
          }
        }
      }
    }
    let passing: Outfit[] = [];
    for (const level of levels) {
      passing = combos.filter((o) => followsRules(o, ctx, level));
      if (passing.length > 0) break;
    }
    // Sporty-with-dressy and double layers are never allowed, even in the last step.
    passing = passing.filter(lookIsCoherent);
    if (passing.length === 0) return;

    const withReuse = passing.map((outfit) => {
      const reuse = lookPieceList(outfit).reduce((sum, item) => sum + (usedCount.get(item.id) ?? 0), 0);
      return { outfit, adjusted: scoreLook(outfit, ctx) - reuse * REUSE_PENALTY };
    });

    // Prefer a look made of new clothes, then a new look, then (once everything has been
    // shown) anything not already on screen.
    const tiers: Array<(c: { outfit: Outfit }) => boolean> = [
      (c) => !seenCore.has(lookCoreKey(c.outfit)) && !avoid?.has(`core:${lookCoreKey(c.outfit)}`),
      (c) => !seenFull.has(lookKey(c.outfit)) && !avoid?.has(`full:${lookKey(c.outfit)}`),
      (c) => !seenFull.has(lookKey(c.outfit)),
    ];
    let ranked: typeof withReuse = [];
    for (const tier of tiers) {
      ranked = withReuse.filter(tier).sort((x, y) => y.adjusted - x.adjusted);
      if (ranked.length > 0) break;
    }
    if (ranked.length === 0) return;

    // The pool holds the best looks that differ in their clothes, not just an accessory.
    const pool: typeof ranked = [];
    const poolCores = new Set<string>();
    for (const c of ranked) {
      const core = lookCoreKey(c.outfit);
      if (poolCores.has(core)) continue;
      poolCores.add(core);
      pool.push(c);
      if (pool.length >= RESHUFFLE_POOL) break;
    }
    const pick = { ...pool[pickIndex(seedNum, slot, pool.length)].outfit };
    pick.formality = Math.round(averageOf(mainPieces(pick), (i) => getAttributes(i).formality) * 10) / 10;
    seenFull.add(lookKey(pick));
    seenCore.add(lookCoreKey(pick));
    for (const item of lookPieceList(pick)) usedCount.set(item.id, (usedCount.get(item.id) ?? 0) + 1);
    looks.push(pick);
  });

  return looks;
}

/**
 * A wider set of valid, different looks across every occasion, ignoring today's weather.
 * Used to give the AI stylist real options to choose from, so it picks and explains rather
 * than inventing combinations that break the rules.
 */
export function proposeLooks(items: Item[], options: LookOptions & { count?: number } = {}): Outfit[] {
  const count = options.count ?? 12;
  const out: Outfit[] = [];
  const cores = new Set<string>();
  const seenKeys = new Set<string>();
  for (let seed = 0; seed < 4 && out.length < count; seed += 1) {
    for (const look of buildOutfits(items, seed, undefined, seenKeys, options)) {
      for (const key of lookKeys(look)) seenKeys.add(key);
      const core = lookCoreKey(look);
      if (cores.has(core)) continue;
      cores.add(core);
      out.push(look);
    }
  }
  return out.slice(0, count);
}

export interface CompleteOptions extends LookOptions {
  pack?: Season;
  /** Which part of the day, which sets how dressy the look should be when nothing is pinned. */
  part?: "day" | "evening";
  /** Which occasion to aim for (an OCCASIONS id). Defaults to smart casual by day, dinner out in the evening. */
  occasion?: string;
  /** Pieces that must not be picked (already used elsewhere that day). */
  exclude?: ReadonlySet<string>;
  /** How often each piece was used on earlier days, so the days vary. */
  reuse?: ReadonlyMap<string, number>;
  /** Add an outer layer if there is one to add (rain or cold). */
  wantOuter?: boolean;
}

/**
 * Fills the gaps in a look around pieces the user has already chosen. The pinned pieces stay as
 * they are; the rest come from `pool` under the same rules as every other look: no sporty with
 * dressy, one layer at a time, similar dressiness (matched to the pinned pieces, so sneakers get
 * a casual top, not a dress shirt), one pattern, and weather-appropriate pieces.
 */
export function completeLook(
  fixed: Pick<Outfit, "outer" | "top" | "bottom" | "shoes" | "accessory">,
  pool: Item[],
  options: CompleteOptions = {},
): Outfit {
  const prefs = options.prefs ?? NO_PREFS;
  const signals = options.signals ?? EMPTY_SIGNALS;
  const base =
    OCCASIONS.find((o) => o.id === options.occasion) ??
    OCCASIONS.find((o) => o.id === (options.part === "evening" ? "evening" : "smart"))!;
  const fixedMain = mainPieces(fixed);
  // With pieces pinned, aim for their level of dressiness rather than a fixed target.
  const occasion: Occasion = fixedMain.length
    ? { ...base, formality: averageOf(fixedMain, (i) => getAttributes(i).formality) }
    : base;
  const ctx: ScoreContext = { occasion, pack: options.pack, prefs, signals };
  const empty: Outfit = { title: occasion.title, vibe: occasion.vibe, occasion: occasion.id, ...fixed };

  const free = pool.filter((i) => !options.exclude?.has(i.id));
  const usable = (list: Item[]): Item[] => {
    const kept = list.filter((i) => {
      const family = colorFamily(i.color);
      return !(family && prefs.avoidFamilies.has(family));
    });
    return kept.length > 0 ? kept : list;
  };
  const by = (...categories: Item["category"][]) => usable(free.filter((i) => categories.includes(i.category)));
  const orNone = (list: Item[], size: number): Array<Item | undefined> =>
    list.length ? shortlist(list, size, ctx) : [undefined];

  // A layer is added when it is wet or cold, or for the evening unless it is warm. Otherwise not.
  const allowOuter = Boolean(options.wantOuter) || (options.part === "evening" && options.pack !== "Warm");
  const outers = allowOuter ? by("Outerwear") : [];

  const topOptions: Array<Item | undefined> = fixed.top
    ? [fixed.top]
    : [
        ...shortlist(by("Tops", "Sweaters"), 6, ctx),
        // A dress needs no bottoms, so it is only offered when no bottoms are pinned.
        ...(fixed.bottom ? [] : shortlist(by("Dresses"), 3, ctx)),
      ];
  if (topOptions.length === 0) topOptions.push(undefined);
  const bottomOptions = fixed.bottom ? [fixed.bottom] : orNone(by("Bottoms"), 4);
  const shoeOptions = fixed.shoes ? [fixed.shoes] : orNone(by("Shoes"), 4);
  const outerOptions: Array<Item | undefined> = fixed.outer
    ? [fixed.outer]
    : outers.length
      ? [...shortlist(outers, 4, ctx), ...(options.wantOuter ? [] : [undefined])]
      : [undefined];
  const accessoryOptions: Array<Item | undefined> = fixed.accessory
    ? [fixed.accessory]
    : by("Accessories").length
      ? [...shortlist(by("Accessories"), 4, ctx), undefined]
      : [undefined];

  const combos: Outfit[] = [];
  for (const top of topOptions) {
    const bottoms = top?.category === "Dresses" && !fixed.bottom ? [undefined] : bottomOptions;
    for (const bottom of bottoms) {
      for (const shoes of shoeOptions) {
        for (const outer of outerOptions) {
          for (const accessory of accessoryOptions) {
            combos.push({ ...empty, top, bottom, shoes, outer, accessory });
          }
        }
      }
    }
  }
  let passing: Outfit[] = [];
  for (const level of strictnessLevels(prefs)) {
    passing = combos.filter((o) => followsRules(o, ctx, level));
    if (passing.length > 0) break;
  }
  passing = passing.filter(lookIsCoherent);
  // Pinned pieces that clash on their own leave nothing to build on: keep them exactly as chosen.
  if (passing.length === 0) return empty;

  let best = passing[0];
  let bestScore = -Infinity;
  for (const outfit of passing) {
    const reuse = lookPieceList(outfit).reduce((sum, item) => sum + (options.reuse?.get(item.id) ?? 0), 0);
    const total = scoreLook(outfit, ctx) - reuse * REUSE_PENALTY;
    if (total > bestScore) {
      best = outfit;
      bestScore = total;
    }
  }
  return {
    ...best,
    formality: Math.round(averageOf(mainPieces(best), (i) => getAttributes(i).formality) * 10) / 10,
  };
}

const NEUTRALS = [
  "white", "cream", "ivory", "ecru", "off-white", "bone",
  "black", "charcoal", "grey", "gray", "graphite",
  "beige", "tan", "camel", "sand", "stone", "taupe", "nude", "butter",
  "brown", "chocolate", "cognac", "espresso", "mocha",
  "navy", "denim", "indigo",
  "sage", "olive", "khaki",
];

function isNeutral(color?: string): boolean {
  if (!color) return true;
  const c = color.toLowerCase();
  return NEUTRALS.some((n) => c.includes(n));
}

function dominantAccent(items: Item[]): { color: string; item: Item } | null {
  for (const it of items) {
    if (it.color && !isNeutral(it.color)) {
      return { color: it.color.toLowerCase(), item: it };
    }
  }
  return null;
}

function roleLabel(item: Item): string {
  switch (item.category) {
    case "Accessories": return item.name.toLowerCase().includes("bag") ? "bag"
      : item.name.toLowerCase().includes("hat") ? "hat"
      : "accessory";
    case "Shoes": return "shoe";
    case "Outerwear": return "layer";
    case "Tops": return "top";
    case "Sweaters": return "knit";
    case "Bottoms": return "bottom";
    case "Dresses": return "dress";
  }
}

// ── Explaining a look ────────────────────────────────────────────────────────

const OCCASION_PHRASE: Record<string, string> = {
  work: "a day at work",
  smart: "smart-casual plans",
  evening: "an evening out",
  casual: "coffee and errands",
  weekend: "a relaxed weekend",
};

export function polishLabel(formality: number): string {
  if (formality < 1.8) return "relaxed";
  if (formality < 2.6) return "casual";
  if (formality < 3.4) return "smart-casual";
  if (formality < 4.3) return "dressy";
  return "formal";
}

function joinWords(words: string[]): string {
  if (words.length <= 1) return words.join("");
  return `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
}

const PATTERN_WORD = { stripe: "striped", check: "checked", floral: "floral", print: "printed" } as const;

/**
 * A short, plain-language reason these pieces were put together, built from the facts the
 * engine used: how dressy the pieces are, the colour story, the weather, and what the user
 * has liked or worn before. Reads the pieces themselves, so it stays true after a remix.
 */
export function explainLook(
  o: Outfit,
  ctx: { pack?: Season; signals?: LookSignals; prefs?: LookPrefs } = {},
): string {
  const pieces = lookPieceList(o);
  if (pieces.length < 2) return "Add a piece or two to complete this look.";
  const main = mainPieces(o);
  const sentences: string[] = [];

  // 1. Dressiness, matched to the occasion.
  const level = polishLabel(averageOf(main, (i) => getAttributes(i).formality));
  const phrase = o.occasion ? OCCASION_PHRASE[o.occasion] : undefined;
  const core = [o.top, o.bottom, o.shoes].filter(Boolean) as Item[];
  const formalities = core.map((i) => getAttributes(i).formality);
  const matched = formalities.length < 2 || Math.max(...formalities) - Math.min(...formalities) <= 1.5;
  sentences.push(
    matched
      ? `The pieces sit at a similar ${level} level of polish${phrase ? `, which suits ${phrase}` : ""}.`
      : `A ${level} mix${phrase ? ` that still suits ${phrase}` : ""}.`,
  );

  // 2. Colour story.
  // Metallics (gold earrings, a silver buckle) read as neutral, not as a colour moment.
  const accents = pieces.filter((p) => {
    const family = colorFamily(p.color);
    return family && !NEUTRAL_FAMILIES.has(family) && !/gold|silver|bronze|metallic|copper/i.test(p.color ?? "");
  });
  const accentFamilies = [...new Set(accents.map((p) => colorFamily(p.color)!))];
  let hasColourSentence = true;
  if (accentFamilies.length === 0) {
    const names = [...new Set(pieces.map((p) => p.color?.toLowerCase().trim()).filter(Boolean) as string[])].slice(0, 3);
    sentences.push(
      names.length
        ? `A neutral palette of ${joinWords(names)}, so every piece goes with the others.`
        : "A neutral palette, so every piece goes with the others.",
    );
  } else if (accentFamilies.length === 1) {
    const hero = accents[0];
    sentences.push(
      `The ${hero.color?.toLowerCase()} ${roleLabel(hero)} is the one colour moment, and the neutrals around it keep the look calm.`,
    );
  } else if (accentFamilies.length === 2 && HARMONIOUS_ACCENTS.has([...accentFamilies].sort().join(":"))) {
    sentences.push(
      `${accents[0].color?.toLowerCase()} and ${accents.find((a) => colorFamily(a.color) !== accentFamilies[0])?.color?.toLowerCase()} are a harmonious pair, tied together by the quieter pieces.`,
    );
  } else {
    hasColourSentence = false;
  }

  // 3. Extra reasons, most personal first. Only as many as fit.
  const extras: string[] = [];
  const signals = ctx.signals;
  if (signals) {
    let together = false;
    for (let i = 0; i < pieces.length; i += 1) {
      for (let j = i + 1; j < pieces.length; j += 1) {
        if ((signals.pairs.get(pairKey(pieces[i].id, pieces[j].id)) ?? 0) >= 3) together = true;
      }
    }
    if (together) extras.push("You have hearted or worn some of these pieces together before.");
  }
  if (ctx.pack === "Cold") {
    extras.push(
      o.outer
        ? `The ${o.outer.name.toLowerCase()} adds the warmth the cold calls for.`
        : "Heavier pieces for the cold.",
    );
  } else if (ctx.pack === "Warm") {
    extras.push("Light pieces and no heavy layers for the warm weather.");
  } else if (o.outer) {
    extras.push(`The ${o.outer.name.toLowerCase()} adds a layer without weighing the look down.`);
  }
  const patterned = main.find((i) => getAttributes(i).pattern !== "solid");
  if (patterned) {
    const word = PATTERN_WORD[getAttributes(patterned).pattern as keyof typeof PATTERN_WORD];
    if (word) extras.push(`The ${word} ${roleLabel(patterned)} is the only pattern, so nothing competes with it.`);
  }
  const preferred = ctx.prefs?.preferredFamilies;
  const favouriteColour = preferred
    ? accents.find((p) => preferred.has(colorFamily(p.color) ?? ""))
    : undefined;
  if (favouriteColour) extras.push(`${favouriteColour.color} is one of your favourite colours.`);
  if (signals) {
    const resting = pieces.find((p) => (signals.items.get(p.id) ?? 0) >= 1.5);
    if (resting) extras.push(`The ${resting.name.toLowerCase()} has not had much wear lately.`);
  }
  const limit = hasColourSentence ? 3 : 4;
  for (const extra of extras) {
    if (sentences.length >= limit) break;
    sentences.push(extra);
  }
  return sentences.join(" ");
}

// ── Fitting something to buy to a look ───────────────────────────────────────

export interface ShopFit {
  /** Higher is a better match; strongly negative means it breaks a pairing rule. */
  score: number;
  /** Short reasons, most useful first, for showing under the product. */
  reasons: string[];
}

export interface FitContext {
  pack?: Season;
  prefs?: LookPrefs;
  taste?: TasteSignals;
}

type Slot = "top" | "bottom" | "shoes" | "outer" | "accessory";
const SLOT_OF: Record<Item["category"], Slot> = {
  Tops: "top",
  Sweaters: "top",
  Dresses: "top",
  Bottoms: "bottom",
  Shoes: "shoes",
  Outerwear: "outer",
  Accessories: "accessory",
};
const SLOT_WORD: Record<Slot, string> = {
  top: "top",
  bottom: "bottoms",
  shoes: "shoes",
  outer: "outer layer",
  accessory: "accessory",
};

/**
 * How well a candidate piece (something to buy) goes with a look. It uses the same ratings and
 * rules as the looks themselves: no sporty with dressy, one layer at a time, similar
 * dressiness, matching warmth, one pattern at most, the colour story, the style profile, and
 * what the user has hearted or worn.
 */
export function fitForLook(
  look: Pick<Outfit, "outer" | "top" | "bottom" | "shoes" | "accessory">,
  candidate: Item,
  ctx: FitContext = {},
): ShopFit {
  const pieces = lookPieceList(look);
  if (pieces.length === 0) return { score: 0, reasons: [] };
  const attrs = getAttributes(candidate);
  const main = mainPieces(look);
  const isAccessory = candidate.category === "Accessories";
  const reasons: string[] = [];
  let score = 0;

  // Rules a look must follow, applied to the look with this piece added.
  if (mixesSportyWithDressy([...pieces, candidate])) score -= 10;
  const isTopLike = candidate.category === "Tops" || candidate.category === "Sweaters";
  if (candidate.category === "Outerwear" && look.outer) score -= 8;
  if (look.outer && isTopLike && LAYER_NAME_RE.test(candidate.name)) score -= 8;
  if (candidate.category === "Dresses" && (look.top || look.bottom)) score -= 6;
  if (look.top?.category === "Dresses" && (isTopLike || candidate.category === "Bottoms")) score -= 6;

  // The looks' weather rules for shoes apply to things to buy as well.
  if (ctx.pack === "Warm" && candidate.category === "Shoes" && HEAVY_SHOE_RE.test(candidate.name)) score -= 6;
  if (ctx.pack === "Cold" && candidate.category === "Shoes" && OPEN_SHOE_RE.test(candidate.name)) score -= 6;
  if (ctx.pack === "Warm" && candidate.category === "Outerwear") score -= 6;

  const slot = SLOT_OF[candidate.category];
  if (!pieces.some((p) => SLOT_OF[p.category] === slot)) reasons.push(`Fills the missing ${SLOT_WORD[slot]}`);

  // Colour story with the pieces already there.
  const colour = averageOf(pieces, (p) => pairCompatibility(candidate, p));
  score += colour;
  if (colour >= 5.5) reasons.push("Pairs with this palette");

  // Dressiness and warmth (not meaningful for jewellery and bags).
  if (!isAccessory && main.length > 0) {
    const lookFormality = averageOf(main, (i) => getAttributes(i).formality);
    const gap = Math.abs(attrs.formality - lookFormality);
    score -= gap * 3;
    if (gap <= 0.75) reasons.push(`Right level of polish (${polishLabel(lookFormality)})`);

    const target = ctx.pack ? WARMTH_TARGET[ctx.pack] : null;
    const reference =
      target !== null && ctx.pack
        ? target + (ctx.prefs?.warmthShift[ctx.pack] ?? 0)
        : averageOf(main, (i) => getAttributes(i).warmth);
    score -= Math.abs(attrs.warmth - reference) * 0.8;
    if (ctx.pack === "Cold" && attrs.warmth >= 3.5) reasons.push("Warm enough for the cold");
    if (ctx.pack === "Warm" && attrs.warmth <= 2.5) reasons.push("Light for the warm weather");
  }

  // One pattern per look.
  const lookPatterned = main.some((i) => getAttributes(i).pattern !== "solid");
  if (lookPatterned) {
    if (attrs.pattern !== "solid") score -= 5;
    else reasons.push("Plain, so the pattern leads");
  }

  // The user's profile and history.
  const family = colorFamily(candidate.color);
  if (family) {
    const neutral = NEUTRAL_FAMILIES.has(family);
    if (ctx.prefs?.avoidFamilies.has(family)) score -= 8;
    if (ctx.prefs?.neutralsOnly && !neutral) score -= 3;
    if (ctx.prefs?.preferredFamilies.has(family) && !neutral) {
      score += 1.5;
      reasons.push("In a colour you love");
    }
  }
  const colourTaste = family ? (ctx.taste?.colors.get(family) ?? 0) : 0;
  const brandTaste = candidate.brand ? (ctx.taste?.brands.get(candidate.brand.toLowerCase()) ?? 0) : 0;
  score += colourTaste + brandTaste;
  if (colourTaste >= 2 || brandTaste >= 2) reasons.push("Close to pieces you have liked");

  return { score, reasons };
}

export function stylingRationale(o: Outfit): string {
  const pieces = [o.outer, o.top, o.bottom, o.shoes, o.accessory].filter(Boolean) as Item[];
  if (pieces.length < 2) return "Add a piece or two — the look isn't complete yet.";

  const accents = pieces.filter((p) => p.color && !isNeutral(p.color));
  const uniqueAccentColors = new Set(
    accents.map((item) => colorFamily(item.color)).filter(Boolean),
  );

  // Conflict: too many competing colors
  if (uniqueAccentColors.size >= 3) {
    return "Three colors are pulling in different directions — try swapping one piece for a neutral to let the others breathe.";
  }

  // Conflict: two statement accents
  if (uniqueAccentColors.size === 2) {
    const [a, b] = accents.slice(0, 2);
    const harmonyKey = [colorFamily(a.color), colorFamily(b.color)]
      .filter(Boolean)
      .sort()
      .join(":");
    if (HARMONIOUS_ACCENTS.has(harmonyKey)) {
      return `The ${a.color?.toLowerCase()} ${roleLabel(a)} and ${b.color?.toLowerCase()} ${roleLabel(b)} give the look a deliberate color conversation, while the quieter pieces hold it together.`;
    }
    return `The ${a.color?.toLowerCase()} ${roleLabel(a)} and the ${b.color?.toLowerCase()} ${roleLabel(b)} are fighting for attention — consider swapping one for something quieter.`;
  }

  // One accent — the hero move
  if (uniqueAccentColors.size === 1) {
    const hero = dominantAccent(pieces)!;
    return `Neutrals doing the structural work, with the ${hero.color} ${roleLabel(hero.item)} as the single point of interest. That's why it reads intentional.`;
  }

  // All neutrals — proportion / texture story
  const names = pieces.map((p) => p.name.toLowerCase()).join(" ");
  const hasOversized = /oversized|wide|maxi|relaxed|slouch/.test(names);
  const hasSlim = /slim|fitted|skinny|mini|tailored|straight/.test(names);
  if (hasOversized && hasSlim) {
    return "The oversized silhouette earns the slimmer counterpoint. Proportion is doing all the work here.";
  }
  return `${pieces.length} pieces, one quiet color story — texture and proportion carry the look.`;
}


// What a piece is like beyond its name: how dressy, how warm, how patterned, how it fits.
// The recommendation engine scores with these. They come from the AI when it has seen the
// piece, and from simple word rules otherwise, so every item always has some.
import type { Item } from "./store";

export type Pattern = "solid" | "stripe" | "check" | "floral" | "print";
export type Fit = "fitted" | "regular" | "loose";

export interface ItemAttributes {
  /** 1 loungewear or athletic, 2 casual, 3 smart casual, 4 dressy, 5 formal. */
  formality: number;
  pattern: Pattern;
  material?: string;
  /** 1 very light summer piece, 3 mid-weight, 5 heavy winter piece. */
  warmth: number;
  fit: Fit;
  source: "ai" | "rules";
}

/** Shared by every AI prompt that asks for attributes, so the scales mean the same thing. */
export const ATTRIBUTE_PROMPT = `- "formality": number 1-5 (1 = loungewear or athletic, 2 = casual, 3 = smart casual, 4 = dressy, 5 = formal)
- "pattern": one of: solid, stripe, check, floral, print
- "material": the main fabric in one or two words (for example "cotton" or "wool knit"), or null
- "warmth": number 1-5 (1 = very light summer piece, 3 = mid-weight, 5 = heavy winter piece)
- "fit": one of: fitted, regular, loose`;

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const roundHalf = (n: number) => Math.round(n * 2) / 2;

// A button-down on its own is smart casual, not formal: only a dress shirt or poplin one is.
const FORMAL_RE =
  /\b(blazers?|tailor(?:ed|ing)?|trousers?|slacks|blouses?|silk|satin|velvet|loafers?|heels?|pumps?|stilettos?|oxfords?|brogues?|gowns?|cocktail|evening|structured|pearl|pencil|dress shirt|poplin|midi|pleated|wrap)\b/i;
const CASUAL_RE =
  /\b(tees?|t-shirts?|tshirts?|jeans?|denim|hoodies?|sweatshirts?|sneakers?|canvas|cargos?|joggers?|sweatpants|shorts|flip[- ]?flops?|tanks?|graphic|distressed|baseball|puffers?|parkas?|anoraks?|windbreakers?|fleece|bombers?)\b/i;
const ATHLETIC_RE =
  /\b(leggings?|running|trainers?|athletic|sports?|sporty|track|performance|gym|yoga|workout|activewear)\b/i;

const STRIPE_RE = /\b(stripe[sd]?|striped|pinstripe[sd]?)\b/i;
const CHECK_RE = /\b(check(?:ed)?|plaid|gingham|tartan|houndstooth)\b/i;
const FLORAL_RE = /\b(floral|flowers?)\b/i;
const PRINT_RE =
  /\b(print(?:ed)?|polka|dots?|leopard|animal|paisley|tie[- ]dye|camo|geometric|abstract|graphic)\b/i;

const WARM_RE =
  /\b(wool|cashmere|fleece|puffer|shearling|down|thermal|knit|sweaters?|turtlenecks?|corduroy|flannel|boots?|parkas?|coats?)\b/i;
const LIGHT_RE =
  /\b(linen|tanks?|camis?|camisoles?|sandals?|shorts|sundress|crop|sleeveless|mesh|chiffon|swim|bikini|slides?|espadrilles?)\b/i;

const LOOSE_RE = /\b(oversized|wide|relaxed|slouch(?:y)?|boxy|baggy|maxi|flowy)\b/i;
const FITTED_RE = /\b(slim|fitted|skinny|bodycon|tailored|crop(?:ped)?|mini)\b/i;

/**
 * Garments with a settled place on the scale. The name alone decides these, so a joggers
 * tag can never read as dressy because of another word in the title.
 */
const KNOWN_FORMALITY: Array<{ re: RegExp; formality: number }> = [
  { re: /\b(joggers?|sweatpants?|track pants|lounge pants)\b/i, formality: 1 },
  { re: /\b(jeans?|denim (pants|trousers|shorts|skirt))\b/i, formality: 2 },
  { re: /\bchelsea\b/i, formality: 3 },
];

const BASE_FORMALITY: Record<Item["category"], number> = {
  Tops: 2.5,
  Sweaters: 2.5,
  Bottoms: 2.5,
  Dresses: 3.2,
  Shoes: 2.7,
  Outerwear: 3,
  Accessories: 3,
};

const BASE_WARMTH = { Warm: 2, Cold: 4, "Year-round": 3 } as const;

const derivedCache = new Map<string, ItemAttributes>();

/** A reasonable guess from the item's name, category and season. Used until the AI has seen it. */
export function deriveAttributes(item: Item): ItemAttributes {
  const text = `${item.name} ${item.brand ?? ""}`;
  const key = `${item.category}|${item.season}|${text}`;
  const cached = derivedCache.get(key);
  if (cached) return cached;
  if (derivedCache.size > 2000) derivedCache.clear();

  const pattern: Pattern = STRIPE_RE.test(text)
    ? "stripe"
    : CHECK_RE.test(text)
      ? "check"
      : FLORAL_RE.test(text)
        ? "floral"
        : PRINT_RE.test(text)
          ? "print"
          : "solid";

  let formality = BASE_FORMALITY[item.category] ?? 2.5;
  const known = KNOWN_FORMALITY.find((k) => k.re.test(text));
  if (known) {
    formality = known.formality;
  } else {
    const formalHits = (text.match(new RegExp(FORMAL_RE.source, "gi")) ?? []).length;
    const casualHits = (text.match(new RegExp(CASUAL_RE.source, "gi")) ?? []).length;
    formality += Math.min(formalHits, 2) * 0.8 - Math.min(casualHits, 2) * 0.8;
  }
  // A printed top reads a little more casual than the same cut in a solid.
  if (item.category === "Tops" && pattern !== "solid") formality -= 0.3;
  if (ATHLETIC_RE.test(text)) formality = 1;

  let warmth: number = BASE_WARMTH[item.season] ?? 3;
  warmth += Math.min((text.match(new RegExp(WARM_RE.source, "gi")) ?? []).length, 2) * 0.75;
  warmth -= Math.min((text.match(new RegExp(LIGHT_RE.source, "gi")) ?? []).length, 2) * 0.75;

  const fit: Fit = LOOSE_RE.test(text) ? "loose" : FITTED_RE.test(text) ? "fitted" : "regular";

  const result: ItemAttributes = {
    formality: roundHalf(clamp(formality, 1, 5)),
    pattern,
    warmth: roundHalf(clamp(warmth, 1, 5)),
    fit,
    source: "rules",
  };
  derivedCache.set(key, result);
  return result;
}

/** The AI's attributes when present, otherwise the word-rule guess. */
export function getAttributes(item: Item): ItemAttributes {
  return item.attributes ?? deriveAttributes(item);
}

const PATTERNS: Pattern[] = ["solid", "stripe", "check", "floral", "print"];
const FITS: Fit[] = ["fitted", "regular", "loose"];

function toNumber(value: unknown): number | null {
  const n = typeof value === "string" ? Number(value) : value;
  return typeof n === "number" && Number.isFinite(n) ? n : null;
}

/** Validates attributes from an AI reply. Anything unusable is dropped rather than trusted. */
export function parseAttributes(raw: unknown): ItemAttributes | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const formality = toNumber(r.formality);
  const warmth = toNumber(r.warmth);
  if (formality === null || warmth === null) return null;
  const pattern = typeof r.pattern === "string" ? r.pattern.toLowerCase().trim() : "";
  const fit = typeof r.fit === "string" ? r.fit.toLowerCase().trim() : "";
  const material =
    typeof r.material === "string" && r.material.trim() ? r.material.trim().slice(0, 40) : undefined;
  return {
    formality: roundHalf(clamp(formality, 1, 5)),
    pattern: (PATTERNS as string[]).includes(pattern) ? (pattern as Pattern) : "solid",
    material,
    warmth: roundHalf(clamp(warmth, 1, 5)),
    fit: (FITS as string[]).includes(fit) ? (fit as Fit) : "regular",
    source: "ai",
  };
}

// ── Device cache ─────────────────────────────────────────────────────────────
// Attributes are also kept on the device. If the cloud has no column for them yet, or a
// sign-in replaces the closet with the cloud copy, they are put back from here.

const CACHE_KEY = "clem.itemAttrs.v1";

function readCache(): Record<string, ItemAttributes> {
  if (typeof window === "undefined") return {};
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    return raw ? (JSON.parse(raw) as Record<string, ItemAttributes>) : {};
  } catch {
    return {};
  }
}

export function rememberAttributes(id: string, attributes: ItemAttributes | undefined): void {
  if (typeof window === "undefined") return;
  try {
    const cache = readCache();
    if (attributes) cache[id] = attributes;
    else delete cache[id];
    localStorage.setItem(CACHE_KEY, JSON.stringify(cache));
  } catch {
    /* storage full or unavailable */
  }
}

/** Fills in attributes the cloud copy of an item lacks, from this device's cache. */
export function applyAttributeCache(items: Item[]): Item[] {
  const cache = readCache();
  return items.map((item) => (item.attributes || !cache[item.id] ? item : { ...item, attributes: cache[item.id] }));
}

import bootsSuede from "@/assets/shop-boots-suede.jpg";
import necklacePearl from "@/assets/shop-necklace-pearl.jpg";
import scarfCream from "@/assets/shop-scarf-cream.jpg";
import mulesBlack from "@/assets/shop-mules-black.jpg";
import bagCamel from "@/assets/shop-bag-camel.jpg";
import beltBlack from "@/assets/shop-belt-black.jpg";
import slingbacksWhite from "@/assets/shop-slingbacks-white.jpg";
import silkscarfPrint from "@/assets/shop-silkscarf-print.jpg";
import gapTrouser from "@/assets/item-trousers.jpg";
import gapKnit from "@/assets/item-sweater.jpg";
import gapJewelry from "@/assets/item-necklaces.jpg";
import { inferCategory } from "./categorize";
import type { Category, Item, Season } from "./store";
import { fitForLook, polishLabel, type FitContext, type ShopFit } from "./looks";
import { getAttributes } from "./attributes";
import { eligibleFor, shopQueryTerm, type Cut, type ShopFor } from "./shop-fit";

export interface ShopItem {
  id: string;
  name: string;
  brand: string;
  retailer: string;
  category: Category;
  price: string;
  url: string;
  image: string;
  palette: string[]; // colors it pairs well with (lowercased)
  season: Season;
  /** Cut, when the piece is clearly made for one. Pieces without a cut are shown to everyone. */
  cut?: Cut;
}

export const SHOP_CATALOG: ShopItem[] = [
  {
    id: "s1",
    name: "Tall Suede Block-Heel Boot",
    brand: "Stuart Weitzman",
    retailer: "Nordstrom",
    category: "Shoes",
    price: "$695",
    url: "https://www.nordstrom.com/",
    image: bootsSuede,
    palette: ["camel", "tan", "cream", "ivory", "sage", "espresso", "chocolate"],
    season: "Cold",
    cut: "women",
  },
  {
    id: "s2",
    name: "Baroque Pearl Pendant",
    brand: "Sophie Buhai",
    retailer: "Net-a-Porter",
    category: "Accessories",
    price: "$420",
    url: "https://www.net-a-porter.com/",
    image: necklacePearl,
    palette: ["ivory", "cream", "champagne", "gold", "butter"],
    season: "Year-round",
    cut: "women",
  },
  {
    id: "s3",
    name: "Fringed Cashmere Wrap",
    brand: "Johnstons of Elgin",
    retailer: "Mytheresa",
    category: "Accessories",
    price: "$385",
    url: "https://www.mytheresa.com/",
    image: scarfCream,
    palette: ["cream", "ivory", "camel", "sage", "champagne"],
    season: "Cold",
    cut: "women",
  },
  {
    id: "s4",
    name: "Square-Toe Leather Mule",
    brand: "By Far",
    retailer: "SSENSE",
    category: "Shoes",
    price: "$510",
    url: "https://www.ssense.com/",
    image: mulesBlack,
    palette: ["black", "charcoal", "onyx", "indigo", "espresso"],
    season: "Year-round",
  },
  {
    id: "s5",
    name: "Camel Suede Chain Crossbody",
    brand: "Wandler",
    retailer: "Net-a-Porter",
    category: "Accessories",
    price: "$795",
    url: "https://www.net-a-porter.com/",
    image: bagCamel,
    palette: ["camel", "tan", "cream", "butter", "ivory", "chocolate"],
    season: "Year-round",
    cut: "women",
  },
  {
    id: "s6",
    name: "Slim Leather Waist Belt",
    brand: "Anderson's",
    retailer: "Nordstrom",
    category: "Accessories",
    price: "$185",
    url: "https://www.nordstrom.com/",
    image: beltBlack,
    palette: ["black", "indigo", "charcoal", "cream", "ivory"],
    season: "Year-round",
  },
  {
    id: "s7",
    name: "Pointed Slingback Flat",
    brand: "Khaite",
    retailer: "Mytheresa",
    category: "Shoes",
    price: "$740",
    url: "https://www.mytheresa.com/",
    image: slingbacksWhite,
    palette: ["ivory", "cream", "champagne", "butter", "sage"],
    season: "Year-round",
    cut: "women",
  },
  {
    id: "s8",
    name: "Printed Silk Twill Square",
    brand: "Toteme",
    retailer: "SSENSE",
    category: "Accessories",
    price: "$295",
    url: "https://www.ssense.com/",
    image: silkscarfPrint,
    palette: ["cream", "champagne", "gold", "camel", "butter"],
    season: "Year-round",
    cut: "women",
  },
  {
    id: "s9",
    name: "Cobalt Pleated Trouser",
    brand: "Tibi",
    retailer: "Net-a-Porter",
    category: "Bottoms",
    price: "$495",
    url: "https://www.net-a-porter.com/",
    image: gapTrouser,
    palette: ["cobalt", "navy", "royal"],
    season: "Year-round",
  },
  {
    id: "s10",
    name: "Burgundy Fine-Gauge Knit",
    brand: "Khaite",
    retailer: "Mytheresa",
    category: "Tops",
    price: "$620",
    url: "https://www.mytheresa.com/",
    image: gapKnit,
    palette: ["burgundy", "wine", "merlot"],
    season: "Cold",
  },
  {
    id: "s11",
    name: "Metallic Kitten-Heel Mule",
    brand: "Aeyde",
    retailer: "SSENSE",
    category: "Shoes",
    price: "$395",
    url: "https://www.ssense.com/",
    image: mulesBlack,
    palette: ["silver", "pewter", "bronze"],
    season: "Year-round",
    cut: "women",
  },
  {
    id: "s12",
    name: "Silver Chain Belt",
    brand: "Sophie Buhai",
    retailer: "Nordstrom",
    category: "Accessories",
    price: "$340",
    url: "https://www.nordstrom.com/",
    image: gapJewelry,
    palette: ["silver", "chrome", "pewter"],
    season: "Year-round",
  },
];

export interface Look {
  outer?: Item;
  top?: Item;
  bottom?: Item;
  shoes?: Item;
  accessory?: Item;
}

export interface PairingPrefs {
  shopFor?: ShopFor;
  colors?: string[];
  brands?: string[];
  styles?: string[];
  avoidColors?: string;
}

/** Profile fields that shape the Gemini shop query (brands, budget, etc.). */
export interface ShopQueryProfile {
  shopFor?: ShopFor;
  styleIdentities?: string[];
  colors?: string[];
  brands?: string[];
  budget?: string[];
  occasions?: string[];
  avoidColors?: string;
}

/** Minimal product shape from live search / scrape. */
export interface ProductCandidate {
  url: string;
  title: string;
  image?: string;
  brand?: string;
  description?: string;
  price?: string;
}

export type QueryAngle = "shoes" | "bag" | "jewelry" | "outerwear" | "belt";

const QUERY_ANGLES: Record<QueryAngle, string> = {
  shoes: "statement shoes",
  bag: "leather bag or crossbody",
  jewelry: "fine jewelry or earrings",
  outerwear: "light jacket or coat",
  belt: "slim belt or waist accent",
};

const ANGLE_ORDER: QueryAngle[] = ["shoes", "bag", "jewelry", "outerwear", "belt"];

const PRODUCT_COLORS = [
  "white", "cream", "ivory", "black", "charcoal", "grey", "gray", "beige",
  "tan", "camel", "brown", "chocolate", "navy", "blue", "cobalt", "indigo",
  "green", "sage", "olive", "red", "burgundy", "pink", "rose", "purple",
  "lavender", "yellow", "gold", "orange", "rust", "silver",
];

const SLOT_CATEGORIES: Category[] = ["Shoes", "Accessories", "Outerwear", "Tops", "Bottoms"];

export function lookPieces(look: Look): Item[] {
  return [look.outer, look.top, look.bottom, look.shoes, look.accessory].filter(
    Boolean,
  ) as Item[];
}

/** Stable id for caching — same pieces (any slot order) → same key. */
export function lookFingerprint(look: Look): string {
  const ids = lookPieces(look)
    .map((p) => p.id)
    .sort();
  return ids.length ? ids.join("|") : "empty";
}

function hashString(value: string): number {
  let h = 2166136261;
  for (let i = 0; i < value.length; i++) {
    h ^= value.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Stable seed for soft rotation among near-tied pairing scores. */
export function rotateSeedFromFingerprint(fingerprint: string): number {
  return hashString(fingerprint) || 1;
}

/** Rotate search focus (shoes / bag / jewelry / …) from look + optional day salt. */
export function pickQueryAngle(fingerprint: string, daySalt = ""): QueryAngle {
  return ANGLE_ORDER[hashString(`${fingerprint}:${daySalt}`) % ANGLE_ORDER.length];
}

/**
 * Build a short Gemini shop query from THIS look's pieces + profile constraints.
 * Rotating `angle` keeps regenerations from always hitting the same retail niche.
 */
export function buildPersonalizedShopQuery(
  look: Look,
  profile?: ShopQueryProfile | null,
  opts?: { occasion?: string; angle?: QueryAngle; pack?: Season; taste?: FitContext["taste"] },
): string | null {
  const pieces = lookPieces(look);
  if (pieces.length === 0) return null;

  // The same ratings the looks use: how dressy, how warm, and whether a pattern is already there.
  const main = [look.outer, look.top, look.bottom, look.shoes].filter(Boolean) as Item[];
  const polish = main.length
    ? polishLabel(main.reduce((sum, i) => sum + getAttributes(i).formality, 0) / main.length)
    : "";
  const patterned = main.some((i) => getAttributes(i).pattern !== "solid");
  const warmthHint = opts?.pack === "Cold" ? "warm" : opts?.pack === "Warm" ? "lightweight breathable" : "";
  // Colours the user's hearts and wear history lean toward, and ones they pull away from.
  const taste = opts?.taste;
  const ranked = taste ? [...taste.colors.entries()].sort((a, b) => b[1] - a[1]) : [];
  const likedColors = ranked.filter(([, v]) => v >= 2).slice(0, 2).map(([name]) => name);
  const pulledAway = ranked.filter(([, v]) => v <= -1.5).slice(0, 2).map(([name]) => name);

  const lookColors = pieces
    .map((p) => (p.color ?? "").trim())
    .filter(Boolean)
    .slice(0, 3);
  const filledSlots = new Set(pieces.map((p) => p.category));
  const gaps = SLOT_CATEGORIES.filter((c) => !filledSlots.has(c))
    .slice(0, 2)
    .map((c) => c.toLowerCase());
  const seasons = [
    ...new Set(
      pieces
        .map((p) => p.season)
        .filter((s): s is Season => s === "Warm" || s === "Cold"),
    ),
  ];
  const angle = opts?.angle ?? "shoes";
  const focus = QUERY_ANGLES[angle];
  const occasion =
    opts?.occasion?.trim() ||
    profile?.occasions?.[0] ||
    "";

  return [
    shopQueryTerm(profile?.shopFor),
    profile?.styleIdentities?.slice(0, 2).join(" ") || "modern wardrobe",
    lookColors.join(" "),
    pieces
      .map((p) => p.category.toLowerCase())
      .slice(0, 3)
      .join(" "),
    seasons[0] ? `${seasons[0].toLowerCase()} weather` : "",
    polish ? `${polish} style` : "",
    warmthHint,
    patterned ? "solid plain no pattern" : "",
    likedColors.length ? `in colors like ${likedColors.join(" and ")}` : "",
    `pairs with this outfit`,
    focus,
    gaps.length ? gaps.join(" and ") : "",
    profile?.brands?.slice(0, 2).join(" ") ?? "",
    // Prefer look colors for shopping; profile colors only as a soft hint when look is colorless.
    lookColors.length === 0 ? (profile?.colors?.slice(0, 2).join(" ") ?? "") : "",
    profile?.budget?.[0] ? `${profile.budget[0]} budget` : "",
    occasion ? `for ${occasion}` : "",
    profile?.avoidColors || pulledAway.length
      ? `avoid ${[profile?.avoidColors, ...pulledAway].filter(Boolean).join(" ")}`
      : "",
    "buy online",
  ]
    .filter(Boolean)
    .join(" ");
}

export function dynamicShopItem(
  product: ProductCandidate,
  index: number,
): ShopItem | null {
  if (!product.image || !product.url.startsWith("http")) return null;
  const value = `${product.title} ${product.description ?? ""}`.toLowerCase();
  // Only real product color signals — do not seed profile colors onto every palette.
  const palette = PRODUCT_COLORS.filter((color) => value.includes(color));
  const season: Season = /wool|cashmere|puffer|coat|boot|winter|cold/.test(value)
    ? "Cold"
    : /linen|sandal|straw|summer|warm weather/.test(value)
      ? "Warm"
      : "Year-round";
  let retailer = "Retailer";
  try {
    retailer = new URL(product.url).hostname.replace(/^www\./, "");
  } catch {
    // Keep generic retailer label for malformed metadata.
  }
  return {
    id: `look-${index}-${product.url}`,
    name: product.title,
    brand: product.brand ?? retailer,
    retailer,
    category: inferCategory(product.title || product.description || ""),
    price: product.price || "View price",
    url: product.url,
    image: product.image,
    palette,
    season,
  };
}

/** A shop product described the way closet pieces are, so the look rules can judge it. */
function shopAsItem(s: ShopItem): Item {
  return {
    id: s.id,
    name: s.name,
    brand: s.brand,
    color: s.palette[0],
    category: s.category,
    season: s.season,
    image: s.image,
    createdAt: 0,
  };
}

/** Why a product suits a look, in a few words each. */
export function pairingReasons(look: Look, s: ShopItem, fit?: FitContext): string[] {
  return fitForLook(look, shopAsItem(s), fit).reasons;
}

export type { ShopFit };

export function pickPairings(
  look: Look,
  max = 2,
  catalog: ShopItem[] = SHOP_CATALOG,
  prefs?: PairingPrefs,
  rotateSeed?: number,
  fit?: FitContext,
): ShopItem[] {
  const pieces = lookPieces(look);
  if (pieces.length === 0) return [];

  const lookColors = pieces.map((p) => (p.color ?? "").toLowerCase()).filter(Boolean);
  const profileColors = (prefs?.colors ?? []).map((c) => c.toLowerCase()).filter(Boolean);
  const profileBrands = (prefs?.brands ?? []).map((b) => b.toLowerCase()).filter(Boolean);
  const profileStyles = (prefs?.styles ?? []).map((s) => s.toLowerCase()).filter(Boolean);
  const avoid = (prefs?.avoidColors ?? "").toLowerCase();
  const seasons = new Set(pieces.map((p) => p.season));
  const filledSlots = new Set(pieces.map((p) => p.category));
  const seed = rotateSeed ?? 0;

  // Only pieces for this shopper. Until one is chosen, gendered pieces are left out.
  const shopFor = prefs?.shopFor ?? "";
  const scored = catalog
    .filter((s) => eligibleFor(shopFor, s.cut, s.name))
    .map((s) => {
      let score = 1; // every candidate in the pool is eligible
      const haystack = `${s.name} ${s.brand} ${s.palette.join(" ")}`.toLowerCase();
      // Color affinity with the look (primary signal)
      const lookMatches = s.palette.filter((c) => lookColors.includes(c)).length;
      score += lookMatches * 4;
      // Soft profile palette affinity — only when product listing actually mentions the color
      const profileMatches =
        s.palette.filter((c) => profileColors.includes(c)).length +
        profileColors.filter((c) => haystack.includes(c)).length;
      score += profileMatches * 2;
      // Preferred brands
      if (
        profileBrands.some(
          (b) => s.brand.toLowerCase().includes(b) || b.includes(s.brand.toLowerCase()),
        )
      ) {
        score += 6;
      }
      // Style identity keywords
      if (profileStyles.some((style) => haystack.includes(style))) score += 2;
      // Avoid colors the wearer dislikes
      if (avoid && avoid.split(/[\s,]+/).some((c) => c && haystack.includes(c))) score -= 5;
      // Fills a missing slot in the outfit
      if (!filledSlots.has(s.category)) score += 4;
      // The looks' own rules and ratings: dressiness, warmth, patterns, colour story, taste
      if (fit) score += fitForLook(look, shopAsItem(s), fit).score;
      // Season fit
      if (s.season === "Year-round" || seasons.has(s.season)) score += 1;
      // Shoes & Accessories are most natural retail add-ons
      if (s.category === "Shoes" || s.category === "Accessories") score += 1;
      return { item: s, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      // Soft rotation among exact ties
      const ha = hashString(`${a.item.id}:${seed}`);
      const hb = hashString(`${b.item.id}:${seed}`);
      return ha - hb;
    });

  // Among near-ties of the leader, rotate start so regenerations feel fresh.
  if (scored.length > 1 && seed) {
    const top = scored[0].score;
    const nearTieEnd = scored.findIndex((x) => x.score < top - 2);
    const band = nearTieEnd === -1 ? scored.length : nearTieEnd;
    if (band > 1) {
      const offset = seed % band;
      const rotated = [...scored.slice(offset, band), ...scored.slice(0, offset), ...scored.slice(band)];
      scored.splice(0, scored.length, ...rotated);
    }
  }

  // Diversify: avoid two of the same category back-to-back
  const out: ShopItem[] = [];
  const usedCats = new Set<Category>();
  for (const { item } of scored) {
    if (out.length >= max) break;
    if (usedCats.has(item.category)) continue;
    out.push(item);
    usedCats.add(item.category);
  }
  // If not enough variety, top up
  if (out.length < max) {
    for (const { item } of scored) {
      if (out.length >= max) break;
      if (!out.includes(item)) out.push(item);
    }
  }
  return out;
}

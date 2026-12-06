// Works out everything a closet item needs (category, colour, season, how dressy/warm it is)
// from what a wishlist entry already has: its title, brand, description and link. Pure
// functions, so the same logic runs when a wish is saved and when it moves to the closet.
import { deriveAttributes, type ItemAttributes } from "./attributes";
import { resolveCategory } from "./categorize";
import type { Category, Item, Season, WishItem } from "./store";

export interface WishDetails {
  category: Category;
  color?: string;
  season: Season;
  attributes?: ItemAttributes;
  /** "rules" is a guess from the words; "ai" means the AI read the title and description. */
  source: "rules" | "ai";
}

export interface WishExtras {
  price?: string;
  details?: WishDetails;
}

const COLOR_WORDS = [
  "black", "white", "ivory", "cream", "off-white", "ecru", "beige", "tan", "camel", "sand", "stone", "taupe",
  "brown", "chocolate", "cognac", "espresso", "grey", "gray", "charcoal", "silver", "navy", "blue", "denim",
  "indigo", "teal", "turquoise", "green", "olive", "sage", "khaki", "mint", "red", "burgundy", "wine", "pink",
  "blush", "rose", "purple", "lavender", "lilac", "yellow", "gold", "mustard", "orange", "rust", "terracotta",
];
const COLOR_RE = new RegExp(`(?:^|[^a-z])(${COLOR_WORDS.join("|")})(?![a-z])`, "i");

const COLD_RE = /\b(wool|cashmere|puffer|parka|coat|boots?|winter|fleece|shearling|insulated|thermal|turtleneck)\b/i;
const WARM_RE = /\b(linen|sandals?|straw|summer|shorts|sleeveless|swim|tank|espadrilles?|beach)\b/i;

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();

/** The first colour word in the title, otherwise in the description. */
export function guessColor(title: string, description?: string): string | undefined {
  const fromTitle = COLOR_RE.exec(title)?.[1];
  if (fromTitle) return capitalize(fromTitle);
  const fromDescription = description ? COLOR_RE.exec(description)?.[1] : undefined;
  return fromDescription ? capitalize(fromDescription) : undefined;
}

export function guessSeason(text: string, category: Category): Season {
  if (COLD_RE.test(text)) return "Cold";
  if (WARM_RE.test(text)) return "Warm";
  return category === "Outerwear" ? "Cold" : "Year-round";
}

/**
 * Removes a trailing site name from a product title ("Wool Coat | Net-a-Porter"), so the
 * closet shows a clean name. Only a trailing part that matches the site or brand is removed.
 */
export function cleanProductTitle(title: string, url?: string, brand?: string): string {
  const trimmed = title.replace(/\s+/g, " ").trim();
  let host = "";
  try {
    host = url ? new URL(url).hostname.replace(/^www\d?\./, "").split(".")[0] : "";
  } catch {
    /* not a valid link */
  }
  const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
  const parts = trimmed.split(/\s+[|–—-]\s+/);
  if (parts.length > 1) {
    const last = squash(parts[parts.length - 1]);
    const isSite = last.length > 0 && ((host && squash(host).includes(last)) || (host && last.includes(squash(host))));
    const isBrand = brand ? last === squash(brand) : false;
    if (isSite || isBrand) return parts.slice(0, -1).join(" - ").slice(0, 90);
  }
  return trimmed.slice(0, 90);
}

/** The store's name from a link: "josbank.com" → "Josbank". */
export function brandFromLink(url: string): string | undefined {
  try {
    const h = new URL(url).hostname.replace(/^www\d?\./, "").split(".")[0];
    return h ? h.charAt(0).toUpperCase() + h.slice(1) : undefined;
  } catch {
    return undefined;
  }
}

/**
 * A readable name from a product link, used when the page itself can't be read:
 * "/p/traveler-collection-slim-fit-dress-shirt-5BKMC" → "Traveler Collection Slim Fit Dress Shirt".
 * Words with digits (product codes, sizes) are dropped.
 */
export function titleFromLink(url: string): string {
  try {
    const u = new URL(url);
    const segments = u.pathname.split("/").map((s) => decodeURIComponent(s)).filter(Boolean);
    const slug = segments.reduce((best, s) => (s.length > best.length ? s : best), "");
    const words = slug
      .split(/[-_+]+/)
      .filter((w) => w && !/\d/.test(w) && /[a-z]/i.test(w));
    if (words.length >= 2) return words.map(capitalize).join(" ").slice(0, 90);
  } catch {
    /* not a valid link */
  }
  return brandFromLink(url) ?? "Saved item";
}

type WishLike = Pick<WishItem, "title" | "brand" | "description" | "url">;

/** A word-based guess at everything the closet needs. Always returns a complete set. */
export function inferWishDetails(wish: WishLike): WishDetails {
  const description = wish.description?.slice(0, 200);
  // The title says what the piece is; the description only breaks ties (it often mentions other pieces).
  const category = resolveCategory(undefined, wish.title);
  const looseText = `${wish.title} ${description ?? ""}`;
  const season = guessSeason(looseText, category);
  const color = guessColor(wish.title, description);
  const pseudo: Item = {
    id: "wish",
    name: wish.title,
    brand: wish.brand,
    color,
    category,
    season,
    image: "",
    createdAt: 0,
  };
  return { category, color, season, attributes: deriveAttributes(pseudo), source: "rules" };
}

/** The fields still missing after the best guess, in plain words, for showing the user. */
export function missingWishFields(details: WishDetails | undefined): string[] {
  const missing: string[] = [];
  if (!details?.color) missing.push("colour");
  return missing;
}

// ── Device cache ─────────────────────────────────────────────────────────────
// Price and details are kept on this device too, so they survive a reload even before the
// cloud wishlist table has the columns for them.

const CACHE_KEY = "clem.wishExtras.v1";

function readCache(): Record<string, WishExtras> {
  if (typeof window === "undefined") return {};
  try {
    const parsed = JSON.parse(localStorage.getItem(CACHE_KEY) ?? "{}") as Record<string, WishExtras>;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

export function rememberWishExtras(id: string, extras: WishExtras | undefined): void {
  if (typeof window === "undefined") return;
  try {
    const cache = readCache();
    if (extras && (extras.price || extras.details)) cache[id] = extras;
    else delete cache[id];
    localStorage.setItem(CACHE_KEY, JSON.stringify(cache));
  } catch {
    /* storage full or unavailable: the details are worked out again from the title */
  }
}

/** Fills in price and details from this device for wishes the cloud returned without them. */
export function applyWishExtras(wishes: WishItem[]): WishItem[] {
  const cache = readCache();
  return wishes.map((w) => {
    const cached = cache[w.id];
    if (!cached) return w;
    return { ...w, price: w.price ?? cached.price, details: w.details ?? cached.details };
  });
}

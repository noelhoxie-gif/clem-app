import type { Category } from "./store";

/**
 * Single source of truth for turning free text (a product title, a receipt
 * line, an AI label) into a closet Category.
 *
 * Matching is word-bounded on purpose: substring matching turns "Toteme" into a
 * tote bag and "baggy jeans" into a handbag.
 */

/** Bags, jewelry, and other finishing pieces. Unambiguous enough to trust over any other guess. */
const ACCESSORY_RE =
  /\b(bags?|handbags?|purses?|pocketbooks?|clutch(?:es)?|totes?|crossbody|cross-body|satchels?|hobos?|baguettes?|pouch(?:es)?|wallets?|cardholders?|backpacks?|rucksacks?|duffels?|duffles?|weekenders?|briefcases?|messengers?|shoppers?|carryalls?|minaudi[eè]res?|top handle|shoulder bag|belt bags?|bum bags?|fanny packs?|slings?|jewel(?:s|ry|lery)?|necklaces?|pendants?|earrings?|bracelets?|bangles?|anklets?|brooch(?:es)?|rings?|watch(?:es)?|sunglasses|sunnies|scarves?|scarf|shawls?|pashminas?|belts?|hats?|caps?|beanies?|berets?|visors?|gloves?|mittens?|hair clips?|barrettes?|headbands?|hairbands?|scrunchies?)\b/;

const RULES: [Category, RegExp][] = [
  ["Shoes", /\b(shoes?|boots?|booties|bootie|sneakers?|trainers?|sandals?|heels?|pumps?|loafers?|mules?|flats?|ballerinas?|ballet flats?|slingbacks?|espadrilles?|oxfords?|brogues?|clogs?|slides?|wedges?|stilettos?|slippers?|moccasins?|flip[- ]flops?)\b/],
  ["Accessories", ACCESSORY_RE],
  ["Outerwear", /\b(coats?|topcoats?|overcoats?|trench(?:es)?|jackets?|blazers?|parkas?|puffers?|anoraks?|windbreakers?|raincoats?|peacoats?|shearlings?|bombers?|capes?|ponchos?|vests?|gilets?)\b/],
  ["Dresses", /\b(dress(?:es)?|gowns?|jumpsuits?|rompers?|sundress(?:es)?|caftans?|kaftans?)\b/],
  ["Sweaters", /\b(sweaters?|jumpers?|cardigans?|pullovers?|hoodies?|sweatshirts?|knits?|knitwear|turtlenecks?|crewnecks?|fleeces?)\b/],
  ["Bottoms", /\b(pants?|trousers?|jeans?|denim|skirts?|shorts?|leggings?|chinos?|cargos?|joggers?|culottes?|palazzos?|capris?|sweatpants|slacks)\b/],
  ["Tops", /\b(shirts?|blouses?|tops?|tees?|t-shirts?|tshirts?|tanks?|camisoles?|camis?|polos?|tunics?|bodysuits?|bustiers?|corsets?|bralettes?|bikinis?|swimsuits?|swimwear|halters?|button[- ]downs?|henleys?|jerseys?)\b/],
];

/** Knitwear and sweatshirts. These are never tops, whatever label a model or feed gave them. */
const SWEATER_RE = /\b(sweaters?|jumpers?|cardigans?|pullovers?|hoodies?|sweatshirts?|turtlenecks?|crewnecks?|fleeces?|knitwear)\b/;

/** Every spelling an AI model or retailer feed might use for one of our categories. */
const SYNONYMS: Record<string, Category> = {
  tops: "Tops", top: "Tops", shirt: "Tops", shirts: "Tops", blouse: "Tops", blouses: "Tops",
  tshirts: "Tops", "t-shirts": "Tops",
  bottoms: "Bottoms", bottom: "Bottoms", pants: "Bottoms", trousers: "Bottoms",
  skirts: "Bottoms", jeans: "Bottoms", denim: "Bottoms",
  dresses: "Dresses", dress: "Dresses", gowns: "Dresses", gown: "Dresses",
  sweaters: "Sweaters", sweater: "Sweaters", knitwear: "Sweaters", knits: "Sweaters", knit: "Sweaters",
  shoes: "Shoes", shoe: "Shoes", footwear: "Shoes", sneakers: "Shoes", boots: "Shoes", heels: "Shoes",
  accessories: "Accessories", accessory: "Accessories", accessorie: "Accessories",
  bag: "Accessories", bags: "Accessories", handbag: "Accessories", handbags: "Accessories",
  purse: "Accessories", purses: "Accessories", jewelry: "Accessories", jewellery: "Accessories",
  watches: "Accessories", "small leather goods": "Accessories",
  outerwear: "Outerwear", outer: "Outerwear", coats: "Outerwear", coat: "Outerwear",
  jackets: "Outerwear", jacket: "Outerwear",
};

/** True when the text names a bag, jewel, or other accessory outright. */
export function isAccessoryText(text: string): boolean {
  return ACCESSORY_RE.test(text.toLowerCase());
}

/** Best-guess category from a product name, description, or receipt line. */
export function inferCategory(text: string): Category {
  const t = text.toLowerCase();
  for (const [category, re] of RULES) {
    if (re.test(t)) return category;
  }
  return "Tops";
}

/** Coerce a label from an AI model or feed into a real Category, or null if unrecognizable. */
export function normalizeCategory(raw: unknown): Category | null {
  if (typeof raw !== "string") return null;
  return SYNONYMS[raw.trim().toLowerCase()] ?? null;
}

/**
 * Settle on a category for an item, given whatever label a model returned and
 * the item's own text. An outright accessory ("Leather Clutch") wins over a
 * conflicting label, since that mistake files bags under Tops.
 */
export function resolveCategory(raw: unknown, text: string): Category {
  if (isAccessoryText(text)) return "Accessories";
  const label = normalizeCategory(raw);
  if (label === "Tops" && SWEATER_RE.test(text.toLowerCase())) return "Sweaters";
  return label ?? inferCategory(text);
}

/** Move a saved pullover, cardigan or hoodie out of Tops. */
export function correctKnitCategory(text: string, current: Category): Category {
  return current === "Tops" && SWEATER_RE.test(text.toLowerCase()) ? "Sweaters" : current;
}

/** Move an already-saved bag or jewel out of whatever category it was misfiled under. */
export function correctAccessoryCategory(text: string, current: Category): Category {
  return current !== "Accessories" && isAccessoryText(text) ? "Accessories" : current;
}

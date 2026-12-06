// Who a shopping suggestion is for. The style profile says "Men's", "Women's" or "Everyone";
// until the user picks, only pieces that are not gendered are shown. Pure functions, no imports,
// so scripts/check-looks.cjs can load them.

export type ShopFor = "" | "men" | "women" | "everyone";

export type Cut = "men" | "women";

const WOMEN_TERMS =
  /\b(women|womens|women's|ladies|lady|dress|dresses|skirt|skirts|blouse|blouses|heel|heels|slingback|kitten|pump|pumps|bralette|bodysuit|camisole|midi|maxi|pendant|lingerie|maternity)\b/i;
const MEN_TERMS = /\b(men|mens|men's|boxer|boxers|briefs)\b/i;

/** The cut a product title points to, or null when it doesn't say. Apostrophes are normalised first. */
export function cutOfText(text: string): Cut | null {
  const normal = text.replace(/[\u2018\u2019]/g, "'");
  if (WOMEN_TERMS.test(normal)) return "women";
  if (MEN_TERMS.test(normal)) return "men";
  return null;
}

/**
 * True when a suggestion may be shown to this shopper. `tag` is a cut set on the catalog
 * entry; `text` is the product title. A gendered piece for the other cut is always dropped.
 */
export function eligibleFor(shopFor: ShopFor, tag: Cut | null | undefined, text: string): boolean {
  if (shopFor === "everyone") return true;
  const cut = tag ?? cutOfText(text);
  if (shopFor === "men") return cut !== "women";
  if (shopFor === "women") return cut !== "men";
  // Not chosen yet: only pieces without a cut.
  return cut === null;
}

/** Words added to the live shop search, so the results match the shopper. */
export function shopQueryTerm(shopFor: ShopFor | undefined): string {
  if (shopFor === "men") return "men's";
  if (shopFor === "women") return "women's";
  return "";
}

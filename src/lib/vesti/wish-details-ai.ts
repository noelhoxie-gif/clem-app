import { geminiFetch } from "@/lib/api/ai";
import { scrapeProduct } from "@/lib/api/wishlist.functions";
import { hasAiConsent } from "@/lib/vesti/ai-consent";
import { ATTRIBUTE_PROMPT, parseAttributes } from "@/lib/vesti/attributes";
import { resolveCategory } from "@/lib/vesti/categorize";
import { closet, type Season, type WishItem } from "@/lib/vesti/store";
import type { WishDetails } from "@/lib/vesti/wish-details";

const BATCH = 10;
const MAX_PER_RUN = 30;
const MAX_REFRESH = 5;
const enriched = new Set<string>();
const refreshed = new Set<string>();
let running = false;

type Reply = { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> };
const SEASONS: Season[] = ["Warm", "Cold", "Year-round"];

/** Fetches a missing photo, description, brand or price again for wishes that were saved without them. */
async function refreshIncomplete(wishes: WishItem[]): Promise<void> {
  const todo = wishes.filter((w) => (!w.image || !w.description) && !refreshed.has(w.id)).slice(0, MAX_REFRESH);
  for (const w of todo) {
    refreshed.add(w.id);
    try {
      const found = await scrapeProduct({ data: { url: w.url } });
      const patch: Parameters<typeof closet.updateWish>[1] = {};
      if (!w.image && found.image) patch.image = found.image;
      if (!w.description && found.description) patch.description = found.description;
      if (!w.brand && found.brand) patch.brand = found.brand;
      if (!w.price && found.price) patch.price = found.price;
      // A wish saved with only its link has the link as its title, so use the page's title.
      if ((w.title === w.url || !w.title.trim()) && found.title) patch.title = found.title;
      if (Object.keys(patch).length > 0) closet.updateWish(w.id, patch);
    } catch {
      /* the page could not be read: the wish keeps what it has */
    }
  }
}

/** Has the AI read each wish's title and description and work out how it would be filed. */
async function enrich(wishes: WishItem[]): Promise<void> {
  if (!hasAiConsent()) return;
  const todo = wishes.filter((w) => w.details?.source !== "ai" && !enriched.has(w.id)).slice(0, MAX_PER_RUN);
  for (let start = 0; start < todo.length; start += BATCH) {
    const batch = todo.slice(start, start + BATCH);
    batch.forEach((w) => enriched.add(w.id));
    const list = batch.map((w) => ({
      id: w.id,
      title: w.title,
      brand: w.brand ?? null,
      description: w.description?.slice(0, 300) ?? null,
      price: w.price ?? null,
    }));
    const prompt = `You are a fashion expert. For each product below, work out how it would be filed in a wardrobe, using only its title, brand and description. Fields:
- "category": one of: Tops, Bottoms, Dresses, Sweaters, Shoes, Accessories, Outerwear
- "color": the main colour in one or two words, or null if it cannot be told
- "season": one of: Warm, Cold, Year-round
${ATTRIBUTE_PROMPT}

Return ONLY a JSON array with one object per product, each with "id" (copied exactly) plus the fields above.

Products:
${JSON.stringify(list)}`;
    try {
      const res = await geminiFetch("gemini-3.1-flash-lite", {
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.1, maxOutputTokens: 2048, responseMimeType: "application/json" },
      });
      if (!res.ok) return;
      const json = (await res.json()) as Reply;
      const text = json.candidates?.[0]?.content?.parts?.[0]?.text ?? "[]";
      const rows: unknown = JSON.parse(text.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim());
      if (!Array.isArray(rows)) continue;
      for (const row of rows as Array<Record<string, unknown>>) {
        const wish = batch.find((w) => w.id === row?.id);
        if (!wish) continue;
        const current = closet.get().wishlist.find((w) => w.id === wish.id);
        if (!current) continue; // moved to the closet or removed meanwhile
        const color =
          typeof row.color === "string" && row.color.trim() && row.color.length <= 30
            ? row.color.trim()
            : current.details?.color;
        const season = SEASONS.find((s) => s === row.season) ?? current.details?.season ?? "Year-round";
        const details: WishDetails = {
          category: resolveCategory(row.category, current.title),
          color,
          season,
          attributes: parseAttributes(row) ?? current.details?.attributes,
          source: "ai",
        };
        closet.updateWish(wish.id, { details });
      }
    } catch {
      /* offline or declined: the word-based details keep working */
    }
  }
}

/**
 * Brings wishlist entries up to what the closet needs. It costs no credits and never opens
 * the permission dialog: the AI step only runs once the user has already agreed to AI features.
 */
export async function completeWishes(wishes: WishItem[]): Promise<void> {
  if (running) return;
  running = true;
  try {
    await refreshIncomplete(wishes);
    await enrich(closet.get().wishlist);
  } finally {
    running = false;
  }
}

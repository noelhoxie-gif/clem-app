// Turns hearts, wear history and "Not for me" taps into colour and brand taste, so things to
// buy lean toward what the user actually likes. Pure functions, easy to test.
import type { Item } from "./store";
import { colorFamily } from "./looks";
import type { TasteSignals } from "./look-signals";

export interface TasteInput {
  hearted: Array<{ itemIds: string[] }>;
  wearEntries: Array<{ itemIds: string[]; date?: string }>;
  /** Rejected pair key (`idA:idB`) to how many times it was rejected. */
  dislikes: Record<string, number>;
  items: Item[];
  now?: Date;
}

export function buildTaste({ hearted, wearEntries, dislikes, items, now = new Date() }: TasteInput): TasteSignals {
  const byId = new Map(items.map((item) => [item.id, item]));
  const colors = new Map<string, number>();
  const brands = new Map<string, number>();
  const bump = (map: Map<string, number>, key: string, delta: number, lo: number, hi: number) => {
    map.set(key, Math.max(lo, Math.min(hi, (map.get(key) ?? 0) + delta)));
  };
  const credit = (id: string, weight: number) => {
    const item = byId.get(id);
    if (!item) return;
    const family = colorFamily(item.color);
    if (family) bump(colors, family, weight, -3, 4);
    if (item.brand) bump(brands, item.brand.toLowerCase(), weight, 0, 4);
  };

  for (const look of hearted) for (const id of look.itemIds) credit(id, 1.5);
  // Planned-but-future outfits were not worn yet, so they say nothing about taste.
  const today = now.toISOString().slice(0, 10);
  for (const entry of wearEntries) {
    if (entry.date && entry.date > today) continue;
    for (const id of entry.itemIds) credit(id, 0.5);
  }
  // A rejected pairing says little about a colour on its own, so this counts only a little.
  for (const [key, count] of Object.entries(dislikes)) {
    for (const id of key.split(":")) {
      const item = byId.get(id);
      const family = item ? colorFamily(item.color) : null;
      if (family) bump(colors, family, -0.3 * Math.min(count, 2), -3, 4);
    }
  }
  return { colors, brands };
}

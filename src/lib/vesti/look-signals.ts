// What the user's behaviour says about pairings: looks they hearted, outfits they wore,
// looks they rejected, and which pieces have been resting or neglected.
// Pure functions only, so they can be tested without a browser.
import type { Item } from "./store";

export interface LookSignals {
  /** Pair of piece ids to a score change: positive if liked or worn together, negative if rejected. */
  pairs: Map<string, number>;
  /** Piece id to a score change: negative if just worn, positive if neglected. */
  items: Map<string, number>;
}

/** What the user's choices say about colours and brands, for picking things to buy. */
export interface TasteSignals {
  /** Colour family to a score: positive if it shows up in hearted or worn pieces. */
  colors: Map<string, number>;
  /** Lowercase brand to a score, from hearted and worn pieces. */
  brands: Map<string, number>;
}

/**
 * What "Not for me" reasons have taught the engine. Small nudges, not rules: they move the
 * target a little and are capped, so a few taps never override the weather or pairing rules.
 */
export interface LearnedAdjustments {
  /** Negative: looks were too formal, so aim lower. Positive: too casual, so aim higher. */
  formality: number;
  /** Weather pack ("Warm", "Cold", "Year-round") to a warmth change: negative means lighter. */
  warmth: Record<string, number>;
  /** How many times looks were called too busy. */
  busy: number;
  /** Colour-family pair (`a|b`) to how many times the combination was called a clash. */
  clashes: Record<string, number>;
  /** Piece id to how many times it was called out (for example shoes someone dislikes). */
  items: Record<string, number>;
}

export const NO_LEARNED: LearnedAdjustments = { formality: 0, warmth: {}, busy: 0, clashes: {}, items: {} };

/** Order-free key for two colour families. */
export function clashKey(a: string, b: string): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

export const EMPTY_TASTE: TasteSignals = { colors: new Map(), brands: new Map() };

export const EMPTY_SIGNALS: LookSignals = { pairs: new Map(), items: new Map() };

export function pairKey(a: string, b: string): string {
  return a < b ? `${a}:${b}` : `${b}:${a}`;
}

function allPairs(ids: string[]): Array<[string, string]> {
  const out: Array<[string, string]> = [];
  for (let i = 0; i < ids.length; i += 1) for (let j = i + 1; j < ids.length; j += 1) out.push([ids[i], ids[j]]);
  return out;
}

const DAY_MS = 86_400_000;

export interface SignalInput {
  hearted: Array<{ itemIds: string[] }>;
  wearEntries: Array<{ date: string; itemIds: string[] }>;
  /** Rejected pair key to how many times it was rejected. */
  dislikes: Record<string, number>;
  /** Single pieces called out in a "Not for me" reason (piece id to count). */
  itemDislikes?: Record<string, number>;
  items: Item[];
  now?: Date;
}

export function buildSignals({ hearted, wearEntries, dislikes, itemDislikes = {}, items, now = new Date() }: SignalInput): LookSignals {
  const pairs = new Map<string, number>();
  const add = (map: Map<string, number>, key: string, delta: number, cap: number) => {
    const next = (map.get(key) ?? 0) + delta;
    map.set(key, Math.max(-cap, Math.min(cap, next)));
  };

  for (const look of hearted) {
    for (const [a, b] of allPairs(look.itemIds)) add(pairs, pairKey(a, b), 4, 8);
  }
  // Outfits planned for days that have not happened yet were not worn, so they do not count.
  const today = now.toISOString().slice(0, 10);
  const worn = wearEntries.filter((entry) => entry.date <= today);
  for (const entry of worn) {
    for (const [a, b] of allPairs(entry.itemIds)) add(pairs, pairKey(a, b), 1.5, 4);
  }
  for (const [key, count] of Object.entries(dislikes)) {
    add(pairs, key, -6 * Math.min(count, 2), 12);
  }

  // Rest what was just worn; bring back what has been sitting unworn.
  const lastWorn = new Map<string, number>();
  for (const entry of worn) {
    const t = Date.parse(`${entry.date}T12:00:00`);
    if (Number.isNaN(t)) continue;
    for (const id of entry.itemIds) lastWorn.set(id, Math.max(lastWorn.get(id) ?? 0, t));
  }
  const itemScores = new Map<string, number>();
  const nowMs = now.getTime();
  for (const item of items) {
    const worn = lastWorn.get(item.id);
    if (worn !== undefined) {
      const daysAgo = (nowMs - worn) / DAY_MS;
      if (daysAgo <= 2.5) itemScores.set(item.id, -3);
      else if (daysAgo >= 30) itemScores.set(item.id, 1.5);
    } else if (nowMs - item.createdAt > 14 * DAY_MS) {
      itemScores.set(item.id, 1.5);
    }
  }

  for (const [id, count] of Object.entries(itemDislikes)) {
    add(itemScores, id, -4 * Math.min(count, 2), 8);
  }

  return { pairs, items: itemScores };
}

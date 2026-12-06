// Builds the outfit plan for a trip: a daytime and an evening look for every day, aimed at how
// dressy that part of the day is and what the weather will be, then a packing list from the looks.
// Looks come from the same engine as the Looks page, so the pairing rules, ratings and feedback
// all apply. Pure logic over the closet it is given.
import type { Item } from "./store";
import { OCCASIONS, completeLook, profilePrefs, type LookOptions } from "./looks";
import {
  formatDay,
  occasionFor,
  slotTarget,
  type DayPart,
  type Itinerary,
  type ItineraryEvent,
} from "./itinerary";
import { packsFor, type DayWeather } from "./itinerary-weather";

export interface Look {
  outer?: Item;
  top?: Item;
  bottom?: Item;
  shoes?: Item;
  accessory?: Item;
}

export interface PlannedSlot {
  part: DayPart;
  /** How dressy the events call for. */
  formality: number;
  /** How dressy the chosen pieces actually are, when known. */
  lookFormality?: number;
  why: string;
  events: ItineraryEvent[];
  look: Look;
}

export interface PlannedDay {
  date: string;
  place: string;
  weather?: DayWeather;
  day: PlannedSlot;
  evening: PlannedSlot;
}

const SLOTS = ["outer", "top", "bottom", "shoes", "accessory"] as const;

export function lookItems(look: Look): Item[] {
  return SLOTS.map((s) => look[s]).filter((x): x is Item => !!x);
}

export function isEmptyLook(look: Look): boolean {
  return !look.top && !look.bottom;
}

/** Tops and dresses are worn once per trip where possible; bottoms, shoes and layers can repeat. */
function isTopLike(item: Item): boolean {
  return item.category === "Tops" || item.category === "Sweaters" || item.category === "Dresses";
}

const FREE_REWEARS = 2;
/**
 * Variety matters less on a trip than being dressed right for each event, so repeats cost less than
 * on the Looks page (where one repeat costs about as much as being 1.7 steps off the right dressiness).
 */
const TRIP_REUSE_WEIGHT = 0.4;

export function planTrip(input: {
  itinerary: Itinerary;
  weather: Record<string, DayWeather>;
  items: Item[];
  options?: LookOptions;
}): PlannedDay[] {
  const pool = input.items.filter((i) => (i.status ?? "active") === "active");
  const options = input.options ?? {};
  const basePrefs = options.prefs ?? profilePrefs(null);
  const used = new Map<string, number>();
  const byId = new Map(pool.map((i) => [i.id, i]));

  // Packing light: a bottom, pair of shoes or layer can come back a few times before it is marked
  // down, while tops keep varying from day to day.
  const reuseMap = (): Map<string, number> => {
    const m = new Map<string, number>();
    for (const [id, count] of used) {
      const item = byId.get(id);
      m.set(id, (item && isTopLike(item) ? count : Math.max(0, count - FREE_REWEARS)) * TRIP_REUSE_WEIGHT);
    }
    return m;
  };

  const buildSlot = (
    target: ReturnType<typeof slotTarget>,
    w: DayWeather | undefined,
    exclude: Set<string>,
  ): PlannedSlot => {
    const occasionId = occasionFor(target.formality);
    const occasion = OCCASIONS.find((o) => o.id === occasionId)!;
    const packs = w ? packsFor(w) : undefined;
    const look = completeLook({}, pool, {
      ...options,
      prefs: { ...basePrefs, formalityShift: basePrefs.formalityShift + (target.formality - occasion.formality) },
      occasion: occasionId,
      part: target.part,
      pack: packs ? (target.part === "day" ? packs.day : packs.evening) : undefined,
      wantOuter: packs ? (target.part === "day" ? packs.wantOuterDay : packs.wantOuterEvening) : undefined,
      exclude,
      reuse: reuseMap(),
    });
    const pieces: Look = { outer: look.outer, top: look.top, bottom: look.bottom, shoes: look.shoes, accessory: look.accessory };
    for (const item of lookItems(pieces)) used.set(item.id, (used.get(item.id) ?? 0) + 1);
    return {
      part: target.part,
      formality: target.formality,
      lookFormality: look.formality,
      why: target.why,
      events: target.events,
      look: pieces,
    };
  };

  return input.itinerary.days.map((day) => {
    const w = input.weather[day.date];
    const dayTarget = slotTarget(day, "day");
    const dayLook = buildSlot(dayTarget, w, new Set());
    // The evening look changes the top (or dress) but may keep the bottoms, shoes and layer.
    const eveningExclude = new Set(lookItems(dayLook.look).filter(isTopLike).map((i) => i.id));
    const evening = buildSlot(slotTarget(day, "evening"), w, eveningExclude);
    return { date: day.date, place: day.place, weather: w, day: dayLook, evening };
  });
}

// ── Packing list ─────────────────────────────────────────────────────────────

export interface PackedPiece {
  item: Item;
  /** In how many of the looks it is worn. */
  wears: number;
}

export interface PackingList {
  groups: Array<{ category: Item["category"]; pieces: PackedPiece[] }>;
  total: number;
  /** Things the closet couldn't cover, in plain words. */
  gaps: string[];
}

const CATEGORY_ORDER: Item["category"][] = ["Tops", "Bottoms", "Dresses", "Sweaters", "Outerwear", "Shoes", "Accessories"];

function listDates(dates: string[]): string {
  const names = dates.map(formatDay);
  if (names.length <= 1) return names.join("");
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

export function buildPacking(days: PlannedDay[]): PackingList {
  const wears = new Map<string, PackedPiece>();
  const slots = days.flatMap((d) => [d.day, d.evening]);
  for (const slot of slots) {
    for (const item of lookItems(slot.look)) {
      const entry = wears.get(item.id);
      if (entry) entry.wears += 1;
      else wears.set(item.id, { item, wears: 1 });
    }
  }
  const groups = CATEGORY_ORDER.map((category) => ({
    category,
    pieces: [...wears.values()].filter((p) => p.item.category === category).sort((a, b) => b.wears - a.wears),
  })).filter((g) => g.pieces.length > 0);

  const gaps: string[] = [];
  const emptySlots = slots.filter((s) => isEmptyLook(s.look)).length;
  if (emptySlots > 0) {
    gaps.push(`Your closet doesn't have enough pieces for ${emptySlots} of the ${slots.length} outfits. Add more tops, bottoms and shoes.`);
  }

  for (const d of days) {
    for (const slot of [d.day, d.evening]) {
      if (isEmptyLook(slot.look)) continue;
      if (slot.formality >= 4 && (slot.lookFormality ?? 0) < slot.formality - 1) {
        const main = slot.events.find((e) => !e.travel) ?? slot.events[0];
        gaps.push(`Nothing in your closet is dressy enough for ${main?.title ?? "the evening"} on ${formatDay(d.date)}.`);
      }
    }
  }

  const noLayer = (cond: (d: PlannedDay) => boolean) =>
    days.filter((d) => cond(d) && !d.day.look.outer && !d.evening.look.outer).map((d) => d.date);
  const rainy = noLayer((d) => (d.weather?.precip ?? 0) >= 2);
  if (rainy.length > 0) gaps.push(`Rain is likely on ${listDates(rainy)}, and no jacket is planned. A rain layer would help.`);
  const cold = noLayer((d) => !!d.weather && packsFor(d.weather).day === "Cold" && (d.weather.precip ?? 0) < 2);
  if (cold.length > 0) gaps.push(`It will be cold on ${listDates(cold)}, and no coat is planned. Bring a warm layer.`);
  const noShoes = slots.filter((s) => !isEmptyLook(s.look) && !s.look.shoes).length;
  if (noShoes > 0) gaps.push("Some outfits have no shoes. Add a pair to your closet.");

  return { groups, total: wears.size, gaps };
}

// ── Saving on the device ─────────────────────────────────────────────────────

export interface SavedSlot {
  part: DayPart;
  formality: number;
  lookFormality?: number;
  why: string;
  events: ItineraryEvent[];
  itemIds: string[];
}

export interface SavedDay {
  date: string;
  place: string;
  weather?: DayWeather;
  day: SavedSlot;
  evening: SavedSlot;
}

export interface SavedPlan {
  id: string;
  createdAt: number;
  name: string;
  days: SavedDay[];
}

function saveSlot(slot: PlannedSlot): SavedSlot {
  return {
    part: slot.part,
    formality: slot.formality,
    lookFormality: slot.lookFormality,
    why: slot.why,
    events: slot.events,
    itemIds: lookItems(slot.look).map((i) => i.id),
  };
}

export function toSavedDays(days: PlannedDay[]): SavedDay[] {
  return days.map((d) => ({ date: d.date, place: d.place, weather: d.weather, day: saveSlot(d.day), evening: saveSlot(d.evening) }));
}

export function lookFromIds(ids: string[], items: Item[]): Look {
  const look: Look = {};
  for (const id of ids) {
    const item = items.find((i) => i.id === id);
    if (!item) continue; // deleted since the plan was made
    if (item.category === "Outerwear") look.outer = item;
    else if (isTopLike(item)) look.top = item;
    else if (item.category === "Bottoms") look.bottom = item;
    else if (item.category === "Shoes") look.shoes = item;
    else if (item.category === "Accessories") look.accessory = item;
  }
  return look;
}

export function hydrateDays(days: SavedDay[], items: Item[]): PlannedDay[] {
  const slot = (s: SavedSlot): PlannedSlot => ({
    part: s.part,
    formality: s.formality,
    lookFormality: s.lookFormality,
    why: s.why,
    events: s.events,
    look: lookFromIds(s.itemIds, items),
  });
  return days.map((d) => ({ date: d.date, place: d.place, weather: d.weather, day: slot(d.day), evening: slot(d.evening) }));
}

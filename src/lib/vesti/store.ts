import { useEffect, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { httpUrlOrNull } from "@/lib/safe-url";
import {
  setDbUser,
  fetchUserData,
  dbUpsertItem,
  dbDeleteItem,
  dbUpsertFolder,
  dbDeleteFolder,
  dbUpsertWish,
  dbDeleteWish,
} from "./db";
import { todayISO, wearLog } from "./wear-log";
import { mergePlanIntoFolder, type MergeResult } from "./itinerary-merge";
import { placeLookOnDay } from "./trip-days";
import type { SavedDay } from "./itinerary-plan";
import { correctAccessoryCategory, correctKnitCategory } from "./categorize";
import { applyAttributeCache, rememberAttributes, type ItemAttributes } from "./attributes";
import {
  applyWishExtras,
  cleanProductTitle,
  inferWishDetails,
  rememberWishExtras,
  type WishDetails,
} from "./wish-details";
import sweater from "@/assets/item-sweater.jpg";
import dress from "@/assets/item-dress.jpg";
import trench from "@/assets/item-trench.jpg";
import boots from "@/assets/item-boots.jpg";
import folderBeach from "@/assets/folder-beach.jpg";
import folderWork from "@/assets/folder-work.jpg";
import trousers from "@/assets/item-trousers.jpg";
import shirt from "@/assets/item-shirt.jpg";
import jeans from "@/assets/item-jeans.jpg";
import bag from "@/assets/item-bag.jpg";
import sneakers from "@/assets/item-sneakers.jpg";
import sunglasses from "@/assets/item-sunglasses.jpg";
import skirt from "@/assets/item-skirt.jpg";
import blazer from "@/assets/item-blazer.jpg";
import outfitBlouse from "@/assets/outfit-blouse.jpg";
import outfitTrousers from "@/assets/outfit-trousers.jpg";
import outfitJewelry from "@/assets/outfit-jewelry.jpg";
import slipButter from "@/assets/item-slip-butter.jpg";
import bagChocolate from "@/assets/item-bag-chocolate.jpg";
import knitSet from "@/assets/item-knit-set.jpg";
import flatsRed from "@/assets/item-flats-red.jpg";
import sequinMini from "@/assets/item-sequin-mini.jpg";
import denimMaxi from "@/assets/item-denim-maxi.jpg";
import blazerSage from "@/assets/item-blazer-sage.jpg";
import crochetTop from "@/assets/item-crochet-top.jpg";
import heelsBlack from "@/assets/item-heels-black.jpg";
import necklaces from "@/assets/item-necklaces.jpg";
import leatherSkirt from "@/assets/item-leather-skirt.jpg";
import strawHat from "@/assets/item-straw-hat.jpg";
import wishCelineLuggage from "@/assets/wish-celine-luggage.jpg";
import sandalsTan from "@/assets/item-sandals-tan.jpg";
import topcoatCamel from "@/assets/item-topcoat-camel.jpg";
import scarfCream from "@/assets/item-scarf-cream.jpg";
import turtleneckCream from "@/assets/item-turtleneck-cream.jpg";
import skiSweater from "@/assets/item-ski-sweater.jpg";
import sundress from "@/assets/item-sundress.jpg";
import leatherPants from "@/assets/item-leather-pants.jpg";
import shearlingDenim from "@/assets/item-shearling-denim.jpg";
import vaultLace from "@/assets/item-vault-lace.jpg";
import vaultTee from "@/assets/item-vault-tee.jpg";
import vaultCoat from "@/assets/item-vault-coat.jpg";
import departingSequin from "@/assets/item-departing-sequin.jpg";
import departingJeans from "@/assets/item-departing-jeans.jpg";
import departingPuffer from "@/assets/item-departing-puffer.jpg";

export type Category = "Tops" | "Bottoms" | "Dresses" | "Sweaters" | "Shoes" | "Accessories" | "Outerwear";
export const CATEGORIES: Category[] = ["Tops", "Bottoms", "Dresses", "Sweaters", "Shoes", "Accessories", "Outerwear"];

export type Season = "Warm" | "Cold" | "Year-round";
export const SEASONS: Season[] = ["Warm", "Cold", "Year-round"];

export const POPULAR_BRANDS: string[] = [
  "& Other Stories", "A.P.C.", "Acne Studios", "Agolde", "Anine Bing",
  "Aquazzura", "Aritzia", "ARKET", "Ba&sh", "Balenciaga",
  "Banana Republic", "Bottega Veneta", "Burberry", "By Malene Birger",
  "Celine", "Chanel", "Christian Louboutin", "Club Monaco", "Common Projects",
  "COS", "Demellier", "Diane von Furstenberg", "Dior", "DL1961",
  "Doên", "Equipment", "Everlane", "Faithfull the Brand", "Frame",
  "Frank & Eileen", "Free People", "Ganni", "Givenchy", "Gucci",
  "Hermès", "Isabel Marant", "J.Crew", "Jacquemus", "Janessa Leoné",
  "Kenzo", "Khaite", "Levi's", "Loewe", "Louis Vuitton",
  "Madewell", "Maison Margiela", "Mango", "Massimo Dutti", "Max Mara",
  "Mejuri", "Miu Miu", "Nanushka", "Nili Lotan", "Officine Générale",
  "Polène", "Polo Ralph Lauren", "Prada", "Rag & Bone", "Réalisation Par",
  "Reformation", "Rhode", "Rotate", "Saint Laurent", "Sandy Liang",
  "Sandro", "Sea New York", "Sézane", "Sir.", "Sophie Buhai",
  "The Row", "Theory", "Tibi", "Tom Ford", "Tommy Hilfiger",
  "Toteme", "Uniqlo", "Valentino", "Versace", "Vince",
  "Vintage", "Zara",
];

export type ItemStatus = "active" | "archived" | "departing" | "vault";

export interface MemoryMeta {
  story: string;
  occasion?: string;
  person?: string;
}

export type DepartingIntent = "sell" | "giveaway" | "donate";

export interface DepartingMeta {
  intent: DepartingIntent;
  listed?: boolean;
  price?: string;
  notes?: string;
}

export interface Item {
  id: string;
  name: string;
  brand?: string;
  color?: string;
  category: Category;
  season: Season;
  image: string;
  createdAt: number;
  status?: ItemStatus;
  favorite?: boolean;
  memory?: MemoryMeta;
  departing?: DepartingMeta;
  /** How dressy, warm, patterned and fitted the piece is. Filled in by the AI or by word rules. */
  attributes?: ItemAttributes;
}

/** Returns the effective status, defaulting to "active" for legacy items. */
export function itemStatus(i: Item): ItemStatus {
  return i.status ?? "active";
}

export interface Folder {
  id: string;
  name: string;
  cover?: string;
  itemIds: string[];
  createdAt: number;
  destination?: string;
  startDate?: string; // YYYY-MM-DD
  endDate?: string;   // YYYY-MM-DD
  dayAssignments?: Record<string, string[]>; // date (YYYY-MM-DD) -> itemIds for daytime
  nightAssignments?: Record<string, string[]>; // date (YYYY-MM-DD) -> itemIds for evening
}

export type DaySlot = "day" | "night";

interface ClosetState {
  items: Item[];
  folders: Folder[];
  wishlist: WishItem[];
}

export interface WishItem {
  id: string;
  url: string;
  title: string;
  image?: string;
  brand?: string;
  description?: string;
  price?: string;
  /** Category, colour, season and ratings, so the piece is complete when it moves to the closet. */
  details?: WishDetails;
  createdAt: number;
}


const KEY = "vesti.closet.v9";

const t = Date.now();
const seed: ClosetState = {
  items: [
    // Tops
    { id: "i1", name: "Ribbed Cashmere Knit", brand: "The Row", color: "Sage", category: "Tops", season: "Cold", image: sweater, createdAt: t - 5e7 },
    { id: "i2", name: "Satin Slip Midi", brand: "Toteme", color: "Mint", category: "Tops", season: "Warm", image: dress, createdAt: t - 4.9e7 },
    { id: "i3", name: "Poplin Button-Down", brand: "Frank & Eileen", color: "Ivory", category: "Tops", season: "Year-round", image: shirt, createdAt: t - 4.8e7 },
    { id: "i4", name: "Silk Charmeuse Blouse", brand: "Vince", color: "Champagne", category: "Tops", season: "Year-round", image: outfitBlouse, createdAt: t - 4.7e7 },
    { id: "i6", name: "Merino Turtleneck", brand: "Everlane", color: "Cream", category: "Tops", season: "Cold", image: turtleneckCream, createdAt: t - 4.5e7 },
    { id: "i21", name: "Butter Silk Slip Dress", brand: "Réalisation Par", color: "Butter", category: "Tops", season: "Warm", image: slipButter, createdAt: t - 4.45e7 },
    { id: "i22", name: "Crochet Halter Crop", brand: "Sir.", color: "Ivory", category: "Tops", season: "Warm", image: crochetTop, createdAt: t - 4.4e7 },
    { id: "i23", name: "Ribbed Knit Set", brand: "Faithfull the Brand", color: "Cream", category: "Tops", season: "Year-round", image: knitSet, createdAt: t - 4.35e7 },
    { id: "i24", name: "Sequin Mini Dress", brand: "Rotate", color: "Onyx", category: "Tops", season: "Year-round", image: sequinMini, createdAt: t - 4.32e7 },

    // Bottoms
    { id: "i7", name: "Cream Wide-Leg Trousers", brand: "Toteme", color: "Cream", category: "Bottoms", season: "Year-round", image: trousers, createdAt: t - 4.3e7 },
    { id: "i8", name: "Straight Vintage Denim", brand: "Agolde", color: "Indigo", category: "Bottoms", season: "Year-round", image: jeans, createdAt: t - 4.28e7 },
    { id: "i9", name: "Pleated Midi Skirt", brand: "Reformation", color: "Sage", category: "Bottoms", season: "Warm", image: skirt, createdAt: t - 4.26e7 },
    { id: "i10", name: "Tailored Trouser", brand: "Khaite", color: "Charcoal", category: "Bottoms", season: "Cold", image: outfitTrousers, createdAt: t - 4.24e7 },
    { id: "i25", name: "Denim Maxi Skirt", brand: "DL1961", color: "Light Wash", category: "Bottoms", season: "Year-round", image: denimMaxi, createdAt: t - 4.22e7 },
    { id: "i26", name: "Leather Mini Skirt", brand: "Reformation", color: "Black", category: "Bottoms", season: "Year-round", image: leatherSkirt, createdAt: t - 4.2e7 },

    // Outerwear
    { id: "i11", name: "Double-Breasted Trench", brand: "Burberry", color: "Camel", category: "Outerwear", season: "Year-round", image: trench, createdAt: t - 4.18e7 },
    { id: "i12", name: "Ivory Wool Blazer", brand: "Anine Bing", color: "Ivory", category: "Outerwear", season: "Year-round", image: blazer, createdAt: t - 4.16e7 },
    { id: "i13", name: "Wool Topcoat", brand: "Max Mara", color: "Camel", category: "Outerwear", season: "Cold", image: topcoatCamel, createdAt: t - 4.14e7 },
    { id: "i27", name: "Sage Linen Blazer", brand: "Reformation", color: "Sage", category: "Outerwear", season: "Warm", image: blazerSage, createdAt: t - 4.12e7 },

    // Shoes
    { id: "i14", name: "Pointed Ankle Boots", brand: "Khaite", color: "Espresso", category: "Shoes", season: "Cold", image: boots, createdAt: t - 4.1e7 },
    { id: "i15", name: "Leather Sneakers", brand: "Common Projects", color: "White", category: "Shoes", season: "Year-round", image: sneakers, createdAt: t - 4.08e7 },
    { id: "i16", name: "Strappy Sandals", brand: "The Row", color: "Tan", category: "Shoes", season: "Warm", image: sandalsTan, createdAt: t - 4.06e7 },
    { id: "i28", name: "Ribbon Ballet Flats", brand: "Sandy Liang", color: "Red", category: "Shoes", season: "Year-round", image: flatsRed, createdAt: t - 4.04e7 },
    { id: "i29", name: "Lace-Up Stiletto Sandals", brand: "Aquazzura", color: "Black", category: "Shoes", season: "Warm", image: heelsBlack, createdAt: t - 4.02e7 },

    // Accessories
    { id: "i17", name: "Structured Mini Bag", brand: "Polène", color: "Sage", category: "Accessories", season: "Year-round", image: bag, createdAt: t - 4e7 },
    { id: "i18", name: "Tortoise Sunglasses", brand: "Celine", color: "Tortoise", category: "Accessories", season: "Warm", image: sunglasses, createdAt: t - 3.98e7 },
    { id: "i19", name: "Gold Hoop Earrings", brand: "Mejuri", color: "Gold", category: "Accessories", season: "Year-round", image: outfitJewelry, createdAt: t - 3.96e7 },
    { id: "i20", name: "Cashmere Scarf", brand: "Acne Studios", color: "Cream", category: "Accessories", season: "Cold", image: scarfCream, createdAt: t - 3.94e7 },
    { id: "i30", name: "Chocolate Chain Bag", brand: "Demellier", color: "Chocolate", category: "Accessories", season: "Year-round", image: bagChocolate, createdAt: t - 3.92e7 },
    { id: "i31", name: "Layered Gold & Pearl Set", brand: "Sophie Buhai", color: "Gold", category: "Accessories", season: "Year-round", image: necklaces, createdAt: t - 3.9e7 },
    { id: "i32", name: "Wide-Brim Straw Hat", brand: "Janessa Leoné", color: "Natural", category: "Accessories", season: "Warm", image: strawHat, createdAt: t - 3.88e7 },

    // Archived — paused, between seasons or sizes
    { id: "a1", name: "Alpine Cable Knit", brand: "Sézane", color: "Burgundy", category: "Tops", season: "Cold", image: skiSweater, createdAt: t - 3.8e7, status: "archived" },
    { id: "a2", name: "Peach Floral Sundress", brand: "Doên", color: "Peach", category: "Tops", season: "Warm", image: sundress, createdAt: t - 3.78e7, status: "archived" },
    { id: "a3", name: "Cognac Leather Pant", brand: "Nili Lotan", color: "Cognac", category: "Bottoms", season: "Cold", image: leatherPants, createdAt: t - 3.76e7, status: "archived" },
    { id: "a4", name: "Shearling Denim Jacket", brand: "Levi's Made & Crafted", color: "Indigo", category: "Outerwear", season: "Cold", image: shearlingDenim, createdAt: t - 3.74e7, status: "archived" },

    // Departing — leaving the wardrobe: sell, giveaway, or donate
    { id: "d1", name: "Black Sequin Mini", brand: "Rotate", color: "Black", category: "Tops", season: "Year-round", image: departingSequin, createdAt: t - 3.72e7, status: "departing", departing: { intent: "sell", listed: true, price: "£85", notes: "Listed on Vinted — worn twice." } },
    { id: "d2", name: "Indigo Straight Jeans", brand: "Levi's", color: "Indigo", category: "Bottoms", season: "Year-round", image: departingJeans, createdAt: t - 3.71e7, status: "departing", departing: { intent: "giveaway", notes: "Promised to Maya — pickup this weekend." } },
    { id: "d3", name: "Cropped Sage Puffer", brand: "Ganni", color: "Sage", category: "Outerwear", season: "Cold", image: departingPuffer, createdAt: t - 3.7e7, status: "departing", departing: { intent: "donate", notes: "Bag for the charity shop run." } },

    // Memory Vault — kept for what they meant
    { id: "v1", name: "Ivory Lace Slip", brand: "Vintage", color: "Ivory", category: "Tops", season: "Warm", image: vaultLace, createdAt: t - 3.68e7, status: "vault", memory: { story: "Mum's rehearsal dinner dress from 1989. She handed it to me the morning of my own.", occasion: "Wedding weekend", person: "Mum" } },
    { id: "v2", name: "Faded Tour Tee", brand: "Vintage", color: "Washed Black", category: "Tops", season: "Year-round", image: vaultTee, createdAt: t - 3.66e7, status: "vault", memory: { story: "First concert with Liv. We slept in the car and woke up sunburnt and happy.", occasion: "Summer '19", person: "Liv" } },
    { id: "v3", name: "Heirloom Camel Coat", brand: "Aquascutum", color: "Camel", category: "Outerwear", season: "Cold", image: vaultCoat, createdAt: t - 3.64e7, status: "vault", memory: { story: "Grandma's. Still smells faintly like her perfume in the lining.", person: "Grandma Rose" } },
  ],
  folders: (() => {
    const today = new Date();
    const fmt = (d: Date) => d.toISOString().slice(0, 10);
    const inDays = (n: number) => { const d = new Date(today); d.setDate(d.getDate() + n); return fmt(d); };
    return [
      {
        id: "f1",
        name: "Cannes Trip",
        cover: folderBeach,
        itemIds: ["i21", "i22", "i9", "i29", "i18", "i30", "i32"],
        createdAt: t - 1e7,
        destination: "Cannes",
        startDate: inDays(3),
        endDate: inDays(7),
      },
      { id: "f2", name: "Work Capsule", cover: folderWork, itemIds: ["i3", "i7", "i12", "i15", "i27", "i30"], createdAt: t - 9e6 },
      {
        id: "f3",
        name: "Bridal Weekend",
        itemIds: ["i4", "i12", "i29", "i31", "i17", "i23"],
        createdAt: t - 8e6,
      },
      {
        id: "f4",
        name: "Bachelorette Trip",
        itemIds: ["i24", "i21", "i26", "i29", "i28", "i30", "i31", "i18"],
        createdAt: t - 7e6,
        destination: "Miami",
        startDate: inDays(14),
        endDate: inDays(17),
      },
    ];
  })(),
  wishlist: [
    {
      id: "w-seed-celine-teen",
      url: "https://www.celine.com/en-us/celine-shop-women/bags-and-small-leather-goods/teen-luggage/",
      title: "Teen Luggage in Grained Calfskin",
      brand: "Celine",
      image: wishCelineLuggage,
      description: "Iconic Teen Luggage handbag in supple tan grained calfskin.",
      createdAt: t - 1e6,
    },
  ],
};


/**
 * Bags and jewelry saved before the shared categorizer existed could land under
 * Tops, which then offers a purse as the top half of an outfit. This runs once
 * per closet — after that a hand-picked category always wins.
 */
function repairCategories(items: Item[]): Item[] {
  return items.map((i) => {
    const category = correctKnitCategory(i.name, correctAccessoryCategory(i.name, i.category));
    return category === i.category ? i : { ...i, category };
  });
}

const REPAIR_KEY = "clem.closet.categoryRepair.v2";

function repairDone(scope: string): boolean {
  if (typeof window === "undefined") return true;
  try {
    return localStorage.getItem(`${REPAIR_KEY}.${scope}`) === "done";
  } catch {
    return true;
  }
}

function markRepairDone(scope: string) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(`${REPAIR_KEY}.${scope}`, "done");
  } catch {
    /* non-fatal */
  }
}

function load(): ClosetState {
  if (typeof window === "undefined") return seed;
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return seed;
    const parsed = JSON.parse(raw) as Partial<ClosetState>;
    const merged = { items: seed.items, folders: seed.folders, wishlist: [], ...parsed };
    if (repairDone("local")) return merged;
    return { ...merged, items: repairCategories(merged.items) };
  } catch {
    return seed;
  }
}

let state: ClosetState = typeof window !== "undefined" ? load() : seed;
const listeners = new Set<() => void>();

function persist() {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    // localStorage quota exceeded — strip base64 images from user-added items and retry
    const stripped = {
      ...state,
      items: state.items.map((i) =>
        i.image.startsWith("data:") ? { ...i, image: "" } : i,
      ),
    };
    try { localStorage.setItem(KEY, JSON.stringify(stripped)); } catch { /* give up */ }
  }
  listeners.forEach((l) => l());
}

function setState(next: ClosetState) {
  state = next;
  persist();
}

/** Persisted state is read once per session, not on every component mount. */
let didHydrate = false;

function hydrateFromStorage() {
  setState(load());
  // The repaired items are now persisted, so the one-time pass is spent.
  markRepairDone("local");
}

export const closet = {
  subscribe(cb: () => void) {
    listeners.add(cb);
    return () => listeners.delete(cb);
  },
  get() {
    return state;
  },
  /** Called by AuthProvider when user logs in/out. Loads cloud data into the store. */
  async syncUser(userId: string | null) {
    setDbUser(userId);
    // The cloud snapshot is authoritative — keep a later mount from re-reading
    // localStorage over the top of it.
    didHydrate = true;
    if (!userId) {
      // Signed out — restore seed/local data
      hydrateFromStorage();
      return;
    }
    let data: Awaited<ReturnType<typeof fetchUserData>>;
    try {
      data = await fetchUserData(userId);
    } catch (e) {
      console.error("[Clem] load closet failed:", e instanceof Error ? e.message : "network error");
      toast.error("Couldn't load your closet from the server. Showing what's on this device.", { id: "clem-load-error" });
      return;
    }
    if (data.error) {
      // Keep the local copy rather than replacing it with an empty closet.
      console.error("[Clem] load closet failed:", data.error);
      toast.error(`Couldn't load your closet (${data.error}). Showing what's on this device.`, { id: "clem-load-error" });
      return;
    }
    const scope = `cloud.${userId}`;
    const needsRepair = !repairDone(scope);
    // Authenticated users always see only their own items (empty closet for new users)
    const items = applyAttributeCache(needsRepair ? repairCategories(data.items) : data.items);
    setState({ items, folders: data.folders, wishlist: applyWishExtras(data.wishlist) });
    if (needsRepair) {
      // Write refiled items back so the correction follows the user across devices
      items.forEach((item, i) => { if (item !== data.items[i]) dbUpsertItem(item); });
      markRepairDone(scope);
    }
  },
  addItem(input: Omit<Item, "id" | "createdAt">, opts: { saveToCloud?: boolean } = {}) {
    const item: Item = { status: "active", ...input, id: crypto.randomUUID(), createdAt: Date.now() };
    setState({ ...state, items: [item, ...state.items] });
    if (item.attributes) rememberAttributes(item.id, item.attributes);
    if (opts.saveToCloud !== false) dbUpsertItem(item);
    return item;
  },
  /** Stores the AI's description of a piece, on this device and in the cloud. */
  setAttributes(id: string, attributes: ItemAttributes) {
    setState({ ...state, items: state.items.map((i) => (i.id === id ? { ...i, attributes } : i)) });
    rememberAttributes(id, attributes);
    const updated = state.items.find((i) => i.id === id);
    if (updated) dbUpsertItem(updated);
  },
  /** Removes an item that was never saved to the cloud, so there is nothing to delete remotely. */
  discardItem(id: string) {
    setState({ ...state, items: state.items.filter((i) => i.id !== id) });
  },
  updateItem(id: string, patch: Partial<Pick<Item, "name" | "brand" | "color" | "category" | "season" | "image">>) {
    // Editing what the piece is makes its description stale, so it is worked out again.
    const redescribe = "name" in patch || "color" in patch || "category" in patch || "season" in patch;
    setState({
      ...state,
      items: state.items.map((i) =>
        i.id === id ? { ...i, ...patch, ...(redescribe ? { attributes: undefined } : {}) } : i,
      ),
    });
    if (redescribe) rememberAttributes(id, undefined);
    const updated = state.items.find((i) => i.id === id);
    if (updated) dbUpsertItem({ ...updated, ...patch });
  },
  setItemStatus(id: string, status: ItemStatus, extras?: { memory?: MemoryMeta; departing?: DepartingMeta }) {
    setState({
      ...state,
      items: state.items.map((i) =>
        i.id === id
          ? {
              ...i,
              status,
              memory: status === "vault" ? (extras?.memory ?? i.memory) : undefined,
              departing: status === "departing" ? (extras?.departing ?? i.departing) : undefined,
            }
          : i,
      ),
    });
    const updated = state.items.find((i) => i.id === id);
    if (updated) dbUpsertItem({ ...updated, status, memory: status === "vault" ? (extras?.memory ?? updated.memory) : undefined, departing: status === "departing" ? (extras?.departing ?? updated.departing) : undefined });
  },
  toggleFavorite(id: string) {
    const item = state.items.find((i) => i.id === id);
    if (!item) return;
    const next = { ...item, favorite: !item.favorite };
    setState({ ...state, items: state.items.map((i) => i.id === id ? next : i) });
    dbUpsertItem(next);
  },
  updateMemory(id: string, memory: MemoryMeta) {
    setState({
      ...state,
      items: state.items.map((i) => (i.id === id ? { ...i, memory } : i)),
    });
    const updated = state.items.find((i) => i.id === id);
    if (updated) dbUpsertItem({ ...updated, memory });
  },
  updateDeparting(id: string, departing: DepartingMeta) {
    setState({
      ...state,
      items: state.items.map((i) => (i.id === id ? { ...i, departing } : i)),
    });
    const updated = state.items.find((i) => i.id === id);
    if (updated) dbUpsertItem({ ...updated, departing });
  },
  removeItem(id: string) {
    setState({
      ...state,
      items: state.items.filter((i) => i.id !== id),
      folders: state.folders.map((f) => {
        const strip = (rec?: Record<string, string[]>) =>
          rec ? Object.fromEntries(Object.entries(rec).map(([d, ids]) => [d, ids.filter((x) => x !== id)])) : undefined;
        return {
          ...f,
          itemIds: f.itemIds.filter((x) => x !== id),
          dayAssignments: strip(f.dayAssignments),
          nightAssignments: strip(f.nightAssignments),
        };
      }),
    });
    dbDeleteItem(id);
  },

  /**
   * Puts a whole look on one day of a trip, in its daytime or evening slot. Anything already on that
   * slot stays. The pieces also join the trip, and count as worn when the day is today or earlier.
   */
  addLookToDay(folderId: string, date: string, slot: DaySlot, itemIds: string[]) {
    const folder = state.folders.find((f) => f.id === folderId);
    if (!folder || itemIds.length === 0) return;
    const { folder: updated, added } = placeLookOnDay(folder, date, slot, itemIds);
    setState({ ...state, folders: state.folders.map((f) => (f.id === folderId ? updated : f)) });
    if (added.length > 0 && date <= todayISO()) wearLog.log({ date, itemIds: added });
    dbUpsertFolder(updated);
  },

  toggleItemOnDay(folderId: string, date: string, itemId: string, slot: DaySlot = "day") {
    const folder = state.folders.find((f) => f.id === folderId);
    if (!folder) return;
    const key = slot === "night" ? "nightAssignments" : "dayAssignments";
    const existing = (folder[key] as Record<string, string[]> | undefined)?.[date] ?? [];
    const isAdding = !existing.includes(itemId);
    setState({
      ...state,
      folders: state.folders.map((f) => {
        if (f.id !== folderId) return f;
        const rec = { ...((f[key] as Record<string, string[]> | undefined) ?? {}) };
        const day = rec[date] ?? [];
        rec[date] = isAdding ? [...day, itemId] : day.filter((x) => x !== itemId);
        const itemIds = isAdding && !f.itemIds.includes(itemId) ? [...f.itemIds, itemId] : f.itemIds;
        return { ...f, itemIds, [key]: rec };
      }),
    });
    // Planning a future day is not wearing it, so only today and past days go in the wear history.
    if (isAdding && date <= todayISO()) wearLog.log({ date, itemIds: [itemId] });
    const updated = state.folders.find((f) => f.id === folderId);
    if (updated) dbUpsertFolder(updated);
  },
  createFolder(name: string) {
    const folder: Folder = { id: crypto.randomUUID(), name, itemIds: [], createdAt: Date.now() };
    setState({ ...state, folders: [folder, ...state.folders] });
    dbUpsertFolder(folder);
    return folder;
  },
  toggleItemInFolder(folderId: string, itemId: string) {
    setState({
      ...state,
      folders: state.folders.map((f) =>
        f.id === folderId
          ? { ...f, itemIds: f.itemIds.includes(itemId) ? f.itemIds.filter((x) => x !== itemId) : [...f.itemIds, itemId] }
          : f,
      ),
    });
    const updated = state.folders.find((f) => f.id === folderId);
    if (updated) dbUpsertFolder(updated);
  },
  addItemsToFolder(folderId: string, itemIds: string[]) {
    setState({
      ...state,
      folders: state.folders.map((f) =>
        f.id === folderId
          ? { ...f, itemIds: Array.from(new Set([...f.itemIds, ...itemIds])) }
          : f,
      ),
    });
    const updated = state.folders.find((f) => f.id === folderId);
    if (updated) dbUpsertFolder(updated);
  },
  deleteFolder(id: string) {
    setState({ ...state, folders: state.folders.filter((f) => f.id !== id) });
    dbDeleteFolder(id);
  },
  updateFolder(id: string, patch: Partial<Pick<Folder, "name" | "destination" | "startDate" | "endDate">>) {
    setState({
      ...state,
      folders: state.folders.map((f) => (f.id === id ? { ...f, ...patch } : f)),
    });
    const updated = state.folders.find((f) => f.id === id);
    if (updated) dbUpsertFolder({ ...updated, ...patch });
  },
  /**
   * Adds the looks of an itinerary plan to a trip: each day's daytime and evening look, for the
   * days inside the trip's dates. A day the user already pinned pieces to is left as it is.
   * Returns what happened, or null if the folder doesn't exist.
   */
  applyPlanToFolder(folderId: string, planDays: SavedDay[]): MergeResult | null {
    const folder = state.folders.find((f) => f.id === folderId);
    if (!folder) return null;
    const result = mergePlanIntoFolder(folder, planDays, new Set(state.items.map((i) => i.id)));
    if (result.appliedLooks === 0) return result;
    setState({ ...state, folders: state.folders.map((f) => (f.id === folderId ? result.folder : f)) });
    dbUpsertFolder(result.folder);
    return result;
  },
  addWish(input: Omit<WishItem, "id" | "createdAt">) {
    // Only real web links are saved, so a wishlist entry can never become a javascript:/data: link.
    const url = httpUrlOrNull(input.url);
    if (!url) return null;
    // Dedupe by URL
    if (state.wishlist.some((w) => w.url === url)) return null;
    const w: WishItem = { ...input, url, id: crypto.randomUUID(), createdAt: Date.now() };
    // Work out category, colour, season and ratings now, so the piece is complete later.
    w.details = input.details ?? inferWishDetails(w);
    setState({ ...state, wishlist: [w, ...(state.wishlist ?? [])] });
    rememberWishExtras(w.id, { price: w.price, details: w.details });
    dbUpsertWish(w);
    return w;
  },
  removeWish(id: string) {
    setState({ ...state, wishlist: (state.wishlist ?? []).filter((w) => w.id !== id) });
    rememberWishExtras(id, undefined);
    dbDeleteWish(id);
  },
  updateWish(id: string, patch: Partial<Pick<WishItem, "image" | "title" | "brand" | "description" | "price" | "details">>) {
    const updated = (state.wishlist ?? []).map((w) => {
      if (w.id !== id) return w;
      const next = { ...w, ...patch };
      // A new title or description can change what the piece is, so the guess is redone
      // (unless the caller supplied details, such as the AI's).
      if (!("details" in patch) && ("title" in patch || "description" in patch)) next.details = inferWishDetails(next);
      return next;
    });
    setState({ ...state, wishlist: updated });
    const w = updated.find((x) => x.id === id);
    if (w) {
      rememberWishExtras(id, { price: w.price, details: w.details });
      dbUpsertWish(w);
    }
  },
  hasWishUrl(url: string) {
    return (state.wishlist ?? []).some((w) => w.url === url);
  },
  /**
   * Moves a wishlist entry into the closet with everything it needs: a clean name, brand,
   * category, colour, season, the photo, and the ratings of how dressy and warm it is.
   * Anything the caller overrides replaces the guess.
   */
  promoteWishToCloset(
    id: string,
    overrides: Partial<Pick<Item, "category" | "season" | "color" | "name" | "brand">> = {},
  ): Item | null {
    const w = (state.wishlist ?? []).find((x) => x.id === id);
    if (!w) return null;
    const details = w.details ?? inferWishDetails(w);
    const category = overrides.category ?? details.category;
    const season = overrides.season ?? details.season;
    const color = overrides.color ?? details.color;
    // The ratings were worked out for the original category, colour and season.
    const unchanged = category === details.category && season === details.season && color === details.color;
    const image = w.image ?? "";
    const item = closet.addItem(
      {
        name: overrides.name ?? cleanProductTitle(w.title, w.url, w.brand),
        brand: overrides.brand ?? w.brand,
        color,
        category,
        season,
        image,
        attributes: unchanged ? details.attributes : undefined,
      },
      // A photo held on this device is uploaded first, and the item is saved when that is done.
      { saveToCloud: !image.startsWith("data:") },
    );
    setState({ ...state, wishlist: state.wishlist.filter((x) => x.id !== id) });
    rememberWishExtras(id, undefined);
    dbDeleteWish(id);
    return item;
  },
};


export function useCloset() {
  const [hydrated, setHydrated] = useState(didHydrate);
  useEffect(() => {
    // Read persisted state once per session. Re-reading it on every mount would
    // replace live state — including edits and cloud-synced items — with an
    // older localStorage snapshot, so saved changes appeared to revert.
    if (!didHydrate) {
      didHydrate = true;
      hydrateFromStorage();
    }
    setHydrated(true);
  }, []);
  const snap = useSyncExternalStore(
    (cb) => closet.subscribe(cb),
    () => state,
    () => seed,
  );
  return { ...snap, hydrated };
}

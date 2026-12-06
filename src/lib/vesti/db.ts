/**
 * Supabase persistence layer for the closet store.
 * All functions are fire-and-forget safe — callers don't need to await them.
 */
import { supabase } from "@/lib/supabase";
import { toast } from "sonner";
import { httpUrlOrNull } from "@/lib/safe-url";
import type { Item, Folder, WishItem } from "./store";

// ── Row mappers ──────────────────────────────────────────────────────────────

function itemToRow(item: Item, userId: string, withAttributes = true) {
  return {
    id: item.id,
    user_id: userId,
    name: item.name,
    brand: item.brand ?? null,
    color: item.color ?? null,
    category: item.category,
    season: item.season,
    image: item.image,
    created_at: item.createdAt,
    status: item.status ?? "active",
    favorite: item.favorite ?? false,
    memory: item.memory ?? null,
    departing: item.departing ?? null,
    ...(withAttributes ? { attributes: item.attributes ?? null } : {}),
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function rowToItem(row: any): Item {
  return {
    id: row.id,
    name: row.name,
    brand: row.brand ?? undefined,
    color: row.color ?? undefined,
    category: row.category,
    season: row.season,
    image: row.image,
    createdAt: row.created_at,
    status: row.status ?? "active",
    favorite: row.favorite ? true : undefined,
    memory: row.memory ?? undefined,
    departing: row.departing ?? undefined,
    attributes: row.attributes ?? undefined,
  };
}

function folderToRow(folder: Folder, userId: string) {
  return {
    id: folder.id,
    user_id: userId,
    name: folder.name,
    cover: folder.cover ?? null,
    item_ids: folder.itemIds,
    created_at: folder.createdAt,
    destination: folder.destination ?? null,
    start_date: folder.startDate ?? null,
    end_date: folder.endDate ?? null,
    day_assignments: folder.dayAssignments ?? null,
    night_assignments: folder.nightAssignments ?? null,
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function rowToFolder(row: any): Folder {
  return {
    id: row.id,
    name: row.name,
    cover: row.cover ?? undefined,
    itemIds: row.item_ids ?? [],
    createdAt: row.created_at,
    destination: row.destination ?? undefined,
    startDate: row.start_date ?? undefined,
    endDate: row.end_date ?? undefined,
    dayAssignments: row.day_assignments ?? undefined,
    nightAssignments: row.night_assignments ?? undefined,
  };
}

function wishToRow(wish: WishItem, userId: string, withExtras = true) {
  return {
    id: wish.id,
    user_id: userId,
    url: wish.url,
    title: wish.title,
    image: wish.image ?? null,
    brand: wish.brand ?? null,
    description: wish.description ?? null,
    created_at: wish.createdAt,
    ...(withExtras ? { price: wish.price ?? null, details: wish.details ?? null } : {}),
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function rowToWish(row: any): WishItem {
  return {
    id: row.id,
    url: row.url,
    title: row.title,
    image: row.image ?? undefined,
    brand: row.brand ?? undefined,
    description: row.description ?? undefined,
    price: row.price ?? undefined,
    details: row.details ?? undefined,
    createdAt: row.created_at,
  };
}

// ── Fetch all user data ──────────────────────────────────────────────────────

export async function fetchUserData(userId: string) {
  const [itemsRes, foldersRes, wishlistRes] = await Promise.all([
    supabase.from("items").select("*").eq("user_id", userId).order("created_at", { ascending: false }),
    supabase.from("folders").select("*").eq("user_id", userId).order("created_at", { ascending: false }),
    supabase.from("wishlist").select("*").eq("user_id", userId).order("created_at", { ascending: false }),
  ]);

  // A failed read must not look like an empty closet.
  const error = itemsRes.error?.message ?? foldersRes.error?.message ?? wishlistRes.error?.message ?? null;

  return {
    error,
    items: (itemsRes.data ?? []).map(rowToItem),
    folders: (foldersRes.data ?? []).map(rowToFolder),
    // Drop any saved row whose link is not a plain http(s) URL (it would render as a clickable link).
    wishlist: (wishlistRes.data ?? []).map(rowToWish).filter((w) => httpUrlOrNull(w.url) !== null),
  };
}

// ── Targeted writes ──────────────────────────────────────────────────────────
// Writes are still fire-and-forget for the UI (the local copy updates instantly), but a
// failure is no longer swallowed: it is logged and shown, so a closet that isn't reaching
// the server is noticed instead of silently vanishing on the next sync.

let _userId: string | null = null;
/** Set once the cloud reports it has no `attributes` column, so later saves skip it. */
let attributesColumnMissing = false;
/** Set once the cloud reports it has no `price` or `details` column on the wishlist. */
let wishExtrasColumnsMissing = false;

export function setDbUser(userId: string | null) {
  _userId = userId;
}

type DbResult = { error: { message: string } | null };

/** Refreshes an expired session first, runs the write, and reports any failure. */
function track(label: string, write: () => Promise<DbResult>): void {
  void (async () => {
    let message: string | null = null;
    try {
      await supabase.auth.getSession(); // refreshes the access token when it has expired
      const { error } = await write();
      if (error) message = error.message;
    } catch (e) {
      message = e instanceof Error && e.message ? e.message : "network error";
    }
    if (message) {
      console.error(`[Clem] ${label} failed: ${message}`);
      toast.error(`Couldn't save to your closet (${label}): ${message}`, { id: "clem-save-error", duration: 8000 });
    }
  })();
}

export function dbUpsertItem(item: Item) {
  if (!_userId) return;
  const withAttributes = !attributesColumnMissing;
  const row = itemToRow(item, _userId, withAttributes);
  track("save item", async () => {
    const res = await supabase.from("items").upsert(row);
    // Until the attributes column exists in the cloud, save everything else without it.
    if (withAttributes && res.error && /attributes/i.test(res.error.message)) {
      attributesColumnMissing = true;
      return supabase.from("items").upsert(itemToRow(item, _userId!, false));
    }
    return res;
  });
}

export function dbDeleteItem(id: string) {
  if (!_userId) return;
  const uid = _userId;
  track("delete item", () => supabase.from("items").eq("id", id).eq("user_id", uid).delete());
}

export function dbUpsertFolder(folder: Folder) {
  if (!_userId) return;
  const row = folderToRow(folder, _userId);
  track("save folder", () => supabase.from("folders").upsert(row));
}

export function dbDeleteFolder(id: string) {
  if (!_userId) return;
  const uid = _userId;
  track("delete folder", () => supabase.from("folders").eq("id", id).eq("user_id", uid).delete());
}

export function dbUpsertWish(wish: WishItem) {
  if (!_userId) return;
  const withExtras = !wishExtrasColumnsMissing;
  const row = wishToRow(wish, _userId, withExtras);
  track("save wishlist item", async () => {
    const res = await supabase.from("wishlist").upsert(row);
    // Until the price and details columns exist in the cloud, save everything else without them.
    if (withExtras && res.error && /price|details/i.test(res.error.message)) {
      wishExtrasColumnsMissing = true;
      return supabase.from("wishlist").upsert(wishToRow(wish, _userId!, false));
    }
    return res;
  });
}

export function dbDeleteWish(id: string) {
  if (!_userId) return;
  const uid = _userId;
  track("delete wishlist item", () => supabase.from("wishlist").eq("id", id).eq("user_id", uid).delete());
}

// ── Profile ───────────────────────────────────────────────────────────────────

export async function fetchUserProfile(userId: string): Promise<Record<string, unknown> | null> {
  const res = await supabase.from("profiles").select("data").eq("user_id", userId);
  const row = ((res.data ?? []) as Array<{ data?: Record<string, unknown> }>)[0];
  return row?.data ?? null;
}

export function dbUpsertProfile(profile: object) {
  if (!_userId) return;
  const row = { user_id: _userId, data: profile, updated_at: new Date().toISOString() };
  track("save profile", () => supabase.from("profiles").upsert(row));
}

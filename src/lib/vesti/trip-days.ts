// Puts a look on one day of a trip. Pure: returns the updated folder and the pieces that were newly
// added to that slot, so the store can save it and log wear.
import type { DaySlot, Folder } from "./store";

export interface PlaceResult {
  folder: Folder;
  /** Pieces that were not already on that slot. */
  added: string[];
}

export function placeLookOnDay(folder: Folder, date: string, slot: DaySlot, itemIds: string[]): PlaceResult {
  const key = slot === "night" ? "nightAssignments" : "dayAssignments";
  const rec = { ...((folder[key] as Record<string, string[]> | undefined) ?? {}) };
  const existing = rec[date] ?? [];
  const added = itemIds.filter((id) => !existing.includes(id));
  rec[date] = Array.from(new Set([...existing, ...itemIds]));
  const folderOut: Folder = {
    ...folder,
    itemIds: Array.from(new Set([...folder.itemIds, ...itemIds])),
    [key]: rec,
  };
  return { folder: folderOut, added };
}

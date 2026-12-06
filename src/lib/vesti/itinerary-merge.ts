// Adds a saved itinerary plan to a trip folder. Pure: takes a folder and returns the updated one.
// Nothing the user already pinned to a day is overwritten.
import type { Folder } from "./store";
import { primaryPlace } from "./itinerary";
import type { SavedDay } from "./itinerary-plan";

export interface MergeResult {
  folder: Folder;
  /** Days of the plan that fall inside the trip's dates. */
  matchedDays: number;
  totalDays: number;
  /** Looks written into the trip. */
  appliedLooks: number;
  /** Looks skipped because the user had already pinned pieces to that day. */
  keptLooks: number;
}

function sameIds(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((id) => b.includes(id));
}

export function mergePlanIntoFolder(folder: Folder, planDays: SavedDay[], validIds: ReadonlySet<string>): MergeResult {
  const first = planDays[0]?.date;
  const last = planDays[planDays.length - 1]?.date;

  // A trip with no dates yet takes the plan's dates and main place. One that has dates keeps them.
  const hasDates = Boolean(folder.startDate && folder.endDate);
  const startDate = hasDates ? folder.startDate! : first;
  const endDate = hasDates ? folder.endDate! : last;
  const destination = folder.destination || primaryPlace(planDays);

  const dayAssignments = { ...(folder.dayAssignments ?? {}) };
  const nightAssignments = { ...(folder.nightAssignments ?? {}) };
  const itemIds = new Set(folder.itemIds);
  let matchedDays = 0;
  let appliedLooks = 0;
  let keptLooks = 0;

  for (const d of planDays) {
    if (!startDate || !endDate || d.date < startDate || d.date > endDate) continue;
    matchedDays += 1;
    const put = (target: Record<string, string[]>, ids: string[]) => {
      const wanted = ids.filter((id) => validIds.has(id));
      if (wanted.length === 0) return;
      const existing = target[d.date] ?? [];
      if (existing.length > 0 && !sameIds(existing, wanted)) {
        keptLooks += 1;
        return;
      }
      target[d.date] = wanted;
      wanted.forEach((id) => itemIds.add(id));
      appliedLooks += 1;
    };
    put(dayAssignments, d.day.itemIds);
    put(nightAssignments, d.evening.itemIds);
  }

  return {
    folder: {
      ...folder,
      destination,
      startDate,
      endDate,
      itemIds: [...itemIds],
      dayAssignments,
      nightAssignments,
    },
    matchedDays,
    totalDays: planDays.length,
    appliedLooks,
    keptLooks,
  };
}

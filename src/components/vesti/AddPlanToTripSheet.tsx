import { useEffect, useMemo } from "react";
import { formatDay } from "@/lib/vesti/itinerary";
import { mergePlanIntoFolder } from "@/lib/vesti/itinerary-merge";
import type { SavedDay } from "@/lib/vesti/itinerary-plan";
import type { Folder, Item } from "@/lib/vesti/store";

interface Props {
  planName: string;
  days: SavedDay[];
  folders: Folder[];
  items: Item[];
  onPick: (folderId: string) => void;
  onCreate: () => void;
  onCancel: () => void;
}

/** Asks which trip to add the plan's looks to, and shows how many days of each trip it covers. */
export function AddPlanToTripSheet({ planName, days, folders, items, onPick, onCreate, onCancel }: Props) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCancel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onCancel]);

  const ids = useMemo(() => new Set(items.map((i) => i.id)), [items]);
  const rows = useMemo(
    () =>
      folders.map((f) => {
        const preview = mergePlanIntoFolder(f, days, ids);
        return { folder: f, preview };
      }),
    [folders, days, ids],
  );
  const range = days.length > 0 ? `${formatDay(days[0].date)} – ${formatDay(days[days.length - 1].date)}` : "";

  return (
    <div className="fixed inset-0 z-50 bg-ink/30 backdrop-blur-sm flex items-end justify-center animate-rise" onClick={onCancel}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Add to a trip"
        className="w-full max-w-md max-h-[85vh] overflow-y-auto bg-cream rounded-t-2xl pt-3 pb-[max(env(safe-area-inset-bottom),1.5rem)] px-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-ink/15" />
        <p className="text-[10px] uppercase tracking-[0.22em] text-mauve mb-1">Add to a trip</p>
        <h3 className="font-serif text-xl tracking-[0.04em] uppercase text-ink mb-1">{planName}</h3>
        <p className="text-xs text-ink/60 mb-4">
          {range}. Each day's daytime and evening looks are pinned to the trip. Days you already planned are left alone.
        </p>

        <button
          type="button"
          onClick={onCreate}
          className="w-full text-left rounded-2xl border border-dashed border-ink/30 px-4 py-3 mb-2 active:scale-[0.99] transition"
        >
          <p className="text-sm font-medium">Create a new trip</p>
          <p className="text-[11px] text-ink/60">Named "{planName}", with these dates and place</p>
        </button>

        {rows.map(({ folder, preview }) => {
          const hasDates = Boolean(folder.startDate && folder.endDate);
          const covers = hasDates ? `${preview.matchedDays} of ${preview.totalDays} days fit this trip's dates` : "Takes this plan's dates and place";
          const disabled = hasDates && preview.matchedDays === 0;
          return (
            <button
              key={folder.id}
              type="button"
              disabled={disabled}
              onClick={() => onPick(folder.id)}
              className="w-full text-left rounded-2xl border border-ink/15 px-4 py-3 mb-2 active:scale-[0.99] transition disabled:opacity-40"
            >
              <p className="text-sm font-medium">{folder.name}</p>
              <p className="text-[11px] text-ink/60">
                {hasDates ? `${formatDay(folder.startDate!)} – ${formatDay(folder.endDate!)} · ` : ""}
                {disabled ? "None of these days fall in this trip" : covers}
              </p>
            </button>
          );
        })}

        <button type="button" onClick={onCancel} className="mt-2 w-full text-[10px] uppercase tracking-[0.22em] text-ink/45 py-2">
          Cancel
        </button>
      </div>
    </div>
  );
}

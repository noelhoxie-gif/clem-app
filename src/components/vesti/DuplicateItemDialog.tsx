import type { Item } from "@/lib/vesti/store";
import { duplicateReasonLabel, type DuplicateReason } from "@/lib/vesti/duplicates";

type Props = {
  open: boolean;
  match: { item: Item; reason: DuplicateReason } | null;
  onCancel: () => void;
  onAddAnyway: () => void;
  onViewExisting?: () => void;
};

/** Clem-styled confirm when adding a piece that looks like a closet duplicate. */
export function DuplicateItemDialog({ open, match, onCancel, onAddAnyway, onViewExisting }: Props) {
  if (!open || !match) return null;

  return (
    <div
      className="fixed inset-0 z-[60] grid place-items-center bg-foreground/30 backdrop-blur-sm px-6 animate-rise"
      onClick={onCancel}
    >
      <div
        className="w-full max-w-sm bg-background rounded-3xl overflow-hidden shadow-xl border border-border"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="aspect-[5/3] bg-card relative">
          <img
            src={match.item.image}
            alt={match.item.name}
            className="w-full h-full object-cover"
          />
        </div>
        <div className="px-6 pt-5 pb-6 text-center">
          <p className="text-[10px] uppercase tracking-[0.28em] text-mint">Already in closet?</p>
          <h2 className="font-serif text-2xl leading-tight mt-2 tracking-[0.02em]">
            We think you already uploaded this
          </h2>
          <p className="text-xs text-muted-foreground mt-3 leading-relaxed">
            Looks like <span className="text-foreground">{match.item.name}</span>
            {match.item.brand ? ` by ${match.item.brand}` : ""}.{" "}
            {duplicateReasonLabel(match.reason)}
          </p>
          <div className="mt-6 flex flex-col gap-2">
            <button
              type="button"
              onClick={onAddAnyway}
              className="w-full rounded-full bg-foreground text-background py-3 text-[11px] uppercase tracking-[0.18em] active:scale-95 transition"
            >
              Add anyway
            </button>
            {onViewExisting && (
              <button
                type="button"
                onClick={onViewExisting}
                className="w-full rounded-full border border-border bg-background py-3 text-[11px] uppercase tracking-[0.18em] text-foreground/80 active:scale-95 transition"
              >
                View existing
              </button>
            )}
            <button
              type="button"
              onClick={onCancel}
              className="w-full rounded-full py-2.5 text-[11px] uppercase tracking-[0.18em] text-muted-foreground active:opacity-60 transition"
            >
              Cancel
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

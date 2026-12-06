import { useEffect, useState } from "react";
import { REASONS, type ReasonId } from "@/lib/vesti/look-reasons";

interface NotForMeSheetProps {
  /** Name of the look being rejected. */
  title: string;
  onSubmit: (reasons: ReasonId[]) => void;
  onCancel: () => void;
}

/** Asks what was off about a look. Every chip is optional: submitting with none still works. */
export function NotForMeSheet({ title, onSubmit, onCancel }: NotForMeSheetProps) {
  const [picked, setPicked] = useState<ReasonId[]>([]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onCancel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onCancel]);

  const toggle = (id: ReasonId) =>
    setPicked((current) => (current.includes(id) ? current.filter((x) => x !== id) : [...current, id]));

  return (
    <div
      className="fixed inset-0 z-50 bg-ink/30 backdrop-blur-sm flex items-end justify-center animate-rise"
      onClick={onCancel}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="What was off about this look?"
        className="w-full max-w-md bg-cream rounded-t-2xl pt-3 pb-[max(env(safe-area-inset-bottom),1.5rem)] px-6 shadow-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-ink/15" />
        <p className="text-[10px] uppercase tracking-[0.22em] text-mauve mb-1">Not for me</p>
        <h3 className="font-serif text-xl tracking-[0.04em] uppercase text-ink mb-1">{title}</h3>
        <p className="text-xs text-ink/60 mb-5">What was off? Pick any that apply. Clem will remember.</p>

        <div className="flex flex-wrap gap-2">
          {REASONS.map((reason) => {
            const active = picked.includes(reason.id);
            return (
              <button
                key={reason.id}
                type="button"
                onClick={() => toggle(reason.id)}
                aria-pressed={active}
                className={`px-3.5 py-2 text-[11px] uppercase tracking-[0.16em] border transition active:scale-95 ${
                  active
                    ? "border-mauve bg-mauve text-cream"
                    : "border-ink/25 text-ink/75 hover:border-mauve hover:text-mauve"
                }`}
              >
                {reason.label}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => onSubmit(picked)}
          className="mt-6 w-full bg-ink text-cream py-4 font-serif text-[13px] uppercase tracking-[0.26em] hover:bg-mauve transition"
        >
          Show different looks
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="mt-2 w-full text-[10px] uppercase tracking-[0.22em] text-ink/45 py-2"
        >
          Cancel
        </button>
      </div>
    </div>
  );
}

import { Link } from "@tanstack/react-router";
import type { TryOnGate } from "@/lib/vesti/tryon-core";

export type TryOnView = "pieces" | "me";

export interface TryOnEntry {
  status: "loading" | "ready" | "error";
  view: TryOnView;
  url?: string;
  error?: string;
}

interface TryOnRowProps {
  gate: TryOnGate;
  entry?: TryOnEntry;
  onRender: () => void;
  onView: (view: TryOnView) => void;
}

/** The "See it on me" control under a look. Shows what's needed first, if anything is missing. */
export function TryOnRow({ gate, entry, onRender, onView }: TryOnRowProps) {
  if (gate === "no-photo" || gate === "no-consent") {
    return (
      <p className="mt-3 text-[11px] text-ink/55 leading-snug">
        {gate === "no-photo" ? "Add a photo to see this look on you. " : "Allow looks on you to try this. "}
        <Link to="/profile" className="text-mauve border-b border-mauve/50 pb-px uppercase tracking-[0.18em] text-[10px]">
          Open profile
        </Link>
      </p>
    );
  }

  if (entry?.status === "ready") {
    return (
      <div className="mt-3 flex items-center justify-between gap-3">
        <div className="flex gap-1">
          {(["pieces", "me"] as const).map((view) => (
            <button
              key={view}
              type="button"
              aria-pressed={entry.view === view}
              onClick={() => onView(view)}
              className={`px-3 py-1.5 text-[10px] uppercase tracking-[0.18em] border transition ${
                entry.view === view ? "border-mauve bg-mauve text-cream" : "border-ink/25 text-ink/70"
              }`}
            >
              {view === "pieces" ? "Pieces" : "On me"}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={onRender}
          className="text-[10px] uppercase tracking-[0.18em] text-ink/50 border-b border-ink/25 pb-0.5"
        >
          Redraw
        </button>
        <p className="w-full text-[10px] italic text-ink/45">AI render. Pieces may differ slightly from the photos.</p>
      </div>
    );
  }

  if (entry?.status === "loading") {
    return <p className="mt-3 text-[11px] italic text-ink/60">Drawing this look on you…</p>;
  }

  return (
    <div className="mt-3">
      <button
        type="button"
        onClick={onRender}
        className="inline-flex items-center gap-2 text-[10px] uppercase tracking-[0.18em] border border-mauve/60 text-mauve px-3 py-2 hover:bg-mauve hover:text-cream transition active:scale-95"
      >
        See it on me · 1 credit
      </button>
      {entry?.status === "error" && (
        <p className="mt-2 text-[11px] text-destructive leading-snug">{entry.error}</p>
      )}
    </div>
  );
}

import { useMemo, useState } from "react";
import { profileStore, useProfile, type UserProfile } from "@/lib/vesti/profile";
import { useCloset } from "@/lib/vesti/store";
import { lookFeedback, useLookFeedback } from "@/lib/vesti/look-feedback";
import { useHeartedLooks } from "@/lib/vesti/hearted-looks";
import { todayISO, useWearLog, wearLog } from "@/lib/vesti/wear-log";
import { buildTaste } from "@/lib/vesti/look-taste";
import { hasLearned } from "@/lib/vesti/look-reasons";
import { buildTasteSummary } from "@/lib/vesti/taste-summary";
import type { ShopFor } from "@/lib/vesti/shop-fit";

const SHOP_FOR_OPTIONS: Array<{ id: Exclude<ShopFor, "">; label: string }> = [
  { id: "men", label: "Men's" },
  { id: "women", label: "Women's" },
  { id: "everyone", label: "Everyone" },
];

interface DialRow {
  key: "boldness" | "patternTolerance" | "dressLevel";
  title: string;
  hint: string;
  labels: string[];
  /** Profile value for the first step; each step after it adds one. */
  first: number;
}

const DIAL_ROWS: DialRow[] = [
  {
    key: "boldness",
    title: "Colour",
    hint: "How much colour a look can carry",
    labels: ["Classic, always", "Mostly classic", "Balanced", "A little bold", "Anything goes"],
    first: 1,
  },
  {
    key: "patternTolerance",
    title: "Pattern",
    hint: "How many patterned pieces in one look",
    labels: ["Solids only", "Some pattern", "Love pattern"],
    first: 1,
  },
  {
    key: "dressLevel",
    title: "Polish",
    hint: "How dressed up your looks aim to be",
    labels: ["Very relaxed", "Relaxed", "Balanced", "Polished", "Very polished"],
    first: -2,
  },
];

function dialValue(profile: UserProfile, row: DialRow): number {
  const raw = profile[row.key];
  const value = typeof raw === "number" ? raw : row.key === "boldness" ? 3 : row.key === "patternTolerance" ? 2 : 0;
  return Math.max(row.first, Math.min(row.first + row.labels.length - 1, value));
}

/** Three controls that steer how Clem builds looks. Changes apply to the next looks you see. */
export function StyleDial() {
  const { profile } = useProfile();

  const set = (key: DialRow["key"] | "shopFor", value: number | ShopFor) => {
    const current = profileStore.get();
    if (current[key] === value) return;
    profileStore.save({ ...current, [key]: value });
  };

  return (
    <section className="px-8 pb-14">
      <p className="text-[10px] uppercase tracking-[0.28em] text-ink/40 mb-2">Style Dial</p>
      <p className="font-serif italic text-ink/60 text-sm mb-6 max-w-[34ch] leading-snug">
        Tune how Clem builds your looks. Changes show up in the next looks you see.
      </p>
      <div className="space-y-7">
        <div>
          <div className="flex items-baseline justify-between gap-4 mb-2">
            <p className="text-[10px] uppercase tracking-[0.24em] text-ink/70">Shop for</p>
            <p className="font-serif italic text-sm text-mauve text-right">
              {SHOP_FOR_OPTIONS.find((o) => o.id === profile.shopFor)?.label ?? "Not chosen"}
            </p>
          </div>
          <div className="grid grid-cols-3 gap-1.5" role="group" aria-label="Shop for">
            {SHOP_FOR_OPTIONS.map((option) => {
              const active = profile.shopFor === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => set("shopFor", option.id)}
                  className={`h-9 border text-[10px] uppercase tracking-[0.18em] transition active:scale-95 ${
                    active ? "border-mauve bg-mauve text-cream" : "border-taupe/50 text-ink/70 hover:border-mauve/60"
                  }`}
                >
                  {option.label}
                </button>
              );
            })}
          </div>
          <p className="mt-2 text-[11px] text-ink/45">
            Decides which shopping suggestions you see. Until you choose, only pieces without a cut are shown.
          </p>
        </div>
        {DIAL_ROWS.map((row) => {
          const value = dialValue(profile, row);
          const index = value - row.first;
          return (
            <div key={row.key}>
              <div className="flex items-baseline justify-between gap-4 mb-2">
                <p className="text-[10px] uppercase tracking-[0.24em] text-ink/70">{row.title}</p>
                <p className="font-serif italic text-sm text-mauve text-right">{row.labels[index]}</p>
              </div>
              <div
                role="group"
                aria-label={`${row.title}. ${row.hint}`}
                className="grid gap-1.5"
                style={{ gridTemplateColumns: `repeat(${row.labels.length}, minmax(0, 1fr))` }}
              >
                {row.labels.map((label, step) => {
                  const active = step === index;
                  return (
                    <button
                      key={label}
                      type="button"
                      onClick={() => set(row.key, row.first + step)}
                      aria-pressed={active}
                      aria-label={`${row.title}: ${label}`}
                      className={`h-9 border transition active:scale-95 ${
                        active
                          ? "border-mauve bg-mauve"
                          : step < index
                            ? "border-mauve/40 bg-mauve/15"
                            : "border-taupe/50 bg-transparent hover:border-mauve/60"
                      }`}
                    />
                  );
                })}
              </div>
              <p className="mt-2 text-[11px] text-ink/45">{row.hint}</p>
            </div>
          );
        })}
      </div>
    </section>
  );
}

/** The taste Clem has picked up, in plain words. Built from the same data the engine uses. */
export function TasteSummaryCard() {
  const { profile } = useProfile();
  const { items } = useCloset();
  const feedback = useLookFeedback();
  const hearted = useHeartedLooks();
  const wear = useWearLog();
  const [confirmReset, setConfirmReset] = useState(false);

  const summary = useMemo(() => {
    const today = todayISO();
    const taste = buildTaste({
      hearted: hearted.looks,
      wearEntries: wear.entries,
      dislikes: feedback.dislikes,
      items,
    });
    return buildTasteSummary({
      profile,
      taste,
      learned: feedback.learned,
      items,
      wearCounts: wearLog.wearCounts(),
      wornDays: wear.entries.filter((entry) => entry.date <= today).length,
      heartedCount: hearted.looks.length,
    });
  }, [profile, items, feedback, hearted, wear]);

  const hasFeedback = hasLearned(feedback.learned) || Object.keys(feedback.dislikes).length > 0;
  const stageNote =
    summary.stage === "new"
      ? "Clem is still getting to know you. Heart looks, log what you wear and say what's off, and this gets sharper."
      : summary.stage === "learning"
        ? "Still learning. This updates as you heart looks, wear pieces and give feedback."
        : "Built from your hearts, wears and feedback.";

  return (
    <section className="px-8 pb-14">
      <p className="text-[10px] uppercase tracking-[0.28em] text-ink/40 mb-6">Your Taste, In Words</p>
      <div className="border border-taupe/40 rounded-sm p-6">
        <p className="font-serif text-[19px] leading-snug text-ink">{summary.intro}</p>
        {summary.points.length > 0 && (
          <dl className="mt-5 divide-y divide-taupe/30 border-t border-taupe/30">
            {summary.points.map((point) => (
              <div key={point.label} className="py-3.5">
                <dt className="text-[10px] uppercase tracking-[0.24em] text-ink/45 mb-1">{point.label}</dt>
                <dd className="font-serif text-[15px] text-ink/85 leading-snug">{point.text}</dd>
              </div>
            ))}
          </dl>
        )}
        <p className="mt-5 text-[11px] text-ink/45 italic leading-snug">{stageNote}</p>
        {hasFeedback && (
          <button
            type="button"
            onClick={() => {
              if (!confirmReset) {
                setConfirmReset(true);
                return;
              }
              lookFeedback.clear();
              setConfirmReset(false);
            }}
            onBlur={() => setConfirmReset(false)}
            className="mt-4 text-[10px] uppercase tracking-[0.22em] text-mauve border-b border-mauve/50 pb-0.5"
          >
            {confirmReset ? "Tap again to confirm reset" : "Reset what Clem learned from feedback"}
          </button>
        )}
      </div>
    </section>
  );
}

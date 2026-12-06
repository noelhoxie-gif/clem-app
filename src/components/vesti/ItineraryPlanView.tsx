import { useMemo, useState } from "react";
import { CloudSun, Moon, Package, Sun } from "lucide-react";
import type { Item } from "@/lib/vesti/store";
import { dressLabel, formatDay } from "@/lib/vesti/itinerary";
import { buildPacking, lookItems, type PlannedDay, type PlannedSlot } from "@/lib/vesti/itinerary-plan";

function Thumbs({ items }: { items: Item[] }) {
  return (
    <div className="flex gap-1.5 overflow-x-auto">
      {items.map((item) => (
        <div key={item.id} className="size-[72px] shrink-0 rounded-xl bg-white border border-border/40 p-1.5">
          <img src={item.image} alt={item.name} loading="lazy" className="h-full w-full object-contain mix-blend-multiply" />
        </div>
      ))}
    </div>
  );
}

function SlotCard({ slot }: { slot: PlannedSlot }) {
  const items = lookItems(slot.look);
  const Icon = slot.part === "day" ? Sun : Moon;
  return (
    <div className="rounded-2xl bg-card border border-border/50 p-3" data-testid={`slot-${slot.part}`}>
      <div className="flex items-center justify-between mb-2">
        <p className="flex items-center gap-1.5 text-[10px] uppercase tracking-[0.22em] text-mauve">
          <Icon className="size-3.5" strokeWidth={1.5} /> {slot.part === "day" ? "Daytime" : "Evening"}
        </p>
        <span className="text-[10px] uppercase tracking-[0.16em] text-muted-foreground">{dressLabel(slot.formality)}</span>
      </div>
      {items.length > 0 ? (
        <Thumbs items={items} />
      ) : (
        <p className="text-xs text-muted-foreground py-3">Not enough pieces in your closet to build this look.</p>
      )}
      <p className="text-[11px] text-muted-foreground mt-2">{slot.why}</p>
    </div>
  );
}

function weatherChip(day: PlannedDay): string | null {
  const w = day.weather;
  if (!w) return null;
  const rain = w.precip >= 2 ? " · rain" : "";
  return `${w.source === "typical" ? "Typical " : ""}${w.high}°/${w.low}°F${rain}`;
}

/** The day-by-day outfit plan and the packing list for an itinerary. */
export function ItineraryPlanView({ days }: { days: PlannedDay[] }) {
  const [tab, setTab] = useState<"plan" | "packing">("plan");
  const packing = useMemo(() => buildPacking(days), [days]);
  const noWeather = days.some((d) => !d.weather);

  return (
    <div>
      <div className="flex border border-border rounded-full p-0.5 mb-5 w-full max-w-xs">
        {(["plan", "packing"] as const).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTab(t)}
            aria-pressed={tab === t}
            className={`flex-1 rounded-full py-2 text-[11px] uppercase tracking-[0.18em] transition ${
              tab === t ? "bg-ink text-cream" : "text-muted-foreground"
            }`}
          >
            {t === "plan" ? "Day by day" : `Packing (${packing.total})`}
          </button>
        ))}
      </div>

      {noWeather && tab === "plan" && (
        <p className="text-[11px] text-muted-foreground mb-4">
          Couldn't find the weather for some days, so those outfits ignore the temperature.
        </p>
      )}

      {tab === "plan" ? (
        <div className="space-y-5">
          {days.map((d) => {
            const chip = weatherChip(d);
            return (
              <article key={d.date} data-testid="plan-day">
                <div className="flex items-end justify-between mb-2">
                  <div>
                    <h3 className="font-serif text-lg tracking-[0.06em] uppercase leading-none">{formatDay(d.date)}</h3>
                    <p className="text-[11px] text-muted-foreground mt-1">{d.place}</p>
                  </div>
                  {chip && (
                    <span className="flex items-center gap-1 text-[11px] text-muted-foreground">
                      <CloudSun className="size-3.5" strokeWidth={1.5} /> {chip}
                    </span>
                  )}
                </div>
                {d.day.events.length + d.evening.events.length > 0 && (
                  <ul className="mb-2 space-y-0.5">
                    {[...d.day.events, ...d.evening.events].map((e, i) => (
                      <li key={i} className="flex justify-between gap-3 text-xs">
                        <span className="truncate">
                          {e.time ? <span className="text-muted-foreground mr-1.5">{e.time}</span> : null}
                          {e.title}
                        </span>
                        <span className="shrink-0 text-[10px] uppercase tracking-[0.14em] text-muted-foreground">{dressLabel(e.formality)}</span>
                      </li>
                    ))}
                  </ul>
                )}
                <div className="space-y-2">
                  <SlotCard slot={d.day} />
                  <SlotCard slot={d.evening} />
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <div data-testid="packing-list">
          {packing.gaps.length > 0 && (
            <div className="rounded-2xl border border-mauve/40 bg-mauve/5 p-3 mb-5">
              <p className="text-[10px] uppercase tracking-[0.22em] text-mauve mb-1.5">Worth a look</p>
              <ul className="space-y-1">
                {packing.gaps.map((g) => (
                  <li key={g} className="text-xs">{g}</li>
                ))}
              </ul>
            </div>
          )}
          {packing.groups.length === 0 ? (
            <div className="text-center py-10 text-muted-foreground">
              <Package className="size-7 mx-auto mb-2 opacity-50" strokeWidth={1.5} />
              <p className="text-xs">Nothing to pack yet. Add pieces to your closet and plan again.</p>
            </div>
          ) : (
            packing.groups.map((g) => (
              <section key={g.category} className="mb-5">
                <p className="text-[10px] uppercase tracking-[0.22em] text-mint mb-2">
                  {g.category} · {g.pieces.length}
                </p>
                <ul className="space-y-2">
                  {g.pieces.map(({ item, wears }) => (
                    <li key={item.id} className="flex items-center gap-3">
                      <div className="size-12 shrink-0 rounded-lg bg-white border border-border/40 p-1">
                        <img src={item.image} alt="" loading="lazy" className="h-full w-full object-contain mix-blend-multiply" />
                      </div>
                      <span className="flex-1 min-w-0 text-sm truncate">{item.name}</span>
                      <span className="text-[11px] text-muted-foreground shrink-0">
                        {wears === 1 ? "1 look" : `${wears} looks`}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            ))
          )}
        </div>
      )}
    </div>
  );
}

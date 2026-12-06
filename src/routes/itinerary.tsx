import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { ArrowLeft, ClipboardPaste, FileText, ImagePlus, Trash2, X } from "lucide-react";
import { PageShell } from "@/components/vesti/PageShell";
import { ItineraryPlanView } from "@/components/vesti/ItineraryPlanView";
import { AddPlanToTripSheet } from "@/components/vesti/AddPlanToTripSheet";
import { closet, useCloset } from "@/lib/vesti/store";
import { currentLookOptions } from "@/lib/vesti/look-context";
import { MAX_FILES, MAX_FILE_CHARS, ItineraryError, formatDay, isoOf, primaryPlace, type ItineraryFile } from "@/lib/vesti/itinerary";
import { prepareItineraryFile, readItinerary } from "@/lib/vesti/itinerary-ai";
import { weatherForDays } from "@/lib/vesti/itinerary-weather";
import { hydrateDays, planTrip, toSavedDays, type SavedPlan } from "@/lib/vesti/itinerary-plan";
import { itineraryPlans, useItineraryPlans } from "@/lib/vesti/itinerary-plans";

export const Route = createFileRoute("/itinerary")({
  head: () => ({
    meta: [
      { title: "Plan from an itinerary — Clem" },
      { name: "description", content: "Upload a travel itinerary and get an outfit for every day and evening, plus a packing list." },
    ],
  }),
  component: ItineraryPage,
});

interface Attached extends ItineraryFile {
  id: string;
}

const STAGES = ["Reading your itinerary", "Checking the weather", "Choosing outfits"] as const;

function rangeOf(plan: SavedPlan): string {
  const first = plan.days[0]?.date;
  const last = plan.days[plan.days.length - 1]?.date;
  return first && last ? (first === last ? formatDay(first) : `${formatDay(first)} – ${formatDay(last)}`) : "";
}

function ItineraryPage() {
  const { items, folders } = useCloset();
  const plans = useItineraryPlans();
  const navigate = useNavigate();
  const active = useMemo(() => items.filter((i) => (i.status ?? "active") === "active"), [items]);

  const [files, setFiles] = useState<Attached[]>([]);
  const [text, setText] = useState("");
  const [stage, setStage] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const filesRef = useRef(files);
  filesRef.current = files;

  const openPlan = plans.find((p) => p.id === openId) ?? null;
  const planDays = useMemo(() => (openPlan ? hydrateDays(openPlan.days, items) : []), [openPlan, items]);

  const addFiles = useCallback(async (list: File[]) => {
    setError(null);
    for (const file of list) {
      if (filesRef.current.length >= MAX_FILES) {
        toast(`Up to ${MAX_FILES} files at a time.`);
        break;
      }
      try {
        const prepared = await prepareItineraryFile(file);
        const total = filesRef.current.reduce((sum, f) => sum + f.data.length, 0) + prepared.data.length;
        if (total > MAX_FILE_CHARS) throw new ItineraryError("Those files are too large together. Try fewer pages, or screenshots instead of a PDF.");
        const next = [...filesRef.current, { ...prepared, id: crypto.randomUUID() }];
        filesRef.current = next;
        setFiles(next);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Couldn't add that file.");
      }
    }
  }, []);

  // Pasting a screenshot anywhere on the page adds it. Pasted text goes into the text box.
  useEffect(() => {
    if (openId) return;
    const onPaste = (event: ClipboardEvent) => {
      const data = event.clipboardData;
      if (!data) return;
      const images = Array.from(data.files).filter((f) => f.type.startsWith("image/") || f.type === "application/pdf");
      if (images.length > 0) {
        event.preventDefault();
        void addFiles(images);
        return;
      }
      const target = event.target as HTMLElement | null;
      if (target?.tagName === "TEXTAREA" || target?.tagName === "INPUT") return;
      const pasted = data.getData("text/plain");
      if (pasted.trim()) {
        event.preventDefault();
        setText((t) => (t ? `${t}\n${pasted}` : pasted));
      }
    };
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  }, [openId, addFiles]);

  const pasteFromClipboard = async () => {
    try {
      const entries = await navigator.clipboard.read();
      const blobs: File[] = [];
      let pastedText = "";
      for (const entry of entries) {
        for (const type of entry.types) {
          const blob = await entry.getType(type);
          if (type.startsWith("image/") || type === "application/pdf") blobs.push(new File([blob], "pasted", { type }));
          else if (type === "text/plain") pastedText += await blob.text();
        }
      }
      if (blobs.length > 0) await addFiles(blobs);
      else if (pastedText.trim()) setText((t) => (t ? `${t}\n${pastedText}` : pastedText));
      else toast("Nothing to paste. Copy a screenshot or some text first.");
    } catch {
      toast("Touch and hold in the text box, then choose Paste.");
    }
  };

  const run = async () => {
    setError(null);
    setStage(0);
    try {
      const itinerary = await readItinerary(files, text);
      setStage(1);
      const today = isoOf(new Date());
      const weather = await weatherForDays(itinerary.days, { today }).catch(() => ({}));
      setStage(2);
      const days = planTrip({ itinerary, weather, items: active, options: currentLookOptions(active) });
      const plan = itineraryPlans.add(itinerary.name, toSavedDays(days));
      setFiles([]);
      setText("");
      setOpenId(plan.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong. Try again.");
    } finally {
      setStage(null);
    }
  };

  // Rebuilds an existing plan from today's closet, keeping its days, events and weather.
  const replan = async (plan: SavedPlan) => {
    const itinerary = {
      name: plan.name,
      days: plan.days.map((d) => ({ date: d.date, place: d.place, events: [...d.day.events, ...d.evening.events] })),
    };
    const weather = Object.fromEntries(plan.days.filter((d) => d.weather).map((d) => [d.date, d.weather!]));
    const days = planTrip({ itinerary, weather, items: active, options: currentLookOptions(active) });
    itineraryPlans.replaceDays(plan.id, toSavedDays(days));
    toast("Outfits refreshed from your closet");
  };

  const finishAdd = (folderId: string, name: string) => {
    if (!openPlan) return;
    const result = closet.applyPlanToFolder(folderId, openPlan.days);
    setAdding(false);
    if (!result || result.appliedLooks === 0) {
      toast(result?.keptLooks ? "Those days already have your own picks, so nothing changed." : "None of these days fit that trip's dates.");
      return;
    }
    const kept = result.keptLooks > 0 ? ` Kept your own picks on ${result.keptLooks}.` : "";
    toast(`Added ${result.appliedLooks} looks to ${name}.${kept}`);
    void navigate({ to: "/folders/$folderId", params: { folderId } });
  };

  const busy = stage !== null;
  const canRun = !busy && active.length >= 3 && (files.length > 0 || text.trim().length >= 20);

  return (
    <PageShell title="Trip planner">
      <section className="px-6 pt-4 pb-10">
        {openPlan ? (
          <>
            <button type="button" onClick={() => setOpenId(null)} className="inline-flex items-center gap-1 text-xs text-muted-foreground mb-4">
              <ArrowLeft className="size-3.5" /> All plans
            </button>
            <p className="text-[10px] uppercase tracking-[0.22em] text-mint mb-1">Itinerary plan</p>
            <h1 className="font-serif text-3xl leading-none tracking-[0.06em] uppercase">{openPlan.name}</h1>
            <p className="text-xs text-muted-foreground mt-2 mb-4">
              {rangeOf(openPlan)} · {primaryPlace(openPlan.days)}
              {new Set(openPlan.days.map((d) => d.place)).size > 1 ? " and more" : ""}
            </p>
            <div className="flex flex-wrap gap-2 mb-6">
              <button
                type="button"
                onClick={() => setAdding(true)}
                className="bg-ink text-cream px-5 py-3 text-[11px] uppercase tracking-[0.22em] active:scale-95 transition"
              >
                Add to a trip
              </button>
              <button
                type="button"
                onClick={() => void replan(openPlan)}
                className="border border-border px-4 py-3 text-[11px] uppercase tracking-[0.22em] active:scale-95 transition"
              >
                Refresh outfits
              </button>
              <button
                type="button"
                onClick={() => {
                  itineraryPlans.remove(openPlan.id);
                  setOpenId(null);
                }}
                className="size-11 border border-border grid place-items-center text-muted-foreground active:scale-95 transition"
                aria-label="Delete plan"
              >
                <Trash2 className="size-4" strokeWidth={1.5} />
              </button>
            </div>
            <ItineraryPlanView days={planDays} />
            {adding && (
              <AddPlanToTripSheet
                planName={openPlan.name}
                days={openPlan.days}
                folders={folders}
                items={items}
                onCancel={() => setAdding(false)}
                onPick={(id) => finishAdd(id, folders.find((f) => f.id === id)?.name ?? "your trip")}
                onCreate={() => {
                  const folder = closet.createFolder(openPlan.name);
                  finishAdd(folder.id, folder.name);
                }}
              />
            )}
          </>
        ) : (
          <>
            <Link to="/folders" className="inline-flex items-center gap-1 text-xs text-muted-foreground mb-4">
              <ArrowLeft className="size-3.5" /> Folders
            </Link>
            <p className="text-[10px] uppercase tracking-[0.22em] text-mint mb-1">Trip planner</p>
            <h1 className="font-serif text-3xl leading-none tracking-[0.06em] uppercase mb-2">Plan from an itinerary</h1>
            <p className="text-xs text-muted-foreground mb-5">
              Add a screenshot or PDF of your itinerary. Clem finds the days, places and plans, checks the weather, and picks a daytime and an evening
              outfit for every day from your closet, with a packing list.
            </p>

            <div className="flex flex-wrap gap-2 mb-3">
              <button
                type="button"
                onClick={() => inputRef.current?.click()}
                disabled={busy}
                className="flex items-center gap-2 border border-border px-4 py-3 text-[11px] uppercase tracking-[0.18em] active:scale-95 transition disabled:opacity-50"
              >
                <ImagePlus className="size-4" strokeWidth={1.5} /> Screenshot or PDF
              </button>
              <button
                type="button"
                onClick={() => void pasteFromClipboard()}
                disabled={busy}
                className="flex items-center gap-2 border border-border px-4 py-3 text-[11px] uppercase tracking-[0.18em] active:scale-95 transition disabled:opacity-50"
              >
                <ClipboardPaste className="size-4" strokeWidth={1.5} /> Paste
              </button>
              <input
                ref={inputRef}
                type="file"
                accept="image/*,application/pdf"
                multiple
                hidden
                onChange={(e) => {
                  const list = Array.from(e.target.files ?? []);
                  e.target.value = "";
                  void addFiles(list);
                }}
              />
            </div>

            {files.length > 0 && (
              <ul className="mb-3 space-y-1.5" data-testid="attached-files">
                {files.map((f) => (
                  <li key={f.id} className="flex items-center gap-3 rounded-xl border border-border/60 p-2">
                    {f.mime === "application/pdf" ? (
                      <div className="size-10 grid place-items-center rounded-lg bg-card text-muted-foreground">
                        <FileText className="size-5" strokeWidth={1.5} />
                      </div>
                    ) : (
                      <img src={`data:${f.mime};base64,${f.data}`} alt="" className="size-10 rounded-lg object-cover" />
                    )}
                    <span className="flex-1 min-w-0 text-xs truncate">{f.name}</span>
                    <button
                      type="button"
                      onClick={() => setFiles((cur) => cur.filter((x) => x.id !== f.id))}
                      disabled={busy}
                      className="size-8 grid place-items-center text-muted-foreground"
                      aria-label={`Remove ${f.name}`}
                    >
                      <X className="size-4" strokeWidth={1.5} />
                    </button>
                  </li>
                ))}
              </ul>
            )}

            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              disabled={busy}
              rows={5}
              placeholder="Or paste your itinerary text here"
              className="w-full rounded-2xl bg-card border border-border px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-mint/30"
            />
            <p className="text-[11px] text-muted-foreground mt-2 mb-4">
              Clem's AI reads your itinerary to find dates and plans. The file isn't saved. Only the finished plan stays on this device.
            </p>

            {active.length < 3 && (
              <p className="text-xs text-mauve mb-3">Add at least three pieces to your closet so there is something to plan with.</p>
            )}
            {error && (
              <p role="alert" className="text-xs text-destructive mb-3" data-testid="itinerary-error">
                {error}
              </p>
            )}

            <button
              type="button"
              onClick={() => void run()}
              disabled={!canRun}
              className="w-full bg-ink text-cream py-4 font-serif text-[13px] uppercase tracking-[0.26em] hover:bg-mauve transition disabled:opacity-40"
            >
              {busy ? `${STAGES[stage!]}…` : "Plan my trip"}
            </button>
            {busy && (
              <ol className="mt-3 space-y-1 text-[11px] text-muted-foreground">
                {STAGES.map((label, i) => (
                  <li key={label} className={i <= stage! ? "text-foreground" : ""}>
                    {i < stage! ? "✓ " : i === stage ? "• " : "  "}
                    {label}
                  </li>
                ))}
              </ol>
            )}

            {plans.length > 0 && (
              <div className="mt-10">
                <p className="text-[10px] uppercase tracking-[0.22em] text-muted-foreground mb-3">Your plans · on this device</p>
                <ul className="space-y-2">
                  {plans.map((p) => (
                    <li key={p.id}>
                      <button
                        type="button"
                        onClick={() => setOpenId(p.id)}
                        className="w-full text-left rounded-2xl border border-border/60 px-4 py-3 active:scale-[0.99] transition"
                      >
                        <p className="text-sm font-medium">{p.name}</p>
                        <p className="text-[11px] text-muted-foreground">
                          {rangeOf(p)} · {p.days.length} {p.days.length === 1 ? "day" : "days"}
                        </p>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </>
        )}
      </section>
    </PageShell>
  );
}

import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Camera,
  Mail,
  Sparkles,
  Sun,
  Wand2,
  X,
  Zap,
  type LucideIcon,
} from "lucide-react";
import { markTutorialSeen } from "@/lib/vesti/tutorial";
import { isGmailEnabled } from "@/lib/native";

export const Route = createFileRoute("/tutorial")({
  head: () => ({
    meta: [
      { title: "How Clem works — Clem" },
      { name: "description", content: "Add pieces to your closet and try Clem's AI tools — skip anytime." },
    ],
  }),
  component: TutorialPage,
});

interface Screen {
  kicker: string;
  title: string;
  body: string;
  steps: string[];
  icon: LucideIcon;
}

const ALL_SCREENS: (Screen & { gmail?: boolean })[] = [
  {
    kicker: "Your closet",
    title: "Add a piece",
    body: "Every look starts with what's in your wardrobe. Upload once — Clem keeps it sorted.",
    steps: [
      "Tap + / Add from your Closet",
      "Choose a photo (or paste a product link)",
      "Confirm name, brand, color, and category — then save",
    ],
    icon: Camera,
  },
  {
    kicker: "Image tools",
    title: "Polish the photo",
    body: "On the Add screen, tidy a messy snap before it lands in your closet.",
    steps: [
      "Remove bg — clean white backdrop in one tap",
      "AI Studio — restyle the shot (studio, editorial, luxe, casual)",
      "Uses a few credits; you can always save the original",
    ],
    icon: Wand2,
  },
  {
    kicker: "Looks",
    title: "Outfit ideas, from yours",
    body: "Open Looks for combinations built only from pieces you already own.",
    steps: [
      "Set occasion, weather, or let Clem suggest",
      "Swipe looks, heart favorites, shuffle for more",
      "Right now (from Closet) — one outfit for this exact moment",
    ],
    icon: Sparkles,
  },
  {
    kicker: "Inbox",
    title: "Import from Gmail",
    body: "Skip typing orders. Clem finds clothing receipts — you approve before anything joins.",
    steps: [
      "Open Inbox and connect Gmail (read-only)",
      "Review each detected purchase",
      "Confirm to add — or dismiss what you don't want",
    ],
    icon: Mail,
    gmail: true,
  },
];

function TutorialPage() {
  const navigate = useNavigate();
  // The Gmail import step is hidden in the native iOS app (feature not available there yet).
  const SCREENS = ALL_SCREENS.filter((s) => !s.gmail || isGmailEnabled());
  const TOTAL_STEPS = SCREENS.length;
  const [step, setStep] = useState(1);

  const finish = () => {
    markTutorialSeen();
    void navigate({ to: "/" });
  };

  const onBack = () => setStep((s) => Math.max(1, s - 1));
  const onNext = () => {
    if (step < TOTAL_STEPS) setStep((s) => s + 1);
    else finish();
  };

  const screen = SCREENS[step - 1];
  const Icon = screen.icon;
  const isLast = step === TOTAL_STEPS;

  return (
    <div className="min-h-screen bg-cream text-ink flex flex-col">
      <header className="px-8 pt-[max(env(safe-area-inset-top),2.5rem)] pb-6">
        <div className="flex items-center justify-between mb-3">
          <p className="text-[10px] uppercase tracking-[0.32em] text-mauve">
            {step} of {TOTAL_STEPS}
          </p>
          <button
            type="button"
            onClick={finish}
            aria-label="Close tutorial and go to closet"
            className="flex items-center gap-1.5 text-[10px] uppercase tracking-[0.22em] text-ink/50 hover:text-ink transition py-2 -mr-2 px-2"
          >
            Close <X className="size-3" strokeWidth={1.5} />
          </button>
        </div>

        <div className="h-[2px] w-full bg-ink/10 overflow-hidden">
          <div
            className="h-full bg-mauve transition-all duration-500"
            style={{ width: `${(step / TOTAL_STEPS) * 100}%` }}
          />
        </div>
      </header>

      <main className="flex-1 px-8 pb-40 max-w-[640px] w-full mx-auto flex flex-col">
        <div key={step} className="pt-6 animate-rise">
          <div className="mb-7 flex size-16 items-center justify-center rounded-full border border-ink/15 bg-mauve/5">
            <Icon className="size-7 text-mauve" strokeWidth={1.25} />
          </div>
          <p className="text-[10px] uppercase tracking-[0.32em] text-mauve mb-3">{screen.kicker}</p>
          <h1 className="font-serif text-[32px] sm:text-[40px] leading-[1.05] uppercase tracking-[0.04em] text-ink mb-3">
            {screen.title}
          </h1>
          <p className="text-ink/60 text-[15px] leading-relaxed font-serif italic max-w-[420px] mb-8">
            {screen.body}
          </p>

          <ol className="space-y-3 border-y border-ink/10 py-5">
            {screen.steps.map((line, i) => (
              <li key={line} className="flex gap-4 items-start">
                <span className="shrink-0 mt-0.5 size-6 grid place-items-center rounded-full bg-mauve/10 text-[10px] uppercase tracking-[0.12em] text-mauve font-medium">
                  {i + 1}
                </span>
                <span className="text-[14px] leading-snug text-ink/80 tracking-wide pt-0.5">
                  {line}
                </span>
              </li>
            ))}
          </ol>

          {step === 3 && (
            <p className="mt-5 flex items-center gap-2 text-[11px] text-ink/45 tracking-wide">
              <Sun className="size-3.5" strokeWidth={1.5} />
              Right now appears on Closet when a look is ready for today
            </p>
          )}
          {step === 2 && (
            <p className="mt-5 flex items-center gap-2 text-[11px] text-ink/45 tracking-wide">
              <Zap className="size-3.5" strokeWidth={1.5} />
              Flat lay and Smart edit sit beside Remove bg on the same row
            </p>
          )}
        </div>

        <div className="mt-8 flex items-center gap-2">
          {SCREENS.map((_, i) => (
            <span
              key={i}
              className={`h-1.5 rounded-full transition-all ${
                i === step - 1 ? "w-5 bg-mauve" : "w-1.5 bg-ink/15"
              }`}
            />
          ))}
        </div>
      </main>

      <footer className="fixed bottom-0 inset-x-0 bg-cream/95 backdrop-blur-sm border-t border-ink/10 px-6 py-5 pb-[max(env(safe-area-inset-bottom),1.25rem)]">
        <div className="max-w-[640px] mx-auto flex items-center justify-between gap-4">
          {step > 1 ? (
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-2 text-[11px] uppercase tracking-[0.28em] text-ink/70 hover:text-ink transition"
            >
              <ArrowLeft className="size-3.5" strokeWidth={1.5} />
              Back
            </button>
          ) : (
            <button
              type="button"
              onClick={finish}
              className="text-[11px] uppercase tracking-[0.28em] text-ink/70 hover:text-ink transition"
            >
              Skip
            </button>
          )}
          <button
            type="button"
            onClick={onNext}
            className="inline-flex items-center gap-2 bg-mauve text-cream px-8 py-3.5 text-[11px] uppercase tracking-[0.28em] hover:bg-ink transition"
          >
            {isLast ? "Go to closet" : "Next"}
            <ArrowRight className="size-3.5" strokeWidth={1.5} />
          </button>
        </div>
      </footer>
    </div>
  );
}

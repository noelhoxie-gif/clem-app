import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { useAuth } from "@/lib/auth-context";
import { PRICE_LABEL, useBilling } from "@/lib/billing";
import { Wordmark } from "@/components/vesti/Wordmark";

export const Route = createFileRoute("/subscribe")({
  head: () => ({ meta: [{ title: "Subscribe — Clem" }] }),
  component: SubscribePage,
});

const FEATURES = [
  "Unlimited digital closet & smart photo cleanup",
  "Daily outfits tailored to your style and weather",
  "Virtual try-on and AI studio photo styling",
  "Trip itinerary packing & outfit planner",
  "Automatic clothing receipt import from Gmail",
];

function SubscribePage() {
  const { user, signOut, deleteAccount } = useAuth();
  const { access, purchasing, error, subscribe, restore } = useBilling(user);
  const navigate = useNavigate();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  async function onSubscribe() {
    const ok = await subscribe();
    if (ok) void navigate({ to: "/" });
  }

  async function onRestore() {
    const ok = await restore();
    if (ok) void navigate({ to: "/" });
  }

  async function onDeleteAccount() {
    setDeleting(true);
    setDeleteError(null);
    const { error: err } = await deleteAccount();
    setDeleting(false);
    if (err) setDeleteError(err);
  }

  return (
    <div className="min-h-screen bg-cream text-ink flex flex-col justify-between px-6 py-12">
      <div className="mx-auto w-full max-w-sm">
        <div className="mb-10 flex items-center justify-between">
          <Wordmark className="text-[28px]" />
          {access.allowed && (
            <Link
              to="/"
              className="text-[10px] uppercase tracking-[0.22em] text-ink/60 hover:text-ink transition"
            >
              Back to closet
            </Link>
          )}
        </div>

        <p className="text-[10px] uppercase tracking-[0.28em] text-mauve mb-3">
          {access.reason === "trial_expired" ? "Trial ended" : "Clem Membership"}
        </p>
        <h1 className="font-serif text-3xl leading-tight text-ink">
          {access.reason === "trial_expired"
            ? "Your 7-day free trial has ended."
            : "Continue with Clem."}
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-ink/70">
          Keep full access to your wardrobe, outfit styling, trip planner, and AI photo tools.
        </p>

        <div className="mt-8 border border-taupe bg-sand/40 px-5 py-5">
          <div className="flex items-baseline justify-between">
            <span className="font-serif text-2xl text-ink">{PRICE_LABEL}</span>
            <span className="text-[10px] uppercase tracking-[0.2em] text-ink/55">Cancel anytime</span>
          </div>
          <ul className="mt-5 space-y-2.5 text-xs leading-relaxed text-ink/80">
            {FEATURES.map((f) => (
              <li key={f} className="flex items-start gap-2.5">
                <span className="mt-1.5 size-1 rounded-full bg-mauve shrink-0" />
                <span>{f}</span>
              </li>
            ))}
          </ul>
        </div>

        {error && <p className="mt-4 text-xs text-destructive">{error}</p>}

        <button
          type="button"
          onClick={() => void onSubscribe()}
          disabled={purchasing}
          className="mt-6 w-full bg-ink px-4 py-3 text-[11px] uppercase tracking-[0.22em] text-cream transition hover:opacity-90 disabled:opacity-50"
        >
          {purchasing ? "Processing…" : `Subscribe · ${PRICE_LABEL}`}
        </button>

        <button
          type="button"
          onClick={() => void onRestore()}
          disabled={purchasing}
          className="mt-3 w-full border border-taupe px-4 py-2.5 text-[10px] uppercase tracking-[0.22em] text-ink/75 transition hover:border-ink/40 hover:text-ink disabled:opacity-50"
        >
          Restore purchases
        </button>

        <p className="mt-5 text-[10px] leading-relaxed text-ink/50">
          Payment is charged to your Apple ID account at confirmation of purchase and renews
          automatically unless canceled at least 24 hours before the end of the current period.
          Manage or cancel anytime in App Store Account Settings.
        </p>
      </div>

      <footer className="mx-auto mt-10 w-full max-w-sm border-t border-taupe/60 pt-5 text-[10px] uppercase tracking-[0.2em] text-ink/50">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link to="/terms" className="hover:text-ink transition">
            Terms of Use
          </Link>
          <Link to="/privacy" className="hover:text-ink transition">
            Privacy Policy
          </Link>
          <button
            type="button"
            onClick={() => void signOut()}
            className="uppercase tracking-[0.2em] hover:text-ink transition"
          >
            Sign out
          </button>
          <button
            type="button"
            onClick={() => setConfirmDelete((v) => !v)}
            className="uppercase tracking-[0.2em] text-destructive/80 hover:text-destructive transition"
          >
            Delete account
          </button>
        </div>

        {confirmDelete && (
          <div className="mt-4 border border-destructive/30 bg-destructive/5 p-3 normal-case tracking-normal text-xs text-ink/80">
            <p>Permanently delete your Clem account and all saved wardrobe data?</p>
            {deleteError && <p className="mt-2 text-destructive">{deleteError}</p>}
            <div className="mt-3 flex gap-2">
              <button
                type="button"
                disabled={deleting}
                onClick={() => void onDeleteAccount()}
                className="bg-destructive px-3 py-1.5 text-[10px] uppercase tracking-[0.18em] text-white disabled:opacity-50"
              >
                {deleting ? "Deleting…" : "Confirm delete"}
              </button>
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                className="border border-taupe px-3 py-1.5 text-[10px] uppercase tracking-[0.18em] text-ink/70"
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </footer>
    </div>
  );
}

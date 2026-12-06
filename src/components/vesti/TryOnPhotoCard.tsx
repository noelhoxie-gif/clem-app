import { useRef, useState } from "react";
import {
  clearTryOnPhoto,
  setTryOnConsent,
  setTryOnPhoto,
  useTryOnConsent,
  useTryOnPhoto,
} from "@/lib/vesti/look-tryon";

/** Your photo for "See it on me", with the consent needed before any look is sent to the AI. */
export function TryOnPhotoCard() {
  const photo = useTryOnPhoto();
  const consented = useTryOnConsent();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const onFile = async (file: File) => {
    setBusy(true);
    setError(null);
    try {
      await setTryOnPhoto(file);
    } catch {
      setError("Couldn't save that photo. Try a smaller one.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="px-8 pb-14">
      <p className="text-[10px] uppercase tracking-[0.28em] text-ink/40 mb-6">See Looks On You</p>
      <div className="border border-taupe/40 rounded-sm p-6 flex gap-5">
        <div className="shrink-0 w-20 aspect-[3/4] bg-ink/5 border border-taupe/30 overflow-hidden grid place-items-center">
          {photo ? (
            <img src={photo} alt="Your try-on photo" className="w-full h-full object-cover" />
          ) : (
            <span className="text-[9px] uppercase tracking-[0.2em] text-ink/40">None</span>
          )}
        </div>
        <div className="flex-1 min-w-0">
          <p className="font-serif text-[17px] leading-snug text-ink">
            {photo ? "Your photo is saved on this device." : "Add one full-length photo."}
          </p>
          <p className="mt-1 text-[12px] text-ink/55 leading-snug">
            Stand straight, head to toe, in good light. Clem uses it only to draw looks on you.
          </p>

          <div className="mt-4 flex flex-wrap gap-4">
            <button
              type="button"
              disabled={busy}
              onClick={() => inputRef.current?.click()}
              className="text-[10px] uppercase tracking-[0.22em] text-mauve border-b border-mauve/50 pb-0.5 disabled:opacity-40"
            >
              {busy ? "Saving…" : photo ? "Replace photo" : "Add photo"}
            </button>
            {photo && (
              <button
                type="button"
                onClick={() => clearTryOnPhoto()}
                className="text-[10px] uppercase tracking-[0.22em] text-ink/50 border-b border-ink/25 pb-0.5"
              >
                Remove
              </button>
            )}
          </div>
          <input
            ref={inputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) void onFile(file);
            }}
          />

          <label className={`mt-5 flex items-start gap-3 text-[12px] leading-snug ${photo ? "text-ink/75" : "text-ink/35"}`}>
            <input
              type="checkbox"
              className="mt-0.5 accent-mauve"
              disabled={!photo}
              checked={consented}
              onChange={(e) => setTryOnConsent(e.target.checked)}
            />
            <span>
              I agree that Clem may send my photo, and the pieces in a look, to Google's AI to draw that look on me. This
              happens only when I tap "See it on me", and each try-on uses one credit.
            </span>
          </label>

          {error && <p className="mt-3 text-[12px] text-destructive">{error}</p>}
        </div>
      </div>
    </section>
  );
}

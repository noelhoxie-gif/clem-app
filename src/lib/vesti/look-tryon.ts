// Virtual try-on on this device: the user's own photo (kept only in this browser), consent,
// and rendering a look through /api/look-render. Costs one credit per new render.
import { useSyncExternalStore } from "react";
import { apiErrorMessage, authedFetch } from "@/lib/api/ai";
import { CREDIT_COSTS, addCredits, consumeCredits } from "@/lib/vesti/credits";
import type { Item } from "@/lib/vesti/store";
import { toJpeg } from "@/lib/vesti/supabase-storage";
import { pieceLabel, tryOnKey } from "@/lib/vesti/tryon-core";

const PHOTO_KEY = "clem.tryon.photo.v1";
const CONSENT_KEY = "clem.tryon.consent.v1";
const CHANGED = "clem.tryon.changed";
const PERSON_PX = 768;
const PIECE_PX = 512;

function emit() {
  window.dispatchEvent(new Event(CHANGED));
}

function subscribe(cb: () => void) {
  window.addEventListener(CHANGED, cb);
  return () => window.removeEventListener(CHANGED, cb);
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(new Error("Couldn't read the photo."));
    reader.readAsDataURL(blob);
  });
}

// ── Your photo ───────────────────────────────────────────────────────────────

/** The saved photo as a JPEG data URL, or null. Stays on this device. */
export function getTryOnPhoto(): string | null {
  try {
    return localStorage.getItem(PHOTO_KEY);
  } catch {
    return null;
  }
}

export function useTryOnPhoto(): string | null {
  return useSyncExternalStore(subscribe, getTryOnPhoto, () => null);
}

/** Resizes the photo and saves it on this device. Throws if the device has no room left. */
export async function setTryOnPhoto(file: Blob): Promise<void> {
  const dataUrl = await blobToDataUrl(await toJpeg(file, PERSON_PX));
  localStorage.setItem(PHOTO_KEY, dataUrl);
  emit();
}

/** Removes the photo and withdraws consent, so nothing is sent until a new photo is added. */
export function clearTryOnPhoto(): void {
  try {
    localStorage.removeItem(PHOTO_KEY);
    localStorage.removeItem(CONSENT_KEY);
  } catch {
    /* ignore */
  }
  renders.clear();
  emit();
}

// ── Consent ──────────────────────────────────────────────────────────────────

export function hasTryOnConsent(): boolean {
  try {
    return localStorage.getItem(CONSENT_KEY) === "yes";
  } catch {
    return false;
  }
}

export function setTryOnConsent(agreed: boolean): void {
  try {
    if (agreed) localStorage.setItem(CONSENT_KEY, "yes");
    else localStorage.removeItem(CONSENT_KEY);
  } catch {
    /* ignore */
  }
  emit();
}

export function useTryOnConsent(): boolean {
  return useSyncExternalStore(subscribe, hasTryOnConsent, () => false);
}

// ── Renders ──────────────────────────────────────────────────────────────────

/** Renders from this session, so reopening a look costs nothing. Cleared on a new photo. */
const renders = new Map<string, string>();

export function cachedRender(pieceIds: string[], photo: string): string | null {
  return renders.get(tryOnKey(pieceIds, photo)) ?? null;
}

async function pieceImage(item: Item): Promise<string> {
  let res: Response;
  try {
    res = await fetch(item.image);
  } catch {
    throw new Error(`Couldn't load the photo of ${item.name}.`);
  }
  if (!res.ok) throw new Error(`Couldn't load the photo of ${item.name}.`);
  return blobToDataUrl(await toJpeg(await res.blob(), PIECE_PX));
}

/**
 * Draws the look on the user. Sends the photo and the pieces to the server, which sends them to
 * the AI. Only called after the user has agreed in Profile and tapped "See it on me".
 */
export async function renderLookOnMe(pieces: Item[], photo: string): Promise<string> {
  const ids = pieces.map((p) => p.id);
  const cached = cachedRender(ids, photo);
  if (cached) return cached;

  if (!consumeCredits(CREDIT_COSTS.tryOn)) {
    throw new Error("You're out of credits. They renew next month.");
  }
  try {
    const payload = [];
    for (const piece of pieces) payload.push({ label: pieceLabel(piece), image: await pieceImage(piece) });

    const res = await authedFetch(
      "/api/look-render",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ personImage: photo, pieces: payload }),
      },
      { aiConsent: true },
    );
    // A route that isn't deployed falls through to the site's catch-all page: 404 or, for a POST, 405.
    if (res.status === 404 || res.status === 405) throw new Error("The try-on isn't available on the server yet.");
    const json = (await res.json().catch(() => ({}))) as { imageData?: string };
    if (!res.ok) throw new Error(apiErrorMessage(json, `Try-on failed (${res.status})`));
    if (!json.imageData?.startsWith("data:image/")) throw new Error("No image came back from the try-on.");

    renders.set(tryOnKey(ids, photo), json.imageData);
    return json.imageData;
  } catch (err) {
    // Nothing was drawn, so give the credit back.
    addCredits(CREDIT_COSTS.tryOn);
    throw err;
  }
}

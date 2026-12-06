// Reads an itinerary from a screenshot, PDF or pasted text, using Gemini through our own /api/ai
// proxy (so no key is in the app). Needs the user's AI permission, and costs no credits.
import { apiErrorMessage, geminiFetch } from "@/lib/api/ai";
import { toJpeg } from "@/lib/vesti/supabase-storage";
import {
  ItineraryError,
  MAX_FILE_CHARS,
  buildItineraryBody,
  isoOf,
  itineraryFromReply,
  type Itinerary,
  type ItineraryFile,
} from "@/lib/vesti/itinerary";

const MODELS = ["gemini-3.1-flash-lite", "gemini-2.5-flash"] as const;

function toBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
    reader.onerror = () => reject(new ItineraryError("Couldn't read that file."));
    reader.readAsDataURL(blob);
  });
}

/** Screenshots are shrunk to JPEG; PDFs are sent as they are, if they fit. */
export async function prepareItineraryFile(file: File | Blob, name = "itinerary"): Promise<ItineraryFile> {
  const type = (file as File).type || "";
  const label = (file as File).name || name;
  if (type === "application/pdf" || /\.pdf$/i.test(label)) {
    const data = await toBase64(file);
    if (data.length > MAX_FILE_CHARS) {
      throw new ItineraryError("That PDF is too large (about 2.8 MB at most). Try screenshots of the pages instead.");
    }
    return { mime: "application/pdf", data, name: label };
  }
  if (!type.startsWith("image/")) throw new ItineraryError("Use a screenshot (image) or a PDF.");
  try {
    return { mime: "image/jpeg", data: await toBase64(await toJpeg(file, 1600)), name: label };
  } catch {
    throw new ItineraryError("Couldn't open that image. Try a screenshot.");
  }
}

/** Sends the itinerary to the AI and returns the days it found. Throws an ItineraryError with a readable message. */
export async function readItinerary(files: ItineraryFile[], text: string): Promise<Itinerary> {
  const today = isoOf(new Date());
  const body = buildItineraryBody(files, text, today);

  let res: Response | null = null;
  for (const model of MODELS) {
    res = await geminiFetch(model, body);
    // A busy or failing model: try the next one.
    if (res.status !== 429 && res.status < 500) break;
    await new Promise((r) => setTimeout(r, 800));
  }
  const json = (await res!.json().catch(() => null)) as unknown;
  if (!res!.ok) throw new ItineraryError(apiErrorMessage(json, `Couldn't read the itinerary (${res!.status}).`));
  return itineraryFromReply(json, today);
}

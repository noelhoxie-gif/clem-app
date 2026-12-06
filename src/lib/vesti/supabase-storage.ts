import { Capacitor } from "@capacitor/core";
import { getApiUrl } from "@/lib/api-base";
import { apiErrorMessage, authedFetch } from "@/lib/api/ai";
import { supabase } from "@/lib/supabase";
import { AI_DECLINED_MESSAGE, ensureAiConsent } from "@/lib/vesti/ai-consent";

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL as string;
const ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY as string;
const BUCKET = "closet-images";

/**
 * The signed-in user's access token and id. getSession() refreshes an expired token, so
 * an expired session is handled here instead of falling back to the public anon key.
 * Throws when nobody is signed in: storage is never written anonymously.
 */
async function requireSession(action: string): Promise<{ token: string; userId: string }> {
  const { data } = await supabase.auth.getSession();
  const session = data.session;
  if (!session?.access_token || !session.user?.id) throw new Error(`Sign in to ${action}.`);
  return { token: session.access_token, userId: session.user.id };
}

export type ClothingCategory = "Tops" | "Bottoms" | "Dresses" | "Sweaters" | "Shoes" | "Accessories" | "Outerwear";

type ImageEditMode = "cutout" | "flatlay" | "smart" | "random";

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(new Error("Couldn't read the photo."));
    reader.readAsDataURL(blob);
  });
}

function dataUrlToBlob(dataUrl: string): Blob {
  const comma = dataUrl.indexOf(",");
  const mime = /^data:([^;,]+)/.exec(dataUrl)?.[1] ?? "image/png";
  const bin = atob(dataUrl.slice(comma + 1));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

/**
 * Edit a clothing photo on our server (/api/image-edit, Google Gemini).
 * Requires a signed-in user: the server verifies the Supabase session token.
 */
async function serverImageEdit(
  file: File | Blob,
  mode: ImageEditMode,
  category?: ClothingCategory,
): Promise<{ blob: Blob; label?: string }> {
  const { token } = await requireSession("use photo editing");
  if (!(await ensureAiConsent())) throw new Error(AI_DECLINED_MESSAGE);

  const imageBase64 = await blobToDataUrl(await toJpeg(file));

  let res: Response;
  try {
    res = await fetch(getApiUrl("/api/image-edit"), {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ imageBase64, mode, category }),
    });
  } catch {
    throw new Error("Couldn't reach the server. Check your connection and try again.");
  }

  const json = (await res.json().catch(() => ({}))) as { imageData?: string; label?: string; error?: string };
  if (!res.ok) throw new Error(json.error ?? `Photo edit failed (${res.status})`);
  if (!json.imageData?.startsWith("data:image/")) throw new Error("No image returned from the photo editor");
  return { blob: dataUrlToBlob(json.imageData), label: json.label };
}

/** Remove the background from a clothing photo and replace it with warm linen (#F0E2CE). */
export async function replaceBackground(file: File | Blob): Promise<Blob> {
  return (await serverImageEdit(file, "cutout")).blob;
}

/** Re-present a clothing photo as a top-down flat lay. */
export async function flatLayPhoto(file: File | Blob): Promise<Blob> {
  return (await serverImageEdit(file, "flatlay")).blob;
}

/**
 * Category-aware smart edit:
 * - Tops / Sweaters / Outerwear / Dresses → ghost mannequin (invisible mannequin fill)
 * - Bottoms → flat lay
 * - Shoes / Accessories → clean product shot with a soft shadow on white
 */
export async function smartEditPhoto(file: File | Blob, category: ClothingCategory): Promise<Blob> {
  return (await serverImageEdit(file, "smart", category)).blob;
}

/**
 * Random edit: flat lay / ghost mannequin / soft shadow / beautify / ironing, picked on the server.
 * Returns the blob and the name of the effect applied (for display).
 */
export async function randomEditPhoto(file: File | Blob): Promise<{ blob: Blob; label: string }> {
  const { blob, label } = await serverImageEdit(file, "random");
  return { blob, label: label ?? "AI edit" };
}
/**
 * Send a clothing photo to GPT Image 2 via Replicate for AI studio processing.
 * Category-aware prompt: ghost mannequin (tops/dresses), flat lay (bottoms), product shot (shoes/accessories).
 * Costs ~$0.011/image (low quality). Requires REPLICATE_API_KEY on the server.
 */

/** Resize + convert to JPEG (max 1024px). Keeps payload well under Vercel's 4.5MB body limit. */
export function toJpeg(file: File | Blob, maxPx = 1024): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const scale = Math.min(1, maxPx / Math.max(img.width, img.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error("JPEG conversion failed"))),
        "image/jpeg",
        0.88,
      );
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("Image load failed")); };
    img.src = url;
  });
}

export async function gptImageStudio(file: File | Blob, category: string, style?: string, description?: string): Promise<Blob> {
  // Always resize + convert to JPEG — keeps base64 payload well under Vercel's 4.5MB limit
  const fileToSend = await toJpeg(file);

  const base64 = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = reject;
    reader.readAsDataURL(fileToSend);
  });

  const res = await authedFetch(
    "/api/replicate-image",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ imageBase64: base64, category, style, description }),
    },
    { aiConsent: true },
  );

  if (!res.ok) {
    const err = await res.json().catch(() => null);
    throw new Error(apiErrorMessage(err, `Studio error ${res.status}`));
  }

  const { imageData } = (await res.json()) as { imageData: string };
  if (!imageData) throw new Error("No image returned from AI Studio");

  // imageData is a base64 data URL — convert directly to blob, no cross-origin fetch needed
  const imgRes = await fetch(imageData);
  return imgRes.blob();
}

/** Upload a File or Blob to Supabase Storage and return the public URL. */
export async function uploadClosetImage(file: File | Blob): Promise<string> {
  const rawExt = file instanceof File && file.name.includes(".") ? file.name.split(".").pop() : "jpg";
  const ext = rawExt && /^[a-z0-9]{1,5}$/i.test(rawExt) ? rawExt.toLowerCase() : "jpg";
  const { token, userId } = await requireSession("upload photos");
  const path = `${userId}/${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`;
  const contentType = file instanceof File && file.type ? file.type : "image/jpeg";
  // CapacitorHttp's native fetch only carries File bodies (sent as base64); a plain Blob
  // or ArrayBuffer is rejected (CapacitorUrlRequestError 0) and a Uint8Array is UTF-8 mangled.
  const body = Capacitor.isNativePlatform() && !(file instanceof File)
    ? new File([file], path.split("/").pop()!, { type: contentType })
    : file;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 30_000);

  let res: Response;
  try {
    res = await fetch(`${SUPABASE_URL}/storage/v1/object/${BUCKET}/${path}`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        apikey: ANON_KEY, // identifies the project; the user's token is what authorizes the write
        "Content-Type": contentType,
      },
      body,
      signal: controller.signal,
    });
  } catch (e) {
    if (e instanceof Error && e.name === "AbortError") throw new Error("Upload timed out after 30s — check your connection and try again.");
    console.error("uploadClosetImage: fetch rejected", e);
    throw new Error("Couldn't reach the server. Check your connection and try again.");
  } finally {
    clearTimeout(timer);
  }

  if (res.status === 401 || res.status === 403) {
    throw new Error("Your session expired or you don't have permission to upload. Sign in again, then retry.");
  }

  if (!res.ok) {
    const err = await res.text();
    // Storage reports a blocked write as 400 "violates row-level security" on some versions.
    if (/row-level security|unauthorized/i.test(err)) {
      throw new Error("Your session expired or you don't have permission to upload. Sign in again, then retry.");
    }
    throw new Error(`Image upload failed (${res.status}): ${err.slice(0, 200)}`);
  }

  return `${SUPABASE_URL}/storage/v1/object/public/${BUCKET}/${path}`;
}


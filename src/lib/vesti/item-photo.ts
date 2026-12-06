import { toast } from "sonner";
import { closet } from "@/lib/vesti/store";
import { uploadClosetImage } from "@/lib/vesti/supabase-storage";

const ATTEMPTS = 3;

/**
 * Uploads the photo for an item that is already in the closet, then swaps in the stored URL
 * (which also saves the item to the cloud). If every attempt fails the item is removed again,
 * so the closet never keeps a photo that exists only on this device.
 */
export async function finishItemPhoto(itemId: string, file: File | Blob, itemName: string): Promise<void> {
  let lastError = "please try again";
  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    try {
      const url = await uploadClosetImage(file);
      closet.updateItem(itemId, { image: url });
      return;
    } catch (err) {
      lastError = err instanceof Error ? err.message : lastError;
      if (attempt < ATTEMPTS) await new Promise((r) => setTimeout(r, 1500 * attempt));
    }
  }
  closet.discardItem(itemId);
  toast.error(`"${itemName}" wasn't saved. ${lastError}`, { duration: 8000 });
}

/**
 * Moves the photo of an item promoted from the wishlist into the closet's own storage, so it
 * never depends on a store's website staying online. A photo held only on this device is saved
 * as it is if the upload fails. A web photo simply stays as a link, which is already saved.
 */
export async function savePromotedPhoto(itemId: string, image: string): Promise<void> {
  if (!image) return;
  const isLocal = image.startsWith("data:");
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15_000);
    let blob: Blob;
    try {
      const res = await fetch(image, { signal: controller.signal });
      if (!res.ok) throw new Error(`photo unavailable (${res.status})`);
      blob = await res.blob();
    } finally {
      clearTimeout(timer);
    }
    if (!blob.type.startsWith("image/")) throw new Error("not an image");
    const ext = blob.type.split("/")[1]?.replace(/[^a-z0-9]/gi, "").slice(0, 4) || "jpg";
    const file = new File([blob], `wish.${ext}`, { type: blob.type });
    let url: string | null = null;
    for (let attempt = 1; attempt <= 2 && !url; attempt++) {
      try {
        url = await uploadClosetImage(file);
      } catch (err) {
        if (attempt === 2) throw err;
        await new Promise((r) => setTimeout(r, 1500));
      }
    }
    if (url) closet.updateItem(itemId, { image: url });
  } catch {
    // Many shops do not allow their photos to be copied from a web page; the link keeps working.
    if (isLocal) closet.updateItem(itemId, { image });
  }
}

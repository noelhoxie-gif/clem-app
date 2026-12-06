// Pure helpers for the virtual try-on pilot: labels, cache keys and the gate that decides whether
// a render can start. No browser or network code here, so scripts/check-tryon.cjs can load it.

/** A look has at most five pieces (outer, top, bottom, shoes, accessory). */
export const TRYON_PIECE_LIMIT = 5;

export interface TryOnPieceInfo {
  id: string;
  name: string;
  category?: string;
}

/** The label the model reads for each piece, for example "Leather Loafers (Shoes)". */
export function pieceLabel(item: TryOnPieceInfo): string {
  const name = item.name.replace(/\s+/g, " ").trim() || "Clothing item";
  return item.category ? `${name} (${item.category})` : name;
}

/** A cheap fingerprint of the photo, so a new photo never reuses an old render. */
export function photoDigest(dataUrl: string): string {
  const mid = Math.floor(dataUrl.length / 2);
  return `${dataUrl.length}:${dataUrl.slice(0, 48)}:${dataUrl.slice(mid, mid + 48)}:${dataUrl.slice(-48)}`;
}

/** Same pieces in any order, with the same photo, give the same key. */
export function tryOnKey(pieceIds: string[], photo: string): string {
  return `${[...pieceIds].sort().join("|")}#${photoDigest(photo)}`;
}

/** The render key for a look plus any suggested pieces added to it. */
export function lookTryKey(fingerprint: string, extraIds: string[]): string {
  return extraIds.length ? `${fingerprint}+${[...extraIds].sort().join(",")}` : fingerprint;
}

/** A look has at most this many pieces in one try-on render, including added suggestions. */
export const TRYON_MAX_PIECES = TRYON_PIECE_LIMIT;

export type TryOnGate = "no-photo" | "no-consent" | null;

/** Why a render can't start yet, or null when it can. */
export function tryOnGate(state: { hasPhoto: boolean; consented: boolean }): TryOnGate {
  if (!state.hasPhoto) return "no-photo";
  if (!state.consented) return "no-consent";
  return null;
}

// ── Suggested pieces added to a look ─────────────────────────────────────────

export interface SlotPiece {
  id: string;
  name: string;
  category: string;
}

export interface LookSlots<T> {
  outer?: T | null;
  top?: T | null;
  bottom?: T | null;
  shoes?: T | null;
  accessory?: T | null;
}

export interface PairingChange<T> {
  item: T;
  /** The piece in the same slot that this one takes over from, when there was one. */
  replaced?: T;
  /** A bottom that a dress takes the place of as well. */
  dropped?: T;
}

/**
 * Applies suggested pieces to a look, the way the user asked:
 * - a piece for a slot that is already filled replaces that piece (trousers for trousers);
 * - an accessory (belt, bag, jewellery) is added and keeps the piece already there;
 * - a dress takes the top's place and drops the bottom.
 */
export function applyPairings<T extends SlotPiece>(
  look: LookSlots<T>,
  extras: T[],
): { pieces: T[]; changes: PairingChange<T>[] } {
  const slots: Record<"outer" | "top" | "bottom" | "shoes", T | undefined> = {
    outer: look.outer ?? undefined,
    top: look.top ?? undefined,
    bottom: look.bottom ?? undefined,
    shoes: look.shoes ?? undefined,
  };
  const accessories: T[] = look.accessory ? [look.accessory] : [];
  const changes: PairingChange<T>[] = [];

  for (const item of extras) {
    if (item.category === "Accessories") {
      accessories.push(item);
      changes.push({ item });
      continue;
    }
    if (item.category === "Dresses") {
      const change: PairingChange<T> = { item, replaced: slots.top, dropped: slots.bottom };
      slots.top = item;
      slots.bottom = undefined;
      changes.push(change);
      continue;
    }
    const slot =
      item.category === "Outerwear" ? "outer"
      : item.category === "Tops" || item.category === "Sweaters" ? "top"
      : item.category === "Bottoms" ? "bottom"
      : item.category === "Shoes" ? "shoes"
      : null;
    if (!slot) continue;
    changes.push({ item, replaced: slots[slot] });
    slots[slot] = item;
  }

  const pieces = [slots.outer, slots.top, slots.bottom, slots.shoes, ...accessories].filter(
    (p): p is T => Boolean(p),
  );
  return { pieces, changes };
}

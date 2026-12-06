import type { Category, Item } from "./store";

/** Fields used when checking a draft against the closet. */
export type DuplicateCandidate = {
  name: string;
  brand?: string;
  color?: string;
  category?: Category;
  image?: string;
};

export type DuplicateReason = "image" | "name_brand" | "name_similar";

export type DuplicateMatch = {
  item: Item;
  reason: DuplicateReason;
};

function normText(value: string | undefined): string {
  return (value ?? "").trim().toLowerCase().replace(/\s+/g, " ");
}

/** Stable key for comparing image URLs / data-URLs without downloading pixels. */
export function normalizeImageKey(image: string | undefined): string | null {
  if (!image) return null;
  const trimmed = image.trim();
  if (!trimmed) return null;

  if (trimmed.startsWith("data:")) {
    // Compare payload fingerprint — identical data-URLs share the same base64 body.
    const comma = trimmed.indexOf(",");
    const payload = comma >= 0 ? trimmed.slice(comma + 1) : trimmed;
    return `data:${payload.length}:${payload.slice(0, 48)}:${payload.slice(-48)}`;
  }

  try {
    const url = new URL(trimmed);
    // Drop query/hash so CDN cache-busters don't hide matches; keep host + path.
    const path = url.pathname.replace(/\/+$/, "") || "/";
    return `${url.protocol}//${url.host.toLowerCase()}${path}`;
  } catch {
    // Relative / storage path
    return trimmed.split("?")[0].split("#")[0].replace(/\/+$/, "").toLowerCase();
  }
}

/** Levenshtein distance — fine for short garment names. */
function editDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prevDiag = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const temp = prev[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, prevDiag + cost);
      prevDiag = temp;
    }
  }
  return prev[b.length];
}

/** True when names are equal, nearly equal, or one clearly contains the other. */
export function namesVerySimilar(a: string, b: string): boolean {
  const na = normText(a);
  const nb = normText(b);
  if (!na || !nb) return false;
  if (na === nb) return true;
  if (na.length >= 4 && nb.length >= 4 && (na.includes(nb) || nb.includes(na))) return true;
  const maxLen = Math.max(na.length, nb.length);
  if (maxLen < 4) return false;
  const dist = editDistance(na, nb);
  return dist / maxLen <= 0.2;
}

function imageMatch(candidate: DuplicateCandidate, item: Item): boolean {
  const a = normalizeImageKey(candidate.image);
  const b = normalizeImageKey(item.image);
  return !!a && !!b && a === b;
}

function nameBrandMatch(candidate: DuplicateCandidate, item: Item): boolean {
  const nameOk = normText(candidate.name) && normText(candidate.name) === normText(item.name);
  const brandA = normText(candidate.brand);
  const brandB = normText(item.brand);
  return !!nameOk && !!brandA && !!brandB && brandA === brandB;
}

function nameSimilarMatch(candidate: DuplicateCandidate, item: Item): boolean {
  if (!namesVerySimilar(candidate.name, item.name)) return false;
  if (candidate.category && item.category && candidate.category !== item.category) return false;
  const colorA = normText(candidate.color);
  const colorB = normText(item.color);
  // Require color agreement when both sides have a color; otherwise name+category is enough
  // only when the names are very close (namesVerySimilar already gated).
  if (colorA && colorB && colorA !== colorB) return false;
  if (candidate.category && candidate.category === item.category) return true;
  // Without a shared category, only treat exact (or near-exact) names as a hit when colors match.
  return !!colorA && !!colorB && colorA === colorB;
}

/**
 * Returns the strongest likely duplicate already in the closet, or null.
 * Prefer image identity, then name+brand, then similar name + category/color.
 */
export function findLikelyDuplicate(
  newItem: DuplicateCandidate,
  existingItems: Item[],
): DuplicateMatch | null {
  let best: DuplicateMatch | null = null;
  const rank: Record<DuplicateReason, number> = {
    image: 3,
    name_brand: 2,
    name_similar: 1,
  };

  for (const item of existingItems) {
    let reason: DuplicateReason | null = null;
    if (imageMatch(newItem, item)) reason = "image";
    else if (nameBrandMatch(newItem, item)) reason = "name_brand";
    else if (nameSimilarMatch(newItem, item)) reason = "name_similar";

    if (!reason) continue;
    if (!best || rank[reason] > rank[best.reason]) {
      best = { item, reason };
      if (reason === "image") break;
    }
  }

  return best;
}

export function duplicateReasonLabel(reason: DuplicateReason): string {
  switch (reason) {
    case "image":
      return "Same photo as an item already in your closet.";
    case "name_brand":
      return "Same name and brand as a piece you already own.";
    case "name_similar":
      return "Very similar name (and details) to a piece you already own.";
  }
}

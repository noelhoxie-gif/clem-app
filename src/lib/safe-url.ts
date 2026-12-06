/**
 * Returns the trimmed value when it is an absolute http(s) URL, otherwise null.
 * Anything else (javascript:, data:, file:, relative paths, junk) must never be stored
 * or rendered as a link.
 */
export function httpUrlOrNull(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 2048) return null;
  try {
    const u = new URL(trimmed);
    return u.protocol === "http:" || u.protocol === "https:" ? trimmed : null;
  } catch {
    return null;
  }
}

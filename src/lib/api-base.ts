import { Capacitor } from "@capacitor/core";

/** Resolve API paths for web (relative) vs native (deployed backend URL). */
export function getApiUrl(path: string): string {
  const normalized = path.startsWith("/") ? path : `/${path}`;

  if (!Capacitor.isNativePlatform()) {
    return normalized;
  }

  const base = import.meta.env.VITE_SERVER_BASE_URL?.replace(/\/$/, "") ?? "";
  if (!base) {
    // A relative URL resolves against capacitor://localhost and can never reach the API.
    const message = `VITE_SERVER_BASE_URL is not set in this native build, so ${normalized} cannot be reached. Rebuild with npm run build:mobile (or set VITE_SERVER_BASE_URL, e.g. https://clemcloset.online).`;
    console.error(`[Clem] ${message}`);
    throw new Error(message);
  }

  return `${base}${normalized}`;
}

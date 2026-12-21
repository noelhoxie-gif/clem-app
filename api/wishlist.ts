import { lookup as dnsLookup } from "node:dns/promises";
import * as http from "node:http";
import * as https from "node:https";
import * as net from "node:net";
import * as zlib from "node:zlib";

const GEMINI = "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-lite:generateContent";

function hostBrand(url: string): string | undefined {
  try {
    const h = new URL(url).hostname.replace(/^www\./, "").split(".")[0];
    return h.charAt(0).toUpperCase() + h.slice(1);
  } catch {
    return undefined;
  }
}

// Keep in sync with titleFromLink in src/lib/vesti/wish-details.ts.
function titleFromLink(url: string): string {
  try {
    const u = new URL(url);
    const segments = u.pathname.split("/").map((s) => decodeURIComponent(s)).filter(Boolean);
    const slug = segments.reduce((best, s) => (s.length > best.length ? s : best), "");
    const words = slug
      .split(/[-_+]+/)
      .filter((w) => w && !/\d/.test(w) && /[a-z]/i.test(w));
    if (words.length >= 2) {
      return words.map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(" ").slice(0, 90);
    }
  } catch {
    /* not a valid link */
  }
  return hostBrand(url) ?? "Saved item";
}

// ── SSRF-safe page fetch ─────────────────────────────────────────────────────
// The og:image fallback downloads a page the user chose. It must never reach our own
// network or cloud metadata services, so every hop (including redirects) is checked,
// and the connection is pinned to the address that passed the check.

function parseV4(ip: string): number[] | null {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip);
  if (!m) return null;
  const o = m.slice(1).map(Number);
  return o.every((n) => n >= 0 && n <= 255) ? o : null;
}

function blockedV4(o: number[]): boolean {
  const [a, b, c] = o;
  return (
    a === 0 || a === 10 || a === 127 || a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 0 && c === 0) ||
    (a === 192 && b === 0 && c === 2) ||
    (a === 192 && b === 168) ||
    (a === 198 && (b === 18 || b === 19)) ||
    (a === 198 && b === 51 && c === 100) ||
    (a === 203 && b === 0 && c === 113)
  );
}

function parseV6(ip: string): number[] | null {
  let s = ip.toLowerCase().split("%")[0];
  const m = /^(.*:)(\d+\.\d+\.\d+\.\d+)$/.exec(s);
  if (m) {
    const v4 = parseV4(m[2]);
    if (!v4) return null;
    s = `${m[1]}${((v4[0] << 8) | v4[1]).toString(16)}:${((v4[2] << 8) | v4[3]).toString(16)}`;
  }
  const halves = s.split("::");
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(":") : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  let groups: string[];
  if (halves.length === 2) {
    const missing = 8 - head.length - tail.length;
    if (missing < 1) return null;
    groups = [...head, ...Array<string>(missing).fill("0"), ...tail];
  } else {
    groups = head;
  }
  if (groups.length !== 8) return null;
  const out = groups.map((g) => (/^[0-9a-f]{1,4}$/.test(g) ? parseInt(g, 16) : NaN));
  return out.some(Number.isNaN) ? null : out;
}

/** True for loopback, private, link-local, multicast, reserved and unparseable addresses. */
export function isBlockedAddress(ip: string): boolean {
  const v4 = parseV4(ip);
  if (v4) return blockedV4(v4);
  const g = parseV6(ip);
  if (!g) return true;
  if (g.slice(0, 5).every((x) => x === 0) && (g[5] === 0xffff || g[5] === 0)) {
    // ::, ::1, IPv4-mapped (::ffff:a.b.c.d) and IPv4-compatible forms
    if (g[5] === 0 && g[6] === 0 && g[7] <= 1) return true;
    return blockedV4([g[6] >> 8, g[6] & 255, g[7] >> 8, g[7] & 255]);
  }
  return (
    (g[0] & 0xfe00) === 0xfc00 || // unique local
    (g[0] & 0xffc0) === 0xfe80 || // link-local
    (g[0] & 0xffc0) === 0xfec0 || // site-local
    (g[0] & 0xff00) === 0xff00 || // multicast
    (g[0] === 0x2001 && (g[1] === 0 || g[1] === 0xdb8)) || // Teredo, documentation
    g[0] === 0x2002 || // 6to4
    (g[0] === 0x64 && g[1] === 0xff9b) // NAT64
  );
}

/** Parses an http(s) URL without credentials and with a standard port; null if unusable. */
export function parsePublicHttpUrl(raw: string, base?: string): URL | null {
  let u: URL;
  try {
    u = new URL(raw, base);
  } catch {
    return null;
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") return null;
  if (u.username || u.password) return null;
  if (u.port && u.port !== (u.protocol === "https:" ? "443" : "80")) return null;
  if (!u.hostname || u.hostname.length > 253) return null;
  return u;
}

interface Resolved { address: string; family: 4 | 6 }

async function resolvePublicHost(hostname: string): Promise<Resolved> {
  const host = hostname.replace(/^\[|\]$/g, "");
  const literal = net.isIP(host);
  const addrs: Resolved[] = literal
    ? [{ address: host, family: literal as 4 | 6 }]
    : (await dnsLookup(host, { all: true })).map((a) => ({ address: a.address, family: a.family as 4 | 6 }));
  if (addrs.length === 0 || addrs.some((a) => isBlockedAddress(a.address))) throw new Error("blocked host");
  return addrs[0];
}

const MAX_HTML_BYTES = 512 * 1024;
const MAX_REDIRECTS = 3;
const FETCH_DEADLINE_MS = 6000;

function requestOnce(u: URL, target: Resolved): Promise<http.IncomingMessage> {
  return new Promise((resolve, reject) => {
    const mod = u.protocol === "https:" ? https : http;
    const req = mod.request(
      {
        protocol: u.protocol,
        hostname: u.hostname.replace(/^\[|\]$/g, ""),
        port: u.port || undefined,
        path: `${u.pathname}${u.search}`,
        method: "GET",
        headers: {
          "User-Agent": "Mozilla/5.0 (compatible; Googlebot/2.1)",
          Accept: "text/html,application/xhtml+xml",
          "Accept-Encoding": "gzip, deflate, br",
        },
        // Pin the connection to the address that was checked (defeats DNS rebinding).
        lookup: (_host, options, cb) => {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          if ((options as any)?.all) (cb as any)(null, [{ address: target.address, family: target.family }]);
          else cb(null, target.address, target.family);
        },
      },
      resolve,
    );
    req.on("error", reject);
    req.end();
  });
}

function readCapped(res: http.IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const enc = String(res.headers["content-encoding"] ?? "").toLowerCase();
    const stream: NodeJS.ReadableStream =
      enc === "gzip" ? res.pipe(zlib.createGunzip())
      : enc === "deflate" ? res.pipe(zlib.createInflate())
      : enc === "br" ? res.pipe(zlib.createBrotliDecompress())
      : res;
    const chunks: Buffer[] = [];
    let size = 0;
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      res.destroy();
      resolve(Buffer.concat(chunks).toString("utf8"));
    };
    stream.on("data", (c: Buffer) => {
      chunks.push(c);
      size += c.length;
      if (size >= MAX_HTML_BYTES) finish(); // og tags live in <head>; a truncated page is enough
    });
    stream.on("end", finish);
    stream.on("error", (e) => (done ? undefined : reject(e)));
  });
}

/** Fetches a public web page's HTML (capped), refusing private/internal destinations. */
export async function safeFetchHtml(rawUrl: string): Promise<string> {
  const run = async (): Promise<string> => {
    let u = parsePublicHttpUrl(rawUrl);
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      if (!u) throw new Error("bad url");
      const target = await resolvePublicHost(u.hostname);
      const res = await requestOnce(u, target);
      const status = res.statusCode ?? 0;
      if ([301, 302, 303, 307, 308].includes(status) && res.headers.location) {
        res.resume();
        u = parsePublicHttpUrl(res.headers.location, u.toString());
        continue;
      }
      if (status !== 200) {
        res.destroy();
        throw new Error(`status ${status}`);
      }
      if (!/^(text\/html|application\/xhtml)/i.test(String(res.headers["content-type"] ?? ""))) {
        res.destroy();
        throw new Error("not html");
      }
      return readCapped(res);
    }
    throw new Error("too many redirects");
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      run(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("timeout")), FETCH_DEADLINE_MS);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

const MAX_URL_CHARS = 2048;
const MAX_QUERY_CHARS = 300;
const MAX_IMAGE_BASE64_CHARS = 4_000_000; // Vercel caps request bodies at 4.5MB
const WISHLIST_RATE_LIMIT = 30; // per user per minute
const IMAGE_DATA_URL = /^data:(image\/(?:jpeg|png|webp|heic|heif));base64,([A-Za-z0-9+/]+={0,2})$/i;

// ── Auth + rate limit (inlined per function; keep in sync across api/*.ts) ───
// The caller must be signed in: their Supabase access token is verified with
// Supabase itself before any billed upstream call.

class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function bearerToken(header: string | string[] | undefined): string | null {
  const value = Array.isArray(header) ? header[0] : header;
  const match = value?.match(/^Bearer\s+(\S+)\s*$/i);
  return match ? match[1] : null;
}

const TRIAL_MS = 7 * 24 * 60 * 60 * 1000;

async function checkSubscriptionAccess(
  supabaseUrl: string,
  anonKey: string,
  token: string,
  user: { id: string; created_at?: unknown },
): Promise<boolean> {
  if (typeof user.created_at === "string") {
    const createdMs = Date.parse(user.created_at);
    if (Number.isFinite(createdMs) && Date.now() < createdMs + TRIAL_MS) return true;
  }
  let res: Response;
  try {
    res = await fetch(
      `${supabaseUrl}/rest/v1/subscriptions?select=status,grandfathered,expires_at&user_id=eq.${user.id}`,
      { headers: { apikey: anonKey, Authorization: `Bearer ${token}` } },
    );
  } catch {
    throw new HttpError(502, "Could not verify subscription status");
  }
  if (!res.ok) throw new HttpError(502, "Could not verify subscription status");
  const rows = (await res.json().catch(() => null)) as Array<{
    status?: string;
    grandfathered?: boolean;
    expires_at?: string | null;
  }> | null;
  const sub = Array.isArray(rows) ? rows[0] : null;
  if (!sub) return false;
  if (sub.grandfathered || sub.status === "grandfathered") return true;
  const active = sub.status === "active" || sub.status === "trialing" || sub.status === "grace_period";
  const notExpired = !sub.expires_at || Date.parse(sub.expires_at) > Date.now();
  return active && notExpired;
}

/** Resolves the user id from Supabase's own view of the access token and verifies active access. */
async function verifyUser(token: string | null): Promise<{ userId: string; token: string }> {
  const supabaseUrl = (process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL ?? "").replace(/\/$/, "");
  const anonKey = process.env.SUPABASE_ANON_KEY ?? process.env.VITE_SUPABASE_ANON_KEY ?? "";
  if (!supabaseUrl || !anonKey) {
    console.error("Supabase URL / anon key not configured");
    throw new HttpError(500, "Not configured on the server.");
  }
  if (!token || token === anonKey) throw new HttpError(401, "Sign in to use this feature.");
  let res: Response;
  try {
    res = await fetch(`${supabaseUrl}/auth/v1/user`, {
      headers: { apikey: anonKey, Authorization: `Bearer ${token}` },
    });
  } catch {
    throw new HttpError(502, "Could not reach the authentication service");
  }
  if (res.status === 401 || res.status === 403 || res.status === 404)
    throw new HttpError(401, "Your session has expired. Sign in again, then retry.");
  if (!res.ok) throw new HttpError(502, "Session check failed");
  const user = (await res.json().catch(() => null)) as { id?: unknown; created_at?: unknown } | null;
  if (!user || typeof user.id !== "string" || !UUID.test(user.id))
    throw new HttpError(401, "Your session has expired. Sign in again, then retry.");
  const allowed = await checkSubscriptionAccess(supabaseUrl, anonKey, token, {
    id: user.id,
    created_at: user.created_at,
  });
  if (!allowed) throw new HttpError(402, "Your 7-day free trial has ended. Subscribe to continue using Clem.");
  return { userId: user.id, token };
}

const RATE_WINDOW_MS = 60_000;
const hits = new Map<string, number[]>();

/** Best effort only: serverless instances are short-lived and not shared. */
function allowRequest(id: string, limit: number, now = Date.now()): boolean {
  const recent = (hits.get(id) ?? []).filter((t) => now - t < RATE_WINDOW_MS);
  if (recent.length >= limit) {
    hits.set(id, recent);
    return false;
  }
  recent.push(now);
  hits.set(id, recent);
  if (hits.size > 5000) hits.clear();
  return true;
}

// ── CORS (inlined per function; keep in sync across api/*.ts) ────────────────
const CORS_ORIGINS = new Set([
  "https://clemcloset.online",
  "capacitor://localhost",
  "ionic://localhost",
  "https://localhost",
  "http://localhost",
]);
const DEV_ORIGIN = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;

interface CorsRequest { method?: string; headers?: Record<string, string | string[] | undefined> }
interface CorsResponse { setHeader(name: string, value: string): unknown; status(code: number): { end(): unknown } }

/** Sets CORS headers; returns true when it fully answered an OPTIONS preflight. */
function handleCors(req: CorsRequest, res: CorsResponse): boolean {
  const origin = req.headers?.origin;
  if (typeof origin === "string" && (CORS_ORIGINS.has(origin) || DEV_ORIGIN.test(origin))) {
    res.setHeader("Access-Control-Allow-Origin", origin);
  }
  res.setHeader("Vary", "Origin");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
  res.setHeader("Access-Control-Max-Age", "86400");
  if (req.method === "OPTIONS") {
    res.status(204).end();
    return true;
  }
  return false;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export default async function handler(req: any, res: any) {
  if (handleCors(req, res)) return;
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  let userId: string;
  try {
    ({ userId } = await verifyUser(bearerToken(req.headers?.authorization)));
    if (!allowRequest(`wishlist:${userId}`, WISHLIST_RATE_LIMIT))
      throw new HttpError(429, "Too many requests. Try again in a minute.");
  } catch (err) {
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
    return res.status(500).json({ error: "Request failed" });
  }

  const { action, ...data } = (req.body && typeof req.body === "object" ? req.body : {}) as Record<string, unknown>;

  try {
    // ── Scrape: microlink.io (no API key needed) ──────────────────────────────
    if (action === "scrape") {
      const url = typeof data.url === "string" ? data.url.trim().slice(0, MAX_URL_CHARS + 1) : "";
      if (!url || url.length > MAX_URL_CHARS || !parsePublicHttpUrl(url))
        return res.status(400).json({ error: "Enter a valid http(s) link." });
      try {
        const TRACKING = /^(utm_|gclid|gclsrc|gbraid|wbraid|gad_|fbclid|msclkid)/i;
        let cleanUrl = url;
        try {
          const u = new URL(url);
          for (const key of [...u.searchParams.keys()]) {
            if (TRACKING.test(key)) u.searchParams.delete(key);
          }
          cleanUrl = u.toString();
        } catch { /* keep original */ }

        const mlRes = await fetch(`https://api.microlink.io?url=${encodeURIComponent(cleanUrl)}`, {
          signal: AbortSignal.timeout(8000),
        });
        const json = (await mlRes.json()) as {
          data?: { title?: string; description?: string; image?: { url?: string }; publisher?: string };
        };
        const d = json.data ?? {};
        let imageUrl: string | undefined = d.image?.url ?? undefined;

        // If microlink returned no image, try to extract og:image directly
        if (!imageUrl) {
          try {
            const html = await safeFetchHtml(cleanUrl);
            const ogMatch = html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i)
              ?? html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i);
            if (ogMatch?.[1]) imageUrl = ogMatch[1];
          } catch { /* keep no image */ }
        }

        return res.json({
          url,
          title: (d.title ?? titleFromLink(url)).slice(0, 140),
          image: imageUrl ? parsePublicHttpUrl(imageUrl, cleanUrl)?.toString() : undefined,
          brand: d.publisher ?? hostBrand(url),
          description: d.description?.slice(0, 200),
        });
      } catch {
        return res.json({ url, title: titleFromLink(url), brand: hostBrand(url) });
      }
    }

    // ── Search: Gemini with Google Search grounding ───────────────────────────
    if (action === "search") {
      const query = typeof data.query === "string" ? data.query.trim().slice(0, MAX_QUERY_CHARS) : "";
      if (!query) return res.status(400).json({ error: "query required" });
      const k = process.env.GEMINI_API_KEY || process.env.VITE_GEMINI_API_KEY;
      if (!k) return res.status(500).json({ error: "GEMINI_API_KEY missing" });

      // Slightly warmer default so look-scoped / regenerated queries vary; callers may override.
      const rawTemp = data.temperature;
      const temperature =
        typeof rawTemp === "number" && Number.isFinite(rawTemp)
          ? Math.min(1, Math.max(0, rawTemp))
          : 0.4;
      const rawLimit = data.imageLimit;
      const imageLimit =
        typeof rawLimit === "number" && Number.isFinite(rawLimit)
          ? Math.min(8, Math.max(1, Math.round(rawLimit)))
          : 8;

      const searchRes = await fetch(GEMINI, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": k },
        body: JSON.stringify({
          contents: [{
            role: "user",
            parts: [{ text: `Find fashion products to buy for: "${query}". Return a JSON array of up to 8 real purchasable products from actual retailers: [{"url":"<product page URL>","title":"<product name>","brand":"<brand>","price":"<current listed price when available>","description":"<brief description including color and garment type>"}]. Only include items with valid https product-page URLs. Respect the requested budget and avoided colors.` }],
          }],
          tools: [{ googleSearch: {} }],
          generationConfig: { temperature, maxOutputTokens: 1024 },
        }),
      });

      if (!searchRes.ok) return res.json([]);
      const json = (await searchRes.json()) as {
        candidates?: Array<{
          content?: { parts?: Array<{ text?: string }> };
          groundingMetadata?: { groundingChunks?: Array<{ web?: { uri?: string; title?: string } }> };
        }>;
      };

      const raw = json.candidates?.[0]?.content?.parts?.[0]?.text ?? "[]";
      const chunks = json.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];

      type Product = { url: string; title: string; brand?: string; price?: string; description?: string };
      let products: Product[] = [];
      try {
        const cleaned = raw.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();
        const parsed = JSON.parse(cleaned) as Product[];
        products = Array.isArray(parsed) ? parsed.filter((p) => p.url?.startsWith("http")) : [];
      } catch { /* ignore */ }

      // Fall back to grounding chunks if JSON parse fails or empty
      if (products.length === 0) {
        products = chunks
          .filter((c) => c.web?.uri?.startsWith("http"))
          .map((c) => ({ url: c.web!.uri!, title: c.web!.title ?? "Product", brand: hostBrand(c.web!.uri!) }));
      }

      // Fetch images for up to 8 candidates so look ranking has room to diversify
      const toImage = products.slice(0, imageLimit);
      const withImages = await Promise.all(
        toImage.map(async (p) => {
          try {
            const mlRes = await fetch(`https://api.microlink.io?url=${encodeURIComponent(p.url)}`, {
              signal: AbortSignal.timeout(4000),
            });
            const ml = (await mlRes.json()) as { data?: { image?: { url?: string } } };
            return {
              url: p.url,
              title: (p.title || "Product").slice(0, 140),
              brand: p.brand ?? hostBrand(p.url),
              price: p.price,
              description: (p.description ?? "").slice(0, 200),
              image: ml.data?.image?.url ?? undefined,
            };
          } catch {
            return {
              url: p.url,
              title: (p.title || "Product").slice(0, 140),
              brand: p.brand ?? hostBrand(p.url),
              price: p.price,
              description: (p.description ?? "").slice(0, 200),
            };
          }
        }),
      );

      return res.json(withImages);
    }

    // ── Identify: Gemini vision ───────────────────────────────────────────────
    if (action === "identify") {
      const image = typeof data.image === "string" ? data.image.trim() : "";
      if (image.length > MAX_IMAGE_BASE64_CHARS) return res.status(413).json({ error: "Image too large" });
      const imageMatch = IMAGE_DATA_URL.exec(image);
      if (!imageMatch) return res.status(400).json({ error: "image must be a base64 JPEG, PNG or WebP data URL" });
      const k = process.env.GEMINI_API_KEY || process.env.VITE_GEMINI_API_KEY;
      if (!k) return res.status(500).json({ error: "GEMINI_API_KEY missing" });

      const mimeType = imageMatch[1].toLowerCase();
      const base64 = imageMatch[2];

      const aiRes = await fetch(GEMINI, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": k },
        body: JSON.stringify({
          contents: [{
            role: "user",
            parts: [
              { text: 'You identify fashion garments in photos. Look at the single most prominent clothing or accessory item. Reply ONLY with compact JSON: {"query":"<6-10 word web search query to find this exact piece — include garment type, colour, fabric, silhouette, notable details>","description":"<one short sentence describing the piece>"}. No prose, no markdown.' },
              { inline_data: { mime_type: mimeType, data: base64 } },
            ],
          }],
          generationConfig: { temperature: 0.1, maxOutputTokens: 200, responseMimeType: "application/json" },
        }),
      });

      if (aiRes.status === 429) return res.status(429).json({ error: "Rate limited — try again in a moment." });
      if (!aiRes.ok) return res.status(502).json({ error: "Couldn't identify that photo. Try again." });

      const json = (await aiRes.json()) as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> };
      const raw = json.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
      const cleaned = raw.replace(/```json|```/g, "").trim();
      try {
        const parsed = JSON.parse(cleaned) as { query?: string; description?: string };
        const query = (parsed.query ?? "").slice(0, 120).trim();
        if (!query) throw new Error("empty");
        return res.json({ query, description: (parsed.description ?? "").slice(0, 200).trim() });
      } catch {
        return res.json({ query: cleaned.slice(0, 120) || "clothing item", description: "" });
      }
    }

    return res.status(400).json({ error: "Unknown action" });
  } catch (err) {
    console.error("wishlist failed", err instanceof Error ? err.name : "unknown");
    return res.status(500).json({ error: "Server error" });
  }
}

const REPLICATE_API_KEY = process.env.REPLICATE_API_KEY;
const SUPABASE_URL = process.env.VITE_SUPABASE_URL;
const SUPABASE_ANON_KEY = process.env.VITE_SUPABASE_ANON_KEY;

const CLEAN_SUFFIX = " Remove any visible spots, stains, lint, or blemishes from the fabric so the item looks pristine.";
const BG = "warm linen (#F0E2CE) background";

type StudioStyle = "studio" | "editorial" | "luxe" | "casual";

const PROMPTS: Record<StudioStyle, Record<string, string>> = {
  studio: {
    garment: `Professional e-commerce product photography of this clothing item. Show it shaped and structured on a ghost mannequin — invisible body form, no visible person. ${BG}. Centered, even studio lighting, sharp fabric details.`,
    bottoms: `Professional flat lay product photography. The clothing item laid perfectly flat on a ${BG}. Centered, top-down view, even overhead lighting, studio quality.`,
    product: `Professional luxury e-commerce product photography on a ${BG}. The item centered with a subtle soft shadow beneath. Warm, even studio lighting. Clean, minimal, sharp details.`,
    default: `Professional e-commerce product photography on a ${BG}. Centered, even studio lighting, clean and minimal.`,
  },
  editorial: {
    garment: `High-fashion editorial photography. This garment shaped on a ghost mannequin at a slightly dynamic angle. ${BG}. Dramatic side lighting with soft fill — bold, structured, aspirational. Fashion magazine quality.`,
    bottoms: `Editorial fashion flat lay photography. The garment artfully arranged with fabric texture prominent and a touch of asymmetry. ${BG}. Dramatic overhead lighting. Fashion magazine quality.`,
    product: `Fashion editorial product photography on a ${BG}. The item at a dynamic 3/4 angle with dramatic accent lighting. Bold and striking. Fashion magazine quality.`,
    default: `High-fashion editorial clothing photography on a ${BG}. Dynamic angle, dramatic lighting. Fashion magazine quality.`,
  },
  luxe: {
    garment: `Luxury fashion house product photography. Ghost mannequin — invisible body form, no visible person. ${BG}. Dramatic chiaroscuro lighting — rich shadows, precise fabric highlights. Premium catalog quality.`,
    bottoms: `Luxury flat lay photography on a ${BG}. Precise architectural fold with moody, dramatic overhead lighting and deep shadows. Premium fashion catalog quality.`,
    product: `Luxury product photography on a ${BG}. Dramatic accent lighting with deep moody shadows. High-end retail advertisement style — exquisite and aspirational.`,
    default: `Luxury fashion house product photography on a ${BG}. Dramatic chiaroscuro lighting, rich shadows. Premium catalog quality.`,
  },
  casual: {
    garment: `Casual everyday clothing photography. The garment on a ghost mannequin or relaxed natural fold. ${BG}. Soft, warm natural window light. Approachable and authentic — like a well-curated Instagram post.`,
    bottoms: `Casual lifestyle flat lay photography. Garment laid naturally with relaxed folds on a ${BG}. Soft natural side lighting, warm tones. Clean everyday aesthetic.`,
    product: `Casual lifestyle product photography on a ${BG}. Soft natural light, warm tones. Relatable and clean everyday style.`,
    default: `Casual lifestyle clothing photography on a ${BG}. Soft natural light, warm tones. Approachable everyday aesthetic.`,
  },
};

function buildPrompt(category: string, style: StudioStyle = "studio", description?: string): string {
  const set = PROMPTS[style] ?? PROMPTS.studio;
  let prompt: string;
  switch (category) {
    case "Tops": case "Sweaters": case "Outerwear": case "Dresses":
      prompt = set.garment; break;
    case "Bottoms":
      prompt = set.bottoms; break;
    case "Shoes": case "Accessories":
      // For small items like belts, necklaces, shoes — lead with the specific item name
      prompt = description
        ? `Product photography of this ${description}. ${set.product}`
        : set.product;
      break;
    default:
      prompt = set.default;
  }
  return prompt + CLEAN_SUFFIX;
}

/**
 * Upload base64 image to Supabase Storage so Grok gets a public HTTPS URL
 * with a proper file extension (.jpg/.png/.webp) — Grok validates the extension.
 */
async function uploadTempImage(
  image: { mimeType: string; buffer: Buffer },
  userId: string,
  userToken: string,
): Promise<{ url: string; path: string }> {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) throw new Error("Supabase credentials not configured");

  const { mimeType, buffer } = image;
  const ext = mimeType === "image/jpeg" ? "jpg" : mimeType === "image/png" ? "png" : "webp";

  // Under the user's own folder (same as closet uploads), so it is written with the user's
  // token, never the anon key, and account deletion removes any leftovers.
  const path = `${userId}/studio-temp/${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`;

  const res = await fetch(`${SUPABASE_URL}/storage/v1/object/closet-images/${path}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${userToken}`,
      apikey: SUPABASE_ANON_KEY,
      "Content-Type": mimeType,
    },
    body: buffer,
  });

  if (!res.ok) {
    const err = await res.text();
    console.error("studio: temp upload failed", res.status, err.slice(0, 200));
    throw new Error("Temp image upload failed");
  }

  return {
    url: `${SUPABASE_URL}/storage/v1/object/public/closet-images/${path}`,
    path,
  };
}

/** Delete temp image from Supabase after processing (best-effort cleanup). */
async function deleteTempImage(path: string, userToken: string): Promise<void> {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) return;
  await fetch(`${SUPABASE_URL}/storage/v1/object/closet-images/${path}`, {
    method: "DELETE",
    headers: {
      Authorization: `Bearer ${userToken}`,
      apikey: SUPABASE_ANON_KEY,
    },
  }).catch(() => { /* ignore cleanup errors */ });
}

/** Download the Grok output URL server-side and return as a base64 data URL. */
async function downloadAsBase64(url: string): Promise<string> {
  if (!/^https:\/\//i.test(url)) throw new Error("Unexpected output URL");
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Failed to download output image: ${res.status}`);
  const contentType = res.headers.get("content-type") ?? "image/jpeg";
  const buffer = Buffer.from(await res.arrayBuffer());
  return `data:${contentType};base64,${buffer.toString("base64")}`;
}

interface Prediction {
  id: string;
  status: string;
  output?: string[] | string;
  error?: string;
  urls?: { get: string };
}

function extractOutputUrl(output: string[] | string | undefined): string | undefined {
  if (!output) return undefined;
  if (typeof output === "string") return output || undefined;
  return output[0] || undefined;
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

const STUDIO_STYLES: readonly string[] = ["studio", "editorial", "luxe", "casual"];
const CATEGORIES: readonly string[] = ["Tops", "Bottoms", "Dresses", "Sweaters", "Shoes", "Accessories", "Outerwear"];
const MAX_INPUT_BYTES = 3_500_000; // Vercel caps request bodies at 4.5MB
const STUDIO_RATE_LIMIT = 6; // per user per minute; each call is a paid generation
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

/** Validates `data:image/...;base64,...` and checks the bytes really are a JPEG, PNG or WebP. */
function parseImage(value: unknown): { mimeType: string; buffer: Buffer } {
  if (typeof value !== "string" || !value) throw new HttpError(400, "imageBase64 required");
  let data = value.trim();
  if (data.startsWith("data:")) {
    const comma = data.indexOf(",");
    if (comma < 0 || !/^data:image\/[a-z0-9.+-]+;base64$/i.test(data.slice(0, comma)))
      throw new HttpError(400, "imageBase64 must be a base64 image");
    data = data.slice(comma + 1);
  }
  if (data.length > Math.ceil(MAX_INPUT_BYTES / 3) * 4 + 4) throw new HttpError(413, "Image too large (max 3.5MB)");
  if (!data || data.length % 4 === 1 || !BASE64.test(data)) throw new HttpError(400, "imageBase64 must be valid base64");
  const buffer = Buffer.from(data, "base64");
  if (buffer.length > MAX_INPUT_BYTES) throw new HttpError(413, "Image too large (max 3.5MB)");
  let mimeType: string | null = null;
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) mimeType = "image/jpeg";
  else if (buffer.subarray(0, 4).toString("hex") === "89504e47") mimeType = "image/png";
  else if (buffer.subarray(0, 4).toString("ascii") === "RIFF" && buffer.subarray(8, 12).toString("ascii") === "WEBP")
    mimeType = "image/webp";
  if (!mimeType) throw new HttpError(400, "Unsupported image type (use JPEG, PNG or WebP)");
  return { mimeType, buffer };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export default async function handler(req: any, res: any) {
  if (handleCors(req, res)) return;
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });

  let userId: string;
  let userToken: string;
  let image: { mimeType: string; buffer: Buffer };
  let prompt: string;
  try {
    ({ userId, token: userToken } = await verifyUser(bearerToken(req.headers?.authorization)));
    if (!allowRequest(`studio:${userId}`, STUDIO_RATE_LIMIT))
      throw new HttpError(429, "Too many studio edits. Try again in a minute.");

    const body = (req.body && typeof req.body === "object" ? req.body : {}) as {
      imageBase64?: unknown; category?: unknown; style?: unknown; description?: unknown;
    };
    image = parseImage(body.imageBase64);
    if (body.category != null && !(typeof body.category === "string" && CATEGORIES.includes(body.category)))
      throw new HttpError(400, "Invalid category");
    if (body.style != null && !(typeof body.style === "string" && STUDIO_STYLES.includes(body.style)))
      throw new HttpError(400, "Invalid style");
    const description = typeof body.description === "string"
      ? body.description.replace(/[\r\n]+/g, " ").trim().slice(0, 80) || undefined
      : undefined;
    if (!REPLICATE_API_KEY) return res.status(500).json({ error: "Studio is not configured on the server." });
    prompt = buildPrompt((body.category as string | null | undefined) ?? "", (body.style as StudioStyle | null | undefined) ?? "studio", description);
  } catch (err) {
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
    return res.status(500).json({ error: "Studio edit failed" });
  }

  // Upload to Supabase to get a public HTTPS URL with file extension for Grok
  let tempPath: string;
  let imageUrl: string;
  try {
    ({ url: imageUrl, path: tempPath } = await uploadTempImage(image, userId, userToken));
  } catch (e) {
    console.error("studio: upload error", e instanceof Error ? e.message : "unknown");
    return res.status(500).json({ error: "Couldn't prepare the image. Please try again." });
  }

  // Call Grok Imagine Image
  let prediction: Prediction;
  try {
    const createRes = await fetch("https://api.replicate.com/v1/models/xai/grok-imagine-image/predictions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${REPLICATE_API_KEY}`,
        "Content-Type": "application/json",
        Prefer: "wait",
      },
      body: JSON.stringify({
        input: { prompt, image: imageUrl },
      }),
    });

    if (!createRes.ok) {
      const err = await createRes.text();
      deleteTempImage(tempPath, userToken);
      console.error("studio: Replicate error", createRes.status, err.slice(0, 300));
      return res.status(createRes.status === 429 ? 429 : 502).json({ error: createRes.status === 429 ? "The studio is busy right now. Try again in a minute." : "AI studio error" });
    }

    prediction = (await createRes.json()) as Prediction;
  } catch (e) {
    deleteTempImage(tempPath, userToken);
    console.error("studio: network error", e instanceof Error ? e.name : "unknown");
    return res.status(502).json({ error: "AI studio error" });
  }

  async function succeed(outputUrl: string) {
    deleteTempImage(tempPath, userToken);
    try {
      const imageData = await downloadAsBase64(outputUrl);
      return res.json({ imageData });
    } catch (e) {
      console.error("studio: download failed", e instanceof Error ? e.message : "unknown");
      return res.status(502).json({ error: "AI studio error" });
    }
  }

  // Synchronous result (Prefer: wait resolved within 60s)
  const syncUrl = extractOutputUrl(prediction.output);
  if (prediction.status === "succeeded" && syncUrl) return succeed(syncUrl);
  if (prediction.error) { deleteTempImage(tempPath, userToken); console.error("studio: prediction error", String(prediction.error).slice(0, 200)); return res.status(502).json({ error: "AI studio error" }); }

  // Async polling fallback
  const pollUrl = prediction.urls?.get ?? `https://api.replicate.com/v1/predictions/${prediction.id}`;
  for (let i = 0; i < 20; i++) {
    await new Promise((r) => setTimeout(r, 1500));
    try {
      const pollRes = await fetch(pollUrl, { headers: { Authorization: `Bearer ${REPLICATE_API_KEY}` } });
      const p = (await pollRes.json()) as Prediction;
      const pollOutputUrl = extractOutputUrl(p.output);
      if (p.status === "succeeded" && pollOutputUrl) return succeed(pollOutputUrl);
      if (p.status === "failed" || p.error) { deleteTempImage(tempPath, userToken); console.error("studio: prediction failed", String(p.error ?? "").slice(0, 200)); return res.status(502).json({ error: "AI studio error" }); }
    } catch { /* retry */ }
  }

  deleteTempImage(tempPath, userToken);
  return res.status(504).json({ error: "Timed out waiting for Grok — try again" });
}

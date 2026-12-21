// Clothing photo edits (background clean, flat lay, smart, random) via Google
// Gemini image editing. Replaces the old client-side third-party calls so no
// image API key ships in the app.
//
// The caller must be signed in: their Supabase access token is verified with
// Supabase itself before any (billed) Gemini call. Never log keys or image data.
//
// Env (Vercel project settings):
//   GEMINI_API_KEY      — falls back to VITE_GEMINI_API_KEY like color-analysis.ts.
//   GEMINI_IMAGE_MODEL  — optional override of DEFAULT_MODEL.
//   SUPABASE_URL / SUPABASE_ANON_KEY — fall back to the VITE_ names.

const DEFAULT_MODEL = "gemini-3.1-flash-image";
const GEMINI_BASE = "https://generativelanguage.googleapis.com/v1beta/models";
const GEMINI_TIMEOUT_MS = 55_000;

// Vercel caps request and response bodies at 4.5MB.
const MAX_INPUT_BYTES = 3_500_000;
const MAX_OUTPUT_BASE64_CHARS = 4_200_000;

// Per signed-in user. Best effort only: serverless instances are short-lived and not shared.
const RATE_LIMIT = 12;
const RATE_WINDOW_MS = 60_000;

export const MODES = ["cutout", "flatlay", "smart", "random"] as const;
export type Mode = (typeof MODES)[number];

export const CATEGORIES = [
  "Tops",
  "Bottoms",
  "Dresses",
  "Sweaters",
  "Shoes",
  "Accessories",
  "Outerwear",
] as const;
export type Category = (typeof CATEGORIES)[number];

export const STYLES = ["studio", "editorial", "luxe", "casual"] as const;
export type Style = (typeof STYLES)[number];

type Fetch = typeof fetch;

export class EditError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

// ── Prompts ──────────────────────────────────────────────────────────────────

const LINEN = "plain, seamless warm linen-colored (hex #F0E2CE) studio background";
const WHITE = "plain, seamless pure white (hex #FFFFFF) studio background";

const FIDELITY =
  "This is a photo of a real clothing item someone owns. Keep the item itself exactly as it is: " +
  "same colors, pattern, print, logos, text on the item, fabric texture, stitching, buttons, " +
  "hardware, proportions and cut. Do not redesign, recolor, restyle or 'improve' it, do not add " +
  "or remove any design details, and do not invent parts of the item that are not visible. " +
  "Show only this one item: no people, hands, body parts, mannequins with visible bodies, props, " +
  "other clothing, hangers (unless asked), text, watermarks or borders. " +
  "Keep the whole item in frame, centered, with a small even margin around it. Photorealistic.";

const STYLE_LIGHTING: Record<Style, string> = {
  studio: "Even, soft e-commerce studio lighting.",
  editorial: "Soft directional fashion-editorial lighting with gentle fill.",
  luxe: "Refined premium-catalog lighting with soft, controlled shadows.",
  casual: "Soft, warm natural window light.",
};

const EFFECTS = {
  cutout:
    `Remove the original background completely and place the item on a ${LINEN}. ` +
    "Keep the item's original shape and angle; only the background changes.",
  flatlay:
    `Present the item as a neat, professional flat lay photographed straight from above, laid flat ` +
    `and smoothly arranged on a ${LINEN}, with natural, subtle shadows.`,
  ghostMannequin:
    "Present the item in 'ghost mannequin' (invisible mannequin) style: shaped as if worn by an " +
    `invisible body, with no person or mannequin visible, front view, on a ${LINEN}.`,
  softShadow:
    `Remove the original background and place the item on a ${WHITE} with a soft, realistic ` +
    "contact shadow beneath it, like a clean product shot.",
  beautify:
    `Remove the original background and place the item on a ${WHITE}. Make it look like a polished ` +
    "product photo: even exposure, accurate colors, crisp detail, without changing the item.",
  ironing:
    `Remove the original background and place the item on a ${LINEN}. Smooth out creases and ` +
    "wrinkles in the fabric so it looks freshly pressed, without changing its shape or details.",
} as const;
type Effect = keyof typeof EFFECTS;

export const RANDOM_EFFECTS: ReadonlyArray<{ label: string; effect: Effect }> = [
  { label: "Flat lay", effect: "flatlay" },
  { label: "Ghost mannequin", effect: "ghostMannequin" },
  { label: "Soft shadow", effect: "softShadow" },
  { label: "Beautify", effect: "beautify" },
  { label: "Ironing", effect: "ironing" },
];

/** Same mapping the app used before: garments ghost mannequin, bottoms flat lay, the rest product shot. */
export function smartEffect(category: Category): Effect {
  switch (category) {
    case "Tops":
    case "Sweaters":
    case "Outerwear":
    case "Dresses":
      return "ghostMannequin";
    case "Bottoms":
      return "flatlay";
    case "Shoes":
    case "Accessories":
      return "softShadow";
  }
}

export function buildPrompt(effect: Effect, style: Style, category?: Category): string {
  const subject = category ? ` The item is from the "${category}" category.` : "";
  return `Edit this photo of a clothing item.${subject} ${EFFECTS[effect]} ${STYLE_LIGHTING[style]} ${FIDELITY}`;
}

// ── Validation ───────────────────────────────────────────────────────────────

export interface EditRequest {
  mode: Mode;
  category?: Category;
  style: Style;
  mimeType: "image/jpeg" | "image/png" | "image/webp";
  data: string;
}

const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

function sniffMime(bytes: Buffer): EditRequest["mimeType"] | null {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.subarray(0, 4).toString("hex") === "89504e47") return "image/png";
  if (bytes.subarray(0, 4).toString("ascii") === "RIFF" && bytes.subarray(8, 12).toString("ascii") === "WEBP")
    return "image/webp";
  return null;
}

function isOneOf<T extends string>(list: readonly T[], value: unknown): value is T {
  return typeof value === "string" && (list as readonly string[]).includes(value);
}

export function parseEditRequest(body: unknown): EditRequest {
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new EditError(400, "Invalid JSON");
  const b = body as Record<string, unknown>;

  if (!isOneOf(MODES, b.mode)) throw new EditError(400, "Invalid mode");
  if (b.category !== undefined && b.category !== null && !isOneOf(CATEGORIES, b.category))
    throw new EditError(400, "Invalid category");
  const category = isOneOf(CATEGORIES, b.category) ? b.category : undefined;
  if (b.mode === "smart" && !category) throw new EditError(400, "category is required for smart edits");
  if (b.style !== undefined && b.style !== null && !isOneOf(STYLES, b.style)) throw new EditError(400, "Invalid style");
  const style = isOneOf(STYLES, b.style) ? b.style : "studio";

  if (typeof b.imageBase64 !== "string" || !b.imageBase64) throw new EditError(400, "imageBase64 required");
  let data = b.imageBase64.trim();
  let declared: string | null = null;
  if (data.startsWith("data:")) {
    const comma = data.indexOf(",");
    const header = comma > 0 ? /^data:([a-z0-9.+/-]+);base64$/i.exec(data.slice(0, comma)) : null;
    if (!header) throw new EditError(400, "imageBase64 must be a base64 image");
    declared = header[1].toLowerCase();
    if (!declared.startsWith("image/")) throw new EditError(400, "imageBase64 must be an image");
    data = data.slice(comma + 1);
  }
  if (data.length > Math.ceil(MAX_INPUT_BYTES / 3) * 4 + 4) throw new EditError(413, "Image too large (max 3.5MB)");
  if (!data || data.length % 4 === 1 || !BASE64.test(data)) throw new EditError(400, "imageBase64 must be valid base64");

  const bytes = Buffer.from(data, "base64");
  if (bytes.length > MAX_INPUT_BYTES) throw new EditError(413, "Image too large (max 3.5MB)");
  const mimeType = sniffMime(bytes);
  if (!mimeType) throw new EditError(400, "Unsupported image type (use JPEG, PNG or WebP)");
  if (declared && declared !== mimeType && !(declared === "image/jpg" && mimeType === "image/jpeg"))
    throw new EditError(400, "Image type does not match its data");

  return { mode: b.mode, category, style, mimeType, data };
}

// ── Auth ─────────────────────────────────────────────────────────────────────

export interface AuthConfig {
  supabaseUrl: string;
  anonKey: string;
}

export function authConfigFromEnv(env: Record<string, string | undefined>): AuthConfig | null {
  const supabaseUrl = (env.SUPABASE_URL ?? env.VITE_SUPABASE_URL ?? "").replace(/\/$/, "");
  const anonKey = env.SUPABASE_ANON_KEY ?? env.VITE_SUPABASE_ANON_KEY ?? "";
  if (!supabaseUrl || !anonKey) return null;
  return { supabaseUrl, anonKey };
}

export function bearerToken(header: string | string[] | undefined): string | null {
  const value = Array.isArray(header) ? header[0] : header;
  const match = value?.match(/^Bearer\s+(\S+)\s*$/i);
  return match ? match[1] : null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const TRIAL_MS = 7 * 24 * 60 * 60 * 1000;

async function checkSubscriptionAccess(
  fetchFn: Fetch,
  supabaseUrl: string,
  anonKey: string,
  accessToken: string,
  user: { id: string; created_at?: unknown },
): Promise<boolean> {
  if (typeof user.created_at === "string") {
    const createdMs = Date.parse(user.created_at);
    if (Number.isFinite(createdMs) && Date.now() < createdMs + TRIAL_MS) return true;
  }
  let res: Response;
  try {
    res = await fetchFn(
      `${supabaseUrl}/rest/v1/subscriptions?select=status,grandfathered,expires_at&user_id=eq.${user.id}`,
      { headers: { apikey: anonKey, Authorization: `Bearer ${accessToken}` } },
    );
  } catch {
    throw new EditError(502, "Could not verify subscription status");
  }
  if (!res.ok) throw new EditError(502, "Could not verify subscription status");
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
export async function verifyUser(fetchFn: Fetch, cfg: AuthConfig, accessToken: string): Promise<string> {
  if (accessToken === cfg.anonKey) throw new EditError(401, "Sign in to edit photos.");
  let res: Response;
  try {
    res = await fetchFn(`${cfg.supabaseUrl}/auth/v1/user`, {
      headers: { apikey: cfg.anonKey, Authorization: `Bearer ${accessToken}` },
    });
  } catch {
    throw new EditError(502, "Could not reach the authentication service");
  }
  if (res.status === 401 || res.status === 403 || res.status === 404)
    throw new EditError(401, "Your session has expired. Sign in again, then retry.");
  if (!res.ok) throw new EditError(502, "Session check failed");
  const user = (await res.json().catch(() => null)) as { id?: unknown; created_at?: unknown } | null;
  if (!user || typeof user.id !== "string" || !UUID.test(user.id))
    throw new EditError(401, "Your session has expired. Sign in again, then retry.");
  const allowed = await checkSubscriptionAccess(fetchFn, cfg.supabaseUrl, cfg.anonKey, accessToken, {
    id: user.id,
    created_at: user.created_at,
  });
  if (!allowed) throw new EditError(402, "Your 7-day free trial has ended. Subscribe to continue using Clem.");
  return user.id;
}

const hits = new Map<string, number[]>();

/** Returns false once `id` has used RATE_LIMIT edits in the last RATE_WINDOW_MS. */
export function allowRequest(id: string, now = Date.now()): boolean {
  const recent = (hits.get(id) ?? []).filter((t) => now - t < RATE_WINDOW_MS);
  if (recent.length >= RATE_LIMIT) {
    hits.set(id, recent);
    return false;
  }
  recent.push(now);
  hits.set(id, recent);
  if (hits.size > 5000) hits.clear();
  return true;
}

// ── Gemini ───────────────────────────────────────────────────────────────────

const BLOCK_FINISH_REASONS = new Set([
  "SAFETY",
  "PROHIBITED_CONTENT",
  "BLOCKLIST",
  "SPII",
  "RECITATION",
  "IMAGE_SAFETY",
  "IMAGE_PROHIBITED_CONTENT",
  "IMAGE_RECITATION",
  "IMAGE_OTHER",
  "NO_IMAGE",
]);

interface InlineData {
  mimeType?: string;
  mime_type?: string;
  data?: string;
}
interface GeminiResponse {
  promptFeedback?: { blockReason?: string };
  candidates?: Array<{
    finishReason?: string;
    content?: { parts?: Array<{ text?: string; thought?: boolean; inlineData?: InlineData; inline_data?: InlineData }> };
  }>;
}

export function geminiRequestBody(req: EditRequest, prompt: string, model: string): Record<string, unknown> {
  const generationConfig: Record<string, unknown> = { responseModalities: ["IMAGE", "TEXT"] };
  // 1K output keeps the base64 response under Vercel's 4.5MB cap; only Gemini 3 image models accept imageSize.
  if (/^gemini-3/.test(model)) generationConfig.imageConfig = { imageSize: "1K" };
  return {
    contents: [
      {
        role: "user",
        parts: [{ inline_data: { mime_type: req.mimeType, data: req.data } }, { text: prompt }],
      },
    ],
    generationConfig,
  };
}

const UNEDITABLE = "Couldn't edit this photo. Try a clear, well-lit photo of a single clothing item.";

export async function callGemini(
  fetchFn: Fetch,
  key: string,
  model: string,
  req: EditRequest,
  prompt: string,
): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), GEMINI_TIMEOUT_MS);
  let upstream: Response;
  try {
    upstream = await fetchFn(`${GEMINI_BASE}/${encodeURIComponent(model)}:generateContent`, {
      method: "POST",
      headers: { "x-goog-api-key": key, "Content-Type": "application/json" },
      body: JSON.stringify(geminiRequestBody(req, prompt, model)),
      signal: controller.signal,
    });
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError")
      throw new EditError(504, "The photo edit took too long. Please try again.");
    console.error("image-edit: Gemini request failed", err instanceof Error ? err.name : "unknown");
    throw new EditError(502, "AI image service error");
  } finally {
    clearTimeout(timer);
  }

  if (!upstream.ok) {
    const text = (await upstream.text().catch(() => "")).split(key).join("[redacted]");
    console.error("image-edit: Gemini API error", upstream.status, text.slice(0, 400));
    if (upstream.status === 429)
      throw new EditError(429, "The AI photo editor is busy right now. Try again in a minute.");
    throw new EditError(502, "AI image service error");
  }

  const data = (await upstream.json().catch(() => null)) as GeminiResponse | null;
  const candidate = data?.candidates?.[0];
  const parts = candidate?.content?.parts ?? [];
  const image = parts
    .filter((p) => !p.thought)
    .map((p) => p.inlineData ?? p.inline_data)
    .filter((d): d is InlineData => !!d?.data && /^image\//.test(d.mimeType ?? d.mime_type ?? ""))
    .pop();

  if (!image?.data) {
    const reason = data?.promptFeedback?.blockReason || candidate?.finishReason || "no candidates";
    console.error("image-edit: Gemini returned no image", reason);
    if (!data) throw new EditError(502, "AI image service error");
    if (!candidate || data.promptFeedback?.blockReason || BLOCK_FINISH_REASONS.has(reason) || reason === "STOP")
      throw new EditError(422, UNEDITABLE);
    throw new EditError(502, "AI image service error");
  }
  if (image.data.length > MAX_OUTPUT_BASE64_CHARS) {
    console.error("image-edit: Gemini image too large to return", image.data.length);
    throw new EditError(502, "The edited photo was too large. Try a smaller photo.");
  }
  return `data:${(image.mimeType ?? image.mime_type)!.toLowerCase()};base64,${image.data}`;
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

interface CorsRequest {
  method?: string;
  headers?: Record<string, string | string[] | undefined>;
}
interface CorsResponse {
  setHeader(name: string, value: string): unknown;
  status(code: number): { end(): unknown };
}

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

/** Vercel parses JSON bodies lazily and throws on malformed JSON. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function readJsonBody(req: any): unknown {
  try {
    const body = req.body;
    if (typeof body === "string") return JSON.parse(body);
    return body ?? null;
  } catch {
    return null;
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export default async function handler(req: any, res: any) {
  if (handleCors(req, res)) return;
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });

  const key = process.env.GEMINI_API_KEY || process.env.VITE_GEMINI_API_KEY;
  const auth = authConfigFromEnv(process.env);
  if (!key || !auth) {
    console.error("image-edit: GEMINI_API_KEY or Supabase URL / anon key not configured");
    return res.status(500).json({ error: "Photo editing is not configured on the server." });
  }
  const model = (process.env.GEMINI_IMAGE_MODEL || DEFAULT_MODEL).trim();

  try {
    const token = bearerToken(req.headers?.authorization);
    if (!token) throw new EditError(401, "Sign in to edit photos.");
    const userId = await verifyUser(fetch, auth, token);
    if (!allowRequest(userId)) throw new EditError(429, "Too many photo edits. Try again in a minute.");

    const edit = parseEditRequest(readJsonBody(req));
    let effect: Effect;
    let label: string | undefined;
    if (edit.mode === "random") {
      const pick = RANDOM_EFFECTS[Math.floor(Math.random() * RANDOM_EFFECTS.length)];
      effect = pick.effect;
      label = pick.label;
    } else if (edit.mode === "smart") {
      effect = smartEffect(edit.category!);
    } else {
      effect = edit.mode;
    }

    const imageData = await callGemini(fetch, key, model, edit, buildPrompt(effect, edit.style, edit.category));
    return res.status(200).json(label ? { imageData, label } : { imageData });
  } catch (err) {
    if (err instanceof EditError) return res.status(err.status).json({ error: err.message });
    console.error("image-edit failed", err instanceof Error ? err.name : "unknown");
    return res.status(500).json({ error: "Photo edit failed." });
  }
}

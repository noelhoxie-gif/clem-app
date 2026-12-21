// Virtual try-on (pilot): draws the signed-in user, in their own photo, wearing one look from
// their closet, using Google Gemini image editing. Auth, CORS and rate limiting follow
// api/image-edit.ts. These helpers are inlined per function, so keep them in sync across api/*.ts.
//
// The person's photo is used for this one request and is never stored here.
//
// Env (Vercel project settings):
//   GEMINI_API_KEY       - falls back to VITE_GEMINI_API_KEY.
//   GEMINI_RENDER_MODEL  - optional override of DEFAULT_MODEL.
//   SUPABASE_URL / SUPABASE_ANON_KEY - fall back to the VITE_ names.

const DEFAULT_MODEL = "gemini-3.1-flash-image";
const GEMINI_BASE = "https://generativelanguage.googleapis.com/v1beta/models";
const GEMINI_TIMEOUT_MS = 55_000;

// Vercel caps request bodies at 4.5MB. Base64 adds about a third, so these per-image limits
// keep the whole request (person plus up to five pieces) under that cap.
const MAX_PIECES = 5;
const MAX_PERSON_BYTES = 1_200_000;
const MAX_PIECE_BYTES = 300_000;
const MAX_OUTPUT_BASE64_CHARS = 4_200_000;
const MAX_LABEL = 80;

// Per signed-in user. Each render is a paid generation, so the limit is low.
const RATE_LIMIT = 6;
const RATE_WINDOW_MS = 60_000;

export const MIME_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export type MimeType = (typeof MIME_TYPES)[number];

export interface RenderImage {
  mimeType: MimeType;
  data: string;
}
export interface RenderPiece extends RenderImage {
  label: string;
}
export interface RenderRequest {
  person: RenderImage;
  pieces: RenderPiece[];
}

type Fetch = typeof fetch;

export class RenderError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

// ── Validation ───────────────────────────────────────────────────────────────

const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

export function sniffMime(bytes: Buffer): MimeType | null {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.subarray(0, 4).toString("hex") === "89504e47") return "image/png";
  if (bytes.subarray(0, 4).toString("ascii") === "RIFF" && bytes.subarray(8, 12).toString("ascii") === "WEBP")
    return "image/webp";
  return null;
}

/** Accepts only a base64 data URL, checks the real bytes match the declared type, and caps the size. */
export function parseImage(value: unknown, what: string, maxBytes: number): RenderImage {
  if (typeof value !== "string" || !value.startsWith("data:"))
    throw new RenderError(400, `${what} must be an image data URL`);
  const comma = value.indexOf(",");
  const header = comma > 0 ? /^data:([a-z0-9.+/-]+);base64$/i.exec(value.slice(0, comma)) : null;
  if (!header) throw new RenderError(400, `${what} must be base64 encoded`);
  const declared = header[1].toLowerCase();
  const data = value.slice(comma + 1).trim();
  if (!data || data.length % 4 === 1 || !BASE64.test(data)) throw new RenderError(400, `${what} is not valid base64`);
  if (data.length > Math.ceil(maxBytes / 3) * 4 + 4) throw new RenderError(413, `${what} is too large`);
  const bytes = Buffer.from(data, "base64");
  if (bytes.length > maxBytes) throw new RenderError(413, `${what} is too large`);
  const mimeType = sniffMime(bytes);
  if (!mimeType) throw new RenderError(400, `${what} must be a JPEG, PNG or WebP`);
  if (declared !== mimeType && !(declared === "image/jpg" && mimeType === "image/jpeg"))
    throw new RenderError(400, `${what} type does not match its data`);
  return { mimeType, data };
}

/** Labels go into the prompt, so keep them short and free of line breaks. */
export function cleanLabel(value: unknown): string {
  const raw = typeof value === "string" ? value : "";
  const printable = Array.from(raw, (ch) => (ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127 ? " " : ch)).join("");
  const text = printable.replace(/\s+/g, " ").trim();
  return text ? text.slice(0, MAX_LABEL) : "Clothing item";
}

export function parseRenderRequest(body: unknown): RenderRequest {
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new RenderError(400, "Invalid JSON");
  const b = body as Record<string, unknown>;
  const person = parseImage(b.personImage, "personImage", MAX_PERSON_BYTES);
  if (!Array.isArray(b.pieces) || b.pieces.length === 0) throw new RenderError(400, "Choose at least one piece");
  if (b.pieces.length > MAX_PIECES) throw new RenderError(400, `Up to ${MAX_PIECES} pieces per look`);
  const pieces = b.pieces.map((raw, i) => {
    const piece = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
    const image = parseImage(piece.image, `Piece ${i + 1}`, MAX_PIECE_BYTES);
    return { ...image, label: cleanLabel(piece.label) };
  });
  return { person, pieces };
}

// ── Gemini ───────────────────────────────────────────────────────────────────

/** The instruction for the model. Labels are listed in the same order as the images that follow. */
export function buildRenderPrompt(labels: string[]): string {
  const list = labels.map((label, i) => `${i + 1}. ${label}`).join("\n");
  return (
    "Image 1 is a photo of a person. The pieces below are clothing and shoes they own, each shown in its own photo " +
    "right after its label.\n" +
    list +
    "\n\nCreate one photorealistic, full-length photo of this same person wearing all of these pieces together as one outfit. " +
    "Dress them exactly in the pieces shown: same colours, prints, fabric, cut and length. Fit them naturally to the person's body. " +
    "Keep the person unchanged: same face, hair, skin tone, body shape, pose and expression. Keep the original background and lighting. " +
    "Do not add any other clothing, jewellery or accessories. Keep the whole body in frame. Return only the image."
  );
}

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

export function renderRequestBody(req: RenderRequest, prompt: string, model: string): Record<string, unknown> {
  const parts: Array<Record<string, unknown>> = [
    { text: prompt },
    { text: "Person:" },
    { inline_data: { mime_type: req.person.mimeType, data: req.person.data } },
  ];
  req.pieces.forEach((piece, i) => {
    parts.push({ text: `Piece ${i + 1}: ${piece.label}` });
    parts.push({ inline_data: { mime_type: piece.mimeType, data: piece.data } });
  });
  const generationConfig: Record<string, unknown> = { responseModalities: ["IMAGE", "TEXT"] };
  // 1K output keeps the base64 response under Vercel's 4.5MB cap; only Gemini 3 image models accept imageSize.
  if (/^gemini-3/.test(model)) generationConfig.imageConfig = { imageSize: "1K" };
  return { contents: [{ role: "user", parts }], generationConfig };
}

export async function callGeminiRender(
  fetchFn: Fetch,
  key: string,
  model: string,
  req: RenderRequest,
  prompt: string,
): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), GEMINI_TIMEOUT_MS);
  let upstream: Response;
  try {
    upstream = await fetchFn(`${GEMINI_BASE}/${encodeURIComponent(model)}:generateContent`, {
      method: "POST",
      headers: { "x-goog-api-key": key, "Content-Type": "application/json" },
      body: JSON.stringify(renderRequestBody(req, prompt, model)),
      signal: controller.signal,
    });
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError")
      throw new RenderError(504, "The try-on took too long. Please try again.");
    console.error("look-render: Gemini request failed", err instanceof Error ? err.name : "unknown");
    throw new RenderError(502, "AI image service error");
  } finally {
    clearTimeout(timer);
  }

  if (!upstream.ok) {
    const text = (await upstream.text().catch(() => "")).split(key).join("[redacted]");
    console.error("look-render: Gemini API error", upstream.status, text.slice(0, 400));
    if (upstream.status === 429) throw new RenderError(429, "The try-on is busy right now. Try again in a minute.");
    throw new RenderError(502, "AI image service error");
  }

  const data = (await upstream.json().catch(() => null)) as GeminiResponse | null;
  const candidate = data?.candidates?.[0];
  const image = (candidate?.content?.parts ?? [])
    .filter((p) => !p.thought)
    .map((p) => p.inlineData ?? p.inline_data)
    .filter((d): d is InlineData => !!d?.data && /^image\//.test(d.mimeType ?? d.mime_type ?? ""))
    .pop();

  if (!image?.data) {
    const reason = data?.promptFeedback?.blockReason || candidate?.finishReason || "no candidates";
    console.error("look-render: Gemini returned no image", reason);
    if (!data) throw new RenderError(502, "AI image service error");
    if (!candidate || data.promptFeedback?.blockReason || BLOCK_FINISH_REASONS.has(reason) || reason === "STOP")
      throw new RenderError(422, "Couldn't draw this look on you. Try a clear, full-length photo in good light.");
    throw new RenderError(502, "AI image service error");
  }
  if (image.data.length > MAX_OUTPUT_BASE64_CHARS) throw new RenderError(502, "The try-on image was too large. Try again.");
  return `data:${(image.mimeType ?? image.mime_type)!.toLowerCase()};base64,${image.data}`;
}

// ── Auth and rate limit ──────────────────────────────────────────────────────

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
    throw new RenderError(502, "Could not verify subscription status");
  }
  if (!res.ok) throw new RenderError(502, "Could not verify subscription status");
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
  if (accessToken === cfg.anonKey) throw new RenderError(401, "Sign in to use the try-on.");
  let res: Response;
  try {
    res = await fetchFn(`${cfg.supabaseUrl}/auth/v1/user`, {
      headers: { apikey: cfg.anonKey, Authorization: `Bearer ${accessToken}` },
    });
  } catch {
    throw new RenderError(502, "Could not reach the authentication service");
  }
  if (res.status === 401 || res.status === 403 || res.status === 404)
    throw new RenderError(401, "Your session has expired. Sign in again, then retry.");
  if (!res.ok) throw new RenderError(502, "Session check failed");
  const user = (await res.json().catch(() => null)) as { id?: unknown; created_at?: unknown } | null;
  if (!user || typeof user.id !== "string" || !UUID.test(user.id))
    throw new RenderError(401, "Your session has expired. Sign in again, then retry.");
  const allowed = await checkSubscriptionAccess(fetchFn, cfg.supabaseUrl, cfg.anonKey, accessToken, {
    id: user.id,
    created_at: user.created_at,
  });
  if (!allowed) throw new RenderError(402, "Your 7-day free trial has ended. Subscribe to continue using Clem.");
  return user.id;
}

const hits = new Map<string, number[]>();

/** Returns false once `id` has used RATE_LIMIT renders in the last RATE_WINDOW_MS. */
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
    console.error("look-render: GEMINI_API_KEY or Supabase URL / anon key not configured");
    return res.status(500).json({ error: "The try-on is not configured on the server." });
  }
  const model = (process.env.GEMINI_RENDER_MODEL || DEFAULT_MODEL).trim();

  try {
    const token = bearerToken(req.headers?.authorization);
    if (!token) throw new RenderError(401, "Sign in to use the try-on.");
    const userId = await verifyUser(fetch, auth, token);
    if (!allowRequest(userId)) throw new RenderError(429, "Too many try-ons. Try again in a minute.");

    const renderReq = parseRenderRequest(readJsonBody(req));
    const prompt = buildRenderPrompt(renderReq.pieces.map((p) => p.label));
    const imageData = await callGeminiRender(fetch, key, model, renderReq, prompt);
    return res.status(200).json({ imageData });
  } catch (err) {
    if (err instanceof RenderError) return res.status(err.status).json({ error: err.message });
    console.error("look-render failed", err instanceof Error ? err.name : "unknown");
    return res.status(500).json({ error: "The try-on failed." });
  }
}

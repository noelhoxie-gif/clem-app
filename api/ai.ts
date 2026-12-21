// Signed-in AI proxy for Gemini (text + vision) and Groq (JSON text). Replaces the
// old client-side calls so no AI API key ships in the web or iOS bundle.
//
// The caller must be signed in: their Supabase access token is verified with
// Supabase itself before any (billed) upstream call. Requests are validated
// against allowlists (provider, model, shape, size) and rate limited per user.
// Never log keys, prompts or image data.
//
// Env (Vercel project settings, never VITE_-prefixed):
//   GEMINI_API_KEY      — falls back to VITE_GEMINI_API_KEY (legacy).
//   GROQ_API_KEY        — falls back to VITE_GROQ_API_KEY (legacy).
//   SUPABASE_URL / SUPABASE_ANON_KEY — fall back to the VITE_ names.
//
// POST { provider: "gemini", model, contents, generationConfig? } -> Gemini JSON
// POST { provider: "groq", messages, response_format?, max_tokens? } -> Groq JSON
// GET  -> { gemini: boolean, groq: boolean } (which providers are configured)

const GEMINI_BASE = "https://generativelanguage.googleapis.com/v1beta/models";
const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
const GEMINI_MODELS = ["gemini-3.1-flash-lite", "gemini-2.5-flash"] as const;
const GROQ_MODEL = "llama-3.1-8b-instant";
const UPSTREAM_TIMEOUT_MS = 55_000;

const MAX_TEXT_CHARS = 30_000;
const MAX_IMAGE_BASE64_CHARS = 4_000_000; // Vercel caps request bodies at 4.5MB
const MAX_OUTPUT_TOKENS = 4096;

// Per signed-in user and provider. Best effort only: serverless instances are short-lived and not shared.
// Sized for the Gmail receipt scan, which paces itself at 30 Groq + 15 Gemini calls a minute.
const RATE_LIMIT = 60;
const RATE_WINDOW_MS = 60_000;

type Fetch = typeof fetch;

export class AiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

// ── Validation ───────────────────────────────────────────────────────────────

const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;
// PDFs are allowed so a travel itinerary can be read. Same size cap as images.
const IMAGE_MIMES = new Set(["image/jpeg", "image/png", "image/webp", "application/pdf"]);

function isRecord(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === "object" && !Array.isArray(v);
}

export interface GeminiRequest {
  provider: "gemini";
  model: string;
  payload: Record<string, unknown>;
}
export interface GroqRequest {
  provider: "groq";
  payload: Record<string, unknown>;
}

function clampNumber(v: unknown, min: number, max: number): number | undefined {
  return typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : undefined;
}

function parseGemini(b: Record<string, unknown>): GeminiRequest {
  const model = b.model;
  if (typeof model !== "string" || !(GEMINI_MODELS as readonly string[]).includes(model))
    throw new AiError(400, "Invalid model");

  if (!Array.isArray(b.contents) || b.contents.length === 0 || b.contents.length > 4)
    throw new AiError(400, "Invalid contents");
  let imageChars = 0;
  const contents = b.contents.map((c) => {
    if (!isRecord(c) || !Array.isArray(c.parts) || c.parts.length === 0 || c.parts.length > 4)
      throw new AiError(400, "Invalid contents");
    const role = c.role === "model" ? "model" : "user";
    const parts = c.parts.map((p) => {
      if (!isRecord(p)) throw new AiError(400, "Invalid contents");
      if (typeof p.text === "string") {
        if (p.text.length > MAX_TEXT_CHARS) throw new AiError(413, "Prompt too large");
        return { text: p.text };
      }
      const inline = p.inline_data ?? p.inlineData;
      if (isRecord(inline)) {
        const mime = inline.mime_type ?? inline.mimeType;
        const data = inline.data;
        if (typeof mime !== "string" || !IMAGE_MIMES.has(mime)) throw new AiError(400, "Unsupported file type");
        if (typeof data !== "string" || !data) throw new AiError(400, "Invalid file data");
        imageChars += data.length;
        if (imageChars > MAX_IMAGE_BASE64_CHARS) throw new AiError(413, "File too large");
        if (data.length % 4 === 1 || !BASE64.test(data)) throw new AiError(400, "Invalid file data");
        return { inline_data: { mime_type: mime, data } };
      }
      throw new AiError(400, "Invalid contents");
    });
    return { role, parts };
  });

  const generationConfig: Record<string, unknown> = {};
  if (b.generationConfig !== undefined && b.generationConfig !== null) {
    if (!isRecord(b.generationConfig)) throw new AiError(400, "Invalid generationConfig");
    const g = b.generationConfig;
    const temperature = clampNumber(g.temperature, 0, 1);
    if (temperature !== undefined) generationConfig.temperature = temperature;
    const maxTokens = clampNumber(g.maxOutputTokens, 1, MAX_OUTPUT_TOKENS);
    if (maxTokens !== undefined) generationConfig.maxOutputTokens = Math.floor(maxTokens);
    if (g.responseMimeType === "application/json" || g.responseMimeType === "text/plain")
      generationConfig.responseMimeType = g.responseMimeType;
  }
  if (generationConfig.maxOutputTokens === undefined) generationConfig.maxOutputTokens = 1024;

  return { provider: "gemini", model, payload: { contents, generationConfig } };
}

function parseGroq(b: Record<string, unknown>): GroqRequest {
  if (b.model !== undefined && b.model !== GROQ_MODEL) throw new AiError(400, "Invalid model");
  if (!Array.isArray(b.messages) || b.messages.length === 0 || b.messages.length > 4)
    throw new AiError(400, "Invalid messages");
  const messages = b.messages.map((m) => {
    if (!isRecord(m) || typeof m.content !== "string" || !m.content) throw new AiError(400, "Invalid messages");
    if (m.content.length > MAX_TEXT_CHARS) throw new AiError(413, "Prompt too large");
    return { role: m.role === "assistant" ? "assistant" : "user", content: m.content };
  });
  const payload: Record<string, unknown> = { model: GROQ_MODEL, messages };
  if (isRecord(b.response_format) && b.response_format.type === "json_object")
    payload.response_format = { type: "json_object" };
  const maxTokens = clampNumber(b.max_tokens, 1, 1024);
  payload.max_tokens = maxTokens !== undefined ? Math.floor(maxTokens) : 512;
  const temperature = clampNumber(b.temperature, 0, 1);
  if (temperature !== undefined) payload.temperature = temperature;
  return { provider: "groq", payload };
}

export function parseAiRequest(body: unknown): GeminiRequest | GroqRequest {
  if (!isRecord(body)) throw new AiError(400, "Invalid JSON");
  if (body.provider === "gemini") return parseGemini(body);
  if (body.provider === "groq") return parseGroq(body);
  throw new AiError(400, "Invalid provider");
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

/** Ensures the user is within their 7-day trial, subscribed, or grandfathered. */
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
    throw new AiError(502, "Could not verify subscription status");
  }
  if (!res.ok) throw new AiError(502, "Could not verify subscription status");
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
  if (accessToken === cfg.anonKey) throw new AiError(401, "Sign in to use this feature.");
  let res: Response;
  try {
    res = await fetchFn(`${cfg.supabaseUrl}/auth/v1/user`, {
      headers: { apikey: cfg.anonKey, Authorization: `Bearer ${accessToken}` },
    });
  } catch {
    throw new AiError(502, "Could not reach the authentication service");
  }
  if (res.status === 401 || res.status === 403 || res.status === 404)
    throw new AiError(401, "Your session has expired. Sign in again, then retry.");
  if (!res.ok) throw new AiError(502, "Session check failed");
  const user = (await res.json().catch(() => null)) as { id?: unknown; created_at?: unknown } | null;
  if (!user || typeof user.id !== "string" || !UUID.test(user.id))
    throw new AiError(401, "Your session has expired. Sign in again, then retry.");
  const allowed = await checkSubscriptionAccess(fetchFn, cfg.supabaseUrl, cfg.anonKey, accessToken, {
    id: user.id,
    created_at: user.created_at,
  });
  if (!allowed) throw new AiError(402, "Your 7-day free trial has ended. Subscribe to continue using Clem.");
  return user.id;
}

const hits = new Map<string, number[]>();

/** Returns false once `id` has used RATE_LIMIT calls in the last RATE_WINDOW_MS. */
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

// ── Upstream ─────────────────────────────────────────────────────────────────

async function callUpstream(
  fetchFn: Fetch,
  url: string,
  headers: Record<string, string>,
  payload: Record<string, unknown>,
  secret: string,
  label: string,
): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);
  let upstream: Response;
  try {
    upstream = await fetchFn(url, {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") throw new AiError(504, "The AI request took too long.");
    console.error(`ai: ${label} request failed`, err instanceof Error ? err.name : "unknown");
    throw new AiError(502, "AI service error");
  } finally {
    clearTimeout(timer);
  }

  if (!upstream.ok) {
    const text = (await upstream.text().catch(() => "")).split(secret).join("[redacted]");
    console.error(`ai: ${label} API error`, upstream.status, text.slice(0, 300));
    if (upstream.status === 429) throw new AiError(429, "The AI service is busy right now. Try again in a minute.");
    throw new AiError(502, "AI service error");
  }
  const data = await upstream.json().catch(() => null);
  if (!data) throw new AiError(502, "AI service error");
  return data;
}

export function callGemini(fetchFn: Fetch, key: string, req: GeminiRequest): Promise<unknown> {
  return callUpstream(
    fetchFn,
    `${GEMINI_BASE}/${encodeURIComponent(req.model)}:generateContent`,
    { "x-goog-api-key": key },
    req.payload,
    key,
    "Gemini",
  );
}

export function callGroq(fetchFn: Fetch, key: string, req: GroqRequest): Promise<unknown> {
  return callUpstream(fetchFn, GROQ_URL, { Authorization: `Bearer ${key}` }, req.payload, key, "Groq");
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
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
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

// Errors are shaped { error: { message } } so callers can read them like Gemini's own errors.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function fail(res: any, status: number, message: string) {
  return res.status(status).json({ error: { message } });
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export default async function handler(req: any, res: any) {
  if (handleCors(req, res)) return;
  if (req.method !== "POST" && req.method !== "GET") return fail(res, 405, "Method not allowed");

  const geminiKey = process.env.GEMINI_API_KEY || process.env.VITE_GEMINI_API_KEY;
  const groqKey = process.env.GROQ_API_KEY || process.env.VITE_GROQ_API_KEY;
  const auth = authConfigFromEnv(process.env);
  if (!auth) {
    console.error("ai: Supabase URL / anon key not configured");
    return fail(res, 500, "AI features are not configured on the server.");
  }

  try {
    const token = bearerToken(req.headers?.authorization);
    if (!token) throw new AiError(401, "Sign in to use this feature.");
    const userId = await verifyUser(fetch, auth, token);

    if (req.method === "GET") return res.status(200).json({ gemini: !!geminiKey, groq: !!groqKey });

    const request = parseAiRequest(readJsonBody(req));
    const key = request.provider === "gemini" ? geminiKey : groqKey;
    if (!key) throw new AiError(503, `${request.provider} is not configured on the server.`);
    if (!allowRequest(`${request.provider}:${userId}`)) throw new AiError(429, "Too many AI requests. Try again in a minute.");

    const data =
      request.provider === "gemini" ? await callGemini(fetch, key, request) : await callGroq(fetch, key, request);
    return res.status(200).json(data);
  } catch (err) {
    if (err instanceof AiError) return fail(res, err.status, err.message);
    console.error("ai failed", err instanceof Error ? err.name : "unknown");
    return fail(res, 500, "AI request failed.");
  }
}

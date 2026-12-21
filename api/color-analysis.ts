// Vercel serverless port of src/routes/api/color-analysis.ts. Production is a
// static SPA, so the TanStack Start server route only runs under `vite dev`;
// keep the two in sync. Calls the Google Gemini API directly; never log the
// key or the image data.

const PALETTES = [
  "Neutrals",
  "Earth tones",
  "Black & white",
  "Blush & rose",
  "Deep jewel tones",
  "Navy & cobalt",
  "Warm reds",
  "Olive & sage",
];

const GEMINI_URL =
  "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent";

// Structured output mirroring the JSON shape the system prompt asks for.
const RESPONSE_SCHEMA = {
  type: "OBJECT",
  properties: {
    season: { type: "STRING", enum: ["Spring", "Summer", "Autumn", "Winter"] },
    undertone: { type: "STRING", enum: ["warm", "cool", "neutral"] },
    palettes: { type: "ARRAY", items: { type: "STRING", enum: PALETTES } },
    rationale: { type: "STRING" },
  },
  required: ["season", "undertone", "palettes", "rationale"],
  propertyOrdering: ["season", "undertone", "palettes", "rationale"],
};

const SAFETY_FINISH_REASONS = new Set([
  "SAFETY",
  "PROHIBITED_CONTENT",
  "BLOCKLIST",
  "SPII",
  "IMAGE_SAFETY",
  "RECITATION",
]);

interface GeminiResponse {
  promptFeedback?: { blockReason?: string };
  candidates?: Array<{
    finishReason?: string;
    content?: { parts?: Array<{ text?: string; thought?: boolean }> };
  }>;
}

/** Splits `data:image/<type>;base64,<data>` into Gemini's inline_data fields. */
function parseImageDataUrl(
  image: string,
): { mimeType: string; data: string } | null {
  const comma = image.indexOf(",");
  if (comma < 0) return null;
  const header = /^data:(image\/[a-z0-9.+-]+);base64$/i.exec(
    image.slice(0, comma),
  );
  const data = image.slice(comma + 1);
  if (!header || !data) return null;
  return { mimeType: header[1].toLowerCase(), data };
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
  if (
    typeof origin === "string" &&
    (CORS_ORIGINS.has(origin) || DEV_ORIGIN.test(origin))
  ) {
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

/** Vercel parses JSON bodies lazily and throws on malformed JSON. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function readJsonBody(req: any): { image?: string } | null {
  try {
    const body = req.body;
    if (typeof body === "string") return JSON.parse(body) as { image?: string };
    if (body && typeof body === "object") return body as { image?: string };
    return null;
  } catch {
    return null;
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export default async function handler(req: any, res: any) {
  if (handleCors(req, res)) return;
  if (req.method !== "POST")
    return res.status(405).json({ error: "Method not allowed" });

  try {
    const { userId } = await verifyUser(bearerToken(req.headers?.authorization));
    // Face photos go to a paid model: keep each user to a handful of tries a minute.
    if (!allowRequest(`color:${userId}`, 5))
      throw new HttpError(429, "Too many analyses. Try again in a minute.");
  } catch (err) {
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
    return res.status(500).json({ error: "Color analysis failed" });
  }

  const key = process.env.GEMINI_API_KEY || process.env.VITE_GEMINI_API_KEY;
  if (!key) {
    return res.status(500).json({
      error: "GEMINI_API_KEY (or VITE_GEMINI_API_KEY) not configured",
    });
  }

  const body = readJsonBody(req);
  if (!body) {
    return res.status(400).json({ error: "Invalid JSON" });
  }

  const image = body.image?.trim();
  if (!image || !image.startsWith("data:image/")) {
    return res.status(400).json({ error: "Missing or invalid image data URL" });
  }
  if (image.length > 8_000_000) {
    return res.status(413).json({ error: "Image too large (max ~6MB)" });
  }
  const inline = parseImageDataUrl(image);
  if (!inline) {
    return res.status(400).json({ error: "Missing or invalid image data URL" });
  }

  const systemPrompt = `You are a professional seasonal color analyst. Analyze the person's skin undertone, hair, and eye color from the photo to determine which color palettes flatter them most.

Return ONLY a JSON object with this exact shape:
{
  "season": "Spring" | "Summer" | "Autumn" | "Winter",
  "undertone": "warm" | "cool" | "neutral",
  "palettes": string[],
  "rationale": string
}

"palettes" must be a subset of: ${PALETTES.map((p) => `"${p}"`).join(", ")}.
Pick 2-4 palettes that would flatter them. "rationale" is one short sentence (max 25 words).`;

  try {
    const upstream = await fetch(GEMINI_URL, {
      method: "POST",
      headers: {
        "x-goog-api-key": key,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: [
          {
            role: "user",
            parts: [
              {
                text: "Analyze this photo and recommend flattering color palettes.",
              },
              {
                inline_data: {
                  mime_type: inline.mimeType,
                  data: inline.data,
                },
              },
            ],
          },
        ],
        generationConfig: {
          responseMimeType: "application/json",
          responseSchema: RESPONSE_SCHEMA,
        },
      }),
    });

    if (!upstream.ok) {
      const text = await upstream.text();
      if (upstream.status === 429) {
        return res
          .status(429)
          .json({ error: "Rate limit hit. Try again in a minute." });
      }
      console.error("Gemini API error", upstream.status, text.slice(0, 500));
      return res.status(502).json({ error: "AI service error" });
    }

    const data = (await upstream.json()) as GeminiResponse;
    const candidate = data.candidates?.[0];
    const raw = (candidate?.content?.parts ?? [])
      .filter((p) => !p.thought && typeof p.text === "string")
      .map((p) => p.text)
      .join("")
      .replace(/^\s*```(?:json)?\s*/i, "")
      .replace(/\s*```\s*$/, "")
      .trim();

    if (!raw) {
      const blockReason = data.promptFeedback?.blockReason;
      const finishReason = candidate?.finishReason ?? "";
      if (
        !candidate ||
        blockReason ||
        SAFETY_FINISH_REASONS.has(finishReason)
      ) {
        console.error(
          "Gemini returned no analysis",
          blockReason || finishReason || "no candidates",
        );
        return res.status(422).json({
          error:
            "Couldn't analyze this photo. Try a clear, well-lit photo of your face.",
        });
      }
      return res.status(502).json({ error: "AI returned invalid response" });
    }

    let parsed: {
      season?: string;
      undertone?: string;
      palettes?: unknown;
      rationale?: string;
    };
    try {
      parsed = JSON.parse(raw);
    } catch {
      return res.status(502).json({ error: "AI returned invalid response" });
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return res.status(502).json({ error: "AI returned invalid response" });
    }

    const palettes = Array.isArray(parsed.palettes)
      ? (parsed.palettes as unknown[]).filter(
          (p): p is string => typeof p === "string" && PALETTES.includes(p),
        )
      : [];

    return res.json({
      season: parsed.season ?? null,
      undertone: parsed.undertone ?? null,
      palettes,
      rationale: parsed.rationale ?? "",
    });
  } catch (err) {
    console.error("Color analysis failed", err);
    return res.status(502).json({ error: "AI service error" });
  }
}

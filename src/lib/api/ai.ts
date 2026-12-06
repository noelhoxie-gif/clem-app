// Client for our own /api/ai proxy (Gemini + Groq). No AI API key lives in the app:
// the server holds the keys and checks the signed-in user's Supabase session.
import { getApiUrl } from "@/lib/api-base";
import { supabase } from "@/lib/supabase";
import { AI_DECLINED_MESSAGE, ensureAiConsent } from "@/lib/vesti/ai-consent";

export interface GeminiBody {
  contents: unknown[];
  generationConfig?: Record<string, unknown>;
}

export interface GroqBody {
  messages: Array<{ role: "user" | "assistant"; content: string }>;
  response_format?: { type: "json_object" };
  max_tokens?: number;
  temperature?: number;
}

function errorResponse(status: number, message: string): Response {
  return new Response(JSON.stringify({ error: { message } }), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

async function accessToken(): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
}

/**
 * fetch() to one of our /api functions with the signed-in user's Supabase token.
 * Resolves to a synthetic 401 Response (never throws) when nobody is signed in,
 * and a synthetic 503 when the server can't be reached.
 */
export async function authedFetch(
  path: string,
  init: RequestInit = {},
  opts: { aiConsent?: boolean } = {},
): Promise<Response> {
  // Anything that sends the user's content to an AI provider needs their permission first.
  if (opts.aiConsent && !(await ensureAiConsent())) return errorResponse(403, AI_DECLINED_MESSAGE);
  const token = await accessToken();
  if (!token) return errorResponse(401, "Sign in to use this feature.");
  try {
    return await fetch(getApiUrl(path), {
      ...init,
      headers: { ...(init.headers as Record<string, string> | undefined), Authorization: `Bearer ${token}` },
    });
  } catch {
    return errorResponse(503, "Couldn't reach the server. Check your connection and try again.");
  }
}

/** Pulls a readable message out of either error shape ({ error: "..." } or { error: { message } }). */
export function apiErrorMessage(json: unknown, fallback: string): string {
  const e = (json as { error?: unknown } | null)?.error;
  if (typeof e === "string" && e) return e;
  const m = (e as { message?: unknown } | undefined)?.message;
  return typeof m === "string" && m ? m : fallback;
}

function callAi(method: "GET" | "POST", payload?: Record<string, unknown>): Promise<Response> {
  return authedFetch(
    "/api/ai",
    {
      method,
      ...(payload ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) } : {}),
    },
    // Only POST sends content; the availability check (GET) sends nothing.
    { aiConsent: method === "POST" },
  );
}

/** Drop-in for a direct generateContent call: resolves to the raw Gemini JSON response. */
export function geminiFetch(model: string, body: GeminiBody): Promise<Response> {
  return callAi("POST", { provider: "gemini", model, ...body });
}

/** Drop-in for a direct chat-completions call: resolves to the raw Groq JSON response. */
export function groqFetch(body: GroqBody): Promise<Response> {
  return callAi("POST", { provider: "groq", ...body });
}

/** Which providers the server has keys for. Both false if the user isn't signed in or the check fails. */
export async function getAiAvailability(): Promise<{ gemini: boolean; groq: boolean }> {
  try {
    const res = await callAi("GET");
    if (!res.ok) return { gemini: false, groq: false };
    const json = (await res.json()) as { gemini?: boolean; groq?: boolean };
    return { gemini: !!json.gemini, groq: !!json.groq };
  } catch {
    return { gemini: false, groq: false };
  }
}

import { createFileRoute } from "@tanstack/react-router";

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

// Dev-only mirror of api/color-analysis.ts (production runs the Vercel function);
// keep the two in sync. Never log the key or the image data.
export const Route = createFileRoute("/api/color-analysis")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        // Same sign-in requirement as the Vercel function: verify the Supabase token.
        const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.replace(/\/$/, "");
        const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
        const token = request.headers.get("authorization")?.match(/^Bearer\s+(\S+)\s*$/i)?.[1];
        if (!supabaseUrl || !anonKey) {
          return Response.json({ error: "Not configured on the server." }, { status: 500 });
        }
        if (!token || token === anonKey) {
          return Response.json({ error: "Sign in to use this feature." }, { status: 401 });
        }
        const who = await fetch(`${supabaseUrl}/auth/v1/user`, {
          headers: { apikey: anonKey, Authorization: `Bearer ${token}` },
        }).catch(() => null);
        if (!who?.ok) {
          return Response.json(
            { error: "Your session has expired. Sign in again, then retry." },
            { status: 401 },
          );
        }

        // Vite exposes .env values to import.meta.env, not process.env, under `vite dev`.
        const key =
          process.env.GEMINI_API_KEY ||
          process.env.VITE_GEMINI_API_KEY ||
          (import.meta.env.VITE_GEMINI_API_KEY as string | undefined);
        if (!key) {
          return Response.json(
            { error: "GEMINI_API_KEY (or VITE_GEMINI_API_KEY) not configured" },
            { status: 500 },
          );
        }

        let body: { image?: string };
        try {
          body = (await request.json()) as { image?: string };
        } catch {
          return Response.json({ error: "Invalid JSON" }, { status: 400 });
        }

        const image = body.image?.trim();
        if (!image || !image.startsWith("data:image/")) {
          return Response.json(
            { error: "Missing or invalid image data URL" },
            { status: 400 },
          );
        }
        if (image.length > 8_000_000) {
          return Response.json(
            { error: "Image too large (max ~6MB)" },
            { status: 413 },
          );
        }
        const inline = parseImageDataUrl(image);
        if (!inline) {
          return Response.json(
            { error: "Missing or invalid image data URL" },
            { status: 400 },
          );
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
              return Response.json(
                { error: "Rate limit hit. Try again in a minute." },
                { status: 429 },
              );
            }
            console.error(
              "Gemini API error",
              upstream.status,
              text.slice(0, 500),
            );
            return Response.json(
              { error: "AI service error" },
              { status: 502 },
            );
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
              return Response.json(
                {
                  error:
                    "Couldn't analyze this photo. Try a clear, well-lit photo of your face.",
                },
                { status: 422 },
              );
            }
            return Response.json(
              { error: "AI returned invalid response" },
              { status: 502 },
            );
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
            return Response.json(
              { error: "AI returned invalid response" },
              { status: 502 },
            );
          }
          if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
            return Response.json(
              { error: "AI returned invalid response" },
              { status: 502 },
            );
          }

          const palettes = Array.isArray(parsed.palettes)
            ? (parsed.palettes as unknown[]).filter(
                (p): p is string =>
                  typeof p === "string" && PALETTES.includes(p),
              )
            : [];

          return Response.json({
            season: parsed.season ?? null,
            undertone: parsed.undertone ?? null,
            palettes,
            rationale: parsed.rationale ?? "",
          });
        } catch (err) {
          console.error("Color analysis failed", err);
          return Response.json({ error: "AI service error" }, { status: 502 });
        }
      },
    },
  },
});

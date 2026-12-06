import { geminiFetch } from "@/lib/api/ai";
import { hasAiConsent } from "@/lib/vesti/ai-consent";
import { ATTRIBUTE_PROMPT, parseAttributes } from "@/lib/vesti/attributes";
import { closet, type Item } from "@/lib/vesti/store";

const BATCH = 20;
const MAX_PER_RUN = 60;
const attempted = new Set<string>();
let running = false;

type Reply = { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> };

/**
 * Asks the AI to describe items that only have word-rule attributes. It reads names, not photos,
 * so it is quick and cheap, and costs no credits. It never opens the permission dialog: it only
 * runs once the user has already agreed to AI features.
 */
export async function backfillAttributes(items: Item[]): Promise<number> {
  if (running || !hasAiConsent()) return 0;
  const todo = items
    .filter((i) => (i.status ?? "active") === "active" && i.attributes?.source !== "ai" && !attempted.has(i.id))
    .slice(0, MAX_PER_RUN);
  if (todo.length === 0) return 0;

  running = true;
  let updated = 0;
  try {
    for (let start = 0; start < todo.length; start += BATCH) {
      const batch = todo.slice(start, start + BATCH);
      batch.forEach((i) => attempted.add(i.id));
      const list = batch.map((i) => ({
        id: i.id,
        name: i.name,
        brand: i.brand ?? null,
        color: i.color ?? null,
        category: i.category,
        season: i.season,
      }));
      const prompt = `You are a fashion expert. For each clothing item below, describe it using these fields:
${ATTRIBUTE_PROMPT}

Return ONLY a JSON array with one object per item, each with "id" (copied exactly) plus the fields above.

Items:
${JSON.stringify(list)}`;
      const res = await geminiFetch("gemini-3.1-flash-lite", {
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.1, maxOutputTokens: 2048, responseMimeType: "application/json" },
      });
      if (!res.ok) break;
      const json = (await res.json()) as Reply;
      const text = json.candidates?.[0]?.content?.parts?.[0]?.text ?? "[]";
      let rows: unknown;
      try {
        rows = JSON.parse(text.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim());
      } catch {
        continue;
      }
      if (!Array.isArray(rows)) continue;
      const ids = new Set(batch.map((i) => i.id));
      for (const row of rows) {
        const id = (row as { id?: unknown })?.id;
        if (typeof id !== "string" || !ids.has(id)) continue;
        const attributes = parseAttributes(row);
        if (!attributes) continue;
        closet.setAttributes(id, attributes);
        updated += 1;
      }
    }
  } catch {
    /* offline or declined: the word-rule attributes keep working */
  } finally {
    running = false;
  }
  return updated;
}

import { timingSafeEqual } from "node:crypto";

// Vercel serverless webhook for RevenueCat subscription events.
// Configure in RevenueCat Dashboard -> Project -> Integrations -> Webhooks:
//   URL: https://clemcloset.online/api/revenuecat-webhook
//   Authorization header: Bearer <REVENUECAT_WEBHOOK_SECRET>

interface Req {
  method?: string;
  headers?: Record<string, string | string[] | undefined>;
  body?: unknown;
}

interface Res {
  status(code: number): Res;
  json(body: unknown): void;
}

interface RevenueCatEvent {
  type?: string;
  app_user_id?: string;
  product_id?: string;
  entitlement_ids?: string[] | null;
  store?: string;
  expiration_at_ms?: number | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const ACTIVE_EVENTS = new Set([
  "INITIAL_PURCHASE",
  "RENEWAL",
  "PRODUCT_CHANGE",
  "UNCANCELLATION",
  "NON_RENEWING_PURCHASE",
  "SUBSCRIPTION_EXTENDED",
]);

function mapStatus(eventType: string): string | null {
  if (ACTIVE_EVENTS.has(eventType)) return "active";
  if (eventType === "CANCELLATION") return "canceled";
  if (eventType === "BILLING_ISSUE") return "grace_period";
  if (eventType === "EXPIRATION") return "expired";
  return null;
}

function bearer(header: string | string[] | undefined): string | null {
  const raw = Array.isArray(header) ? header[0] : header;
  if (!raw) return null;
  const m = raw.match(/^Bearer\s+(\S+)\s*$/i);
  return m ? m[1] : raw.trim();
}

function secretsMatch(provided: string, expected: string): boolean {
  const a = Buffer.from(provided, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export default async function handler(req: Req, res: Res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const secret = process.env.REVENUECAT_WEBHOOK_SECRET;
  const supabaseUrl = (process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL ?? "").replace(/\/$/, "");
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!secret || !supabaseUrl || !serviceKey) {
    return res.status(500).json({ error: "Webhook environment not configured" });
  }

  const provided = bearer(req.headers?.authorization);
  if (!provided || !secretsMatch(provided, secret)) {
    return res.status(401).json({ error: "Unauthorized" });
  }

  let parsed: { event?: RevenueCatEvent } | null = null;
  try {
    parsed = (typeof req.body === "string" ? JSON.parse(req.body) : req.body) as {
      event?: RevenueCatEvent;
    } | null;
  } catch {
    return res.status(400).json({ error: "Invalid JSON body" });
  }

  const event = parsed?.event;
  if (!event?.type || typeof event.app_user_id !== "string") {
    return res.status(400).json({ error: "Missing event payload" });
  }

  const status = mapStatus(event.type);
  if (!status) {
    // Non-lifecycle event (e.g. TEST, SUBSCRIBER_ALIAS) — acknowledge cleanly.
    return res.status(200).json({ ok: true, ignored: event.type });
  }

  if (!UUID.test(event.app_user_id)) {
    return res.status(400).json({ error: "Invalid app_user_id" });
  }

  const expiresAt =
    typeof event.expiration_at_ms === "number" ? new Date(event.expiration_at_ms).toISOString() : null;

  const row = {
    user_id: event.app_user_id,
    status,
    entitlement_id: event.entitlement_ids?.[0] ?? "pro",
    product_id: event.product_id ?? null,
    store: event.store?.toLowerCase() ?? null,
    expires_at: expiresAt,
    updated_at: new Date().toISOString(),
  };

  const upsertRes = await fetch(`${supabaseUrl}/rest/v1/subscriptions?on_conflict=user_id`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
      Prefer: "resolution=merge-duplicates,return=minimal",
    },
    body: JSON.stringify(row),
  });

  if (!upsertRes.ok) {
    const detail = await upsertRes.text().catch(() => "");
    console.error("revenuecat-webhook: upsert failed", upsertRes.status, detail.slice(0, 200));
    return res.status(502).json({ error: "Failed to persist subscription" });
  }

  return res.status(200).json({ ok: true, status });
}

// Permanently deletes the signed-in user's Clem account (App Store Guideline 5.1.1(v)).
//
// The caller is identified only by verifying their Supabase access token with
// Supabase itself; any user id in the request body is ignored. Data goes first
// (storage objects, then table rows), the auth user last, so a failure part-way
// leaves the account able to sign in and retry.
//
// Env (Vercel project settings, never VITE_-prefixed):
//   SUPABASE_SERVICE_ROLE_KEY — server only; bypasses RLS.
//   SUPABASE_URL / SUPABASE_ANON_KEY — falls back to the VITE_ names the other functions use.

const BUCKET = "closet-images";
const USER_TABLES = ["items", "folders", "wishlist", "profiles"] as const;
const LIST_PAGE_SIZE = 1000;
const DELETE_BATCH_SIZE = 100;

type Fetch = typeof fetch;

export interface DeletionConfig {
  supabaseUrl: string;
  anonKey: string;
  serviceRoleKey: string;
}

export class DeletionError extends Error {
  step: string;
  status: number;
  constructor(step: string, message: string, status = 502) {
    super(message);
    this.step = step;
    this.status = status;
  }
}

export interface DeletionResult {
  userId: string;
  storageObjectsDeleted: number;
  tables: Record<string, "deleted" | "absent">;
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

// ── Pure helpers ─────────────────────────────────────────────────────────────

export function bearerToken(
  header: string | string[] | undefined,
): string | null {
  const value = Array.isArray(header) ? header[0] : header;
  const match = value?.match(/^Bearer\s+(\S+)\s*$/i);
  return match ? match[1] : null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Storage prefix holding a user's uploads (see uploadClosetImage: `${userId}/${file}`). */
export function userStoragePrefix(userId: string): string {
  if (!UUID.test(userId))
    throw new DeletionError("auth", "Unexpected user id format", 401);
  return userId;
}

function chunk<T>(list: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

function serviceHeaders(
  cfg: DeletionConfig,
  extra?: Record<string, string>,
): Record<string, string> {
  return {
    apikey: cfg.serviceRoleKey,
    Authorization: `Bearer ${cfg.serviceRoleKey}`,
    ...extra,
  };
}

async function errorText(res: Response): Promise<string> {
  const text = await res.text().catch(() => "");
  return `${res.status}${text ? `: ${text.slice(0, 200)}` : ""}`;
}

// ── Steps ────────────────────────────────────────────────────────────────────

/** Resolves the user id from Supabase's own view of the access token. */
export async function verifyUser(
  fetchFn: Fetch,
  cfg: DeletionConfig,
  accessToken: string,
): Promise<string> {
  let res: Response;
  try {
    res = await fetchFn(`${cfg.supabaseUrl}/auth/v1/user`, {
      headers: { apikey: cfg.anonKey, Authorization: `Bearer ${accessToken}` },
    });
  } catch {
    throw new DeletionError(
      "auth",
      "Could not reach the authentication service",
    );
  }
  if (res.status === 401 || res.status === 403 || res.status === 404) {
    throw new DeletionError(
      "auth",
      "Your session has expired. Sign in again, then retry.",
      401,
    );
  }
  if (!res.ok)
    throw new DeletionError(
      "auth",
      `Session check failed (${await errorText(res)})`,
    );
  const user = (await res.json().catch(() => null)) as { id?: unknown } | null;
  if (!user || typeof user.id !== "string" || !UUID.test(user.id)) {
    throw new DeletionError("auth", "Session check returned no user", 401);
  }
  return user.id;
}

/** Every object path under the user's prefix, following pagination and sub-folders. */
export async function listUserObjects(
  fetchFn: Fetch,
  cfg: DeletionConfig,
  prefix: string,
): Promise<string[]> {
  const paths: string[] = [];
  for (let offset = 0; ; offset += LIST_PAGE_SIZE) {
    const res = await fetchFn(
      `${cfg.supabaseUrl}/storage/v1/object/list/${BUCKET}`,
      {
        method: "POST",
        headers: serviceHeaders(cfg, { "Content-Type": "application/json" }),
        body: JSON.stringify({
          prefix,
          limit: LIST_PAGE_SIZE,
          offset,
          sortBy: { column: "name", order: "asc" },
        }),
      },
    );
    if (!res.ok)
      throw new DeletionError(
        "storage",
        `Listing photos failed (${await errorText(res)})`,
      );
    const entries = (await res.json()) as Array<{
      name: string;
      id: string | null;
    }>;
    for (const entry of entries) {
      const path = `${prefix}/${entry.name}`;
      // Folder placeholders come back with a null id.
      if (entry.id === null)
        paths.push(...(await listUserObjects(fetchFn, cfg, path)));
      else paths.push(path);
    }
    if (entries.length < LIST_PAGE_SIZE) return paths;
  }
}

async function deleteObjects(
  fetchFn: Fetch,
  cfg: DeletionConfig,
  paths: string[],
): Promise<void> {
  for (const batch of chunk(paths, DELETE_BATCH_SIZE)) {
    const res = await fetchFn(
      `${cfg.supabaseUrl}/storage/v1/object/${BUCKET}`,
      {
        method: "DELETE",
        headers: serviceHeaders(cfg, { "Content-Type": "application/json" }),
        body: JSON.stringify({ prefixes: batch }),
      },
    );
    if (!res.ok)
      throw new DeletionError(
        "storage",
        `Deleting photos failed (${await errorText(res)})`,
      );
  }
}

async function deleteRows(
  fetchFn: Fetch,
  cfg: DeletionConfig,
  table: string,
  userId: string,
): Promise<"deleted" | "absent"> {
  const res = await fetchFn(
    `${cfg.supabaseUrl}/rest/v1/${table}?user_id=eq.${encodeURIComponent(userId)}`,
    {
      method: "DELETE",
      headers: serviceHeaders(cfg, { Prefer: "return=minimal" }),
    },
  );
  if (res.ok) return "deleted";
  const text = await res.text().catch(() => "");
  // A table that doesn't exist holds no data for this user.
  if (res.status === 404 && /PGRST205|42P01/.test(text)) return "absent";
  throw new DeletionError(
    `table:${table}`,
    `Deleting ${table} failed (${res.status}${text ? `: ${text.slice(0, 200)}` : ""})`,
  );
}

async function deleteAuthUser(
  fetchFn: Fetch,
  cfg: DeletionConfig,
  userId: string,
): Promise<void> {
  const res = await fetchFn(
    `${cfg.supabaseUrl}/auth/v1/admin/users/${encodeURIComponent(userId)}`,
    {
      method: "DELETE",
      headers: serviceHeaders(cfg),
    },
  );
  if (!res.ok)
    throw new DeletionError(
      "auth-user",
      `Deleting the account failed (${await errorText(res)})`,
    );
}

export async function runAccountDeletion(
  fetchFn: Fetch,
  cfg: DeletionConfig,
  accessToken: string,
): Promise<DeletionResult> {
  const userId = await verifyUser(fetchFn, cfg, accessToken);

  const paths = await listUserObjects(fetchFn, cfg, userStoragePrefix(userId));
  await deleteObjects(fetchFn, cfg, paths);

  const tables: DeletionResult["tables"] = {};
  for (const table of USER_TABLES)
    tables[table] = await deleteRows(fetchFn, cfg, table, userId);

  await deleteAuthUser(fetchFn, cfg, userId);
  return { userId, storageObjectsDeleted: paths.length, tables };
}

export function configFromEnv(
  env: Record<string, string | undefined>,
): DeletionConfig | null {
  const supabaseUrl = (env.SUPABASE_URL ?? env.VITE_SUPABASE_URL ?? "").replace(
    /\/$/,
    "",
  );
  const anonKey = env.SUPABASE_ANON_KEY ?? env.VITE_SUPABASE_ANON_KEY ?? "";
  const serviceRoleKey = env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  if (!supabaseUrl || !anonKey || !serviceRoleKey) return null;
  return { supabaseUrl, anonKey, serviceRoleKey };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export default async function handler(req: any, res: any) {
  if (handleCors(req, res)) return;
  if (req.method !== "POST")
    return res.status(405).json({ ok: false, error: "Method not allowed" });

  const cfg = configFromEnv(process.env);
  if (!cfg) {
    console.error(
      "delete-account: SUPABASE_SERVICE_ROLE_KEY / Supabase URL / anon key not configured",
    );
    return res.status(500).json({
      ok: false,
      step: "config",
      error: "Account deletion is not configured on the server.",
    });
  }

  const token = bearerToken(req.headers?.authorization);
  if (!token)
    return res
      .status(401)
      .json({ ok: false, step: "auth", error: "Missing access token." });

  try {
    const result = await runAccountDeletion(fetch, cfg, token);
    return res.status(200).json({ ok: true, ...result });
  } catch (err) {
    if (err instanceof DeletionError) {
      console.error(`delete-account failed at ${err.step}: ${err.message}`);
      return res
        .status(err.status)
        .json({ ok: false, step: err.step, error: err.message });
    }
    console.error("delete-account failed", err);
    return res
      .status(500)
      .json({ ok: false, step: "unknown", error: "Account deletion failed." });
  }
}

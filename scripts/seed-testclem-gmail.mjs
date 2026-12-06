#!/usr/bin/env node
/**
 * Seed 10 test messages into testclem510@gmail.com for Clem receipt-capture QA.
 *
 * Auth: OAuth for that mailbox with gmail.modify (messages.insert).
 * Reads GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET from:
 *   1) process.env
 *   2) clem/.env (VITE_GOOGLE_CLIENT_ID) + fashion_closet_app/.env (secret)
 *
 * Usage:
 *   node scripts/seed-testclem-gmail.mjs
 *   node scripts/seed-testclem-gmail.mjs --force-auth   # re-consent
 *
 * One-time: sign in as testclem510@gmail.com in the browser consent window.
 * The OAuth client must list testclem510 as a test user (Testing mode).
 * Redirect URI must include: http://localhost:8080/api/auth/callback
 */

import { createServer } from "node:http";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createInterface } from "node:readline";
import { exec } from "node:child_process";

const __dirname = dirname(fileURLToPath(import.meta.url));
const CLEM_ROOT = resolve(__dirname, "..");
const SEED_DIR = join(CLEM_ROOT, "test-emails", "seed-inbox");
const TOKEN_PATH = join(__dirname, ".testclem-gmail-token.json");
const TARGET_EMAIL = "testclem510@gmail.com";
const REDIRECT_URI = "http://localhost:8080/api/auth/callback";
const SCOPES = [
  "https://www.googleapis.com/auth/gmail.modify",
  "https://www.googleapis.com/auth/userinfo.email",
].join(" ");

const FORCE_AUTH = process.argv.includes("--force-auth");

function loadEnvFile(path) {
  if (!existsSync(path)) return {};
  const out = {};
  for (const line of readFileSync(path, "utf8").split("\n")) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (!m) continue;
    out[m[1]] = m[2].trim().replace(/^["']|["']$/g, "");
  }
  return out;
}

function resolveCredentials() {
  const clemEnv = loadEnvFile(join(CLEM_ROOT, ".env"));
  const fashionEnv = loadEnvFile(resolve(CLEM_ROOT, "..", "fashion_closet_app", ".env"));
  const clientId =
    process.env.GOOGLE_CLIENT_ID ||
    process.env.VITE_GOOGLE_CLIENT_ID ||
    clemEnv.VITE_GOOGLE_CLIENT_ID ||
    fashionEnv.GOOGLE_CLIENT_ID;
  const clientSecret =
    process.env.GOOGLE_CLIENT_SECRET ||
    fashionEnv.GOOGLE_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    throw new Error(
      "Missing GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET.\n" +
        "Expected fashion_closet_app/.env (GOOGLE_CLIENT_*) or env vars.\n" +
        "OAuth client must allow redirect URI: " + REDIRECT_URI,
    );
  }
  return { clientId, clientSecret };
}

function b64url(buf) {
  return Buffer.from(buf)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function buildRawMessage({ from, to, subject, html, text, date }) {
  const boundary = `clem_seed_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const when = date || new Date().toUTCString();
  const plain = text || html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 500);
  const lines = [
    `From: ${from}`,
    `To: ${to}`,
    `Subject: ${subject}`,
    `Date: ${when}`,
    "MIME-Version: 1.0",
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    "",
    `--${boundary}`,
    'Content-Type: text/plain; charset="UTF-8"',
    "Content-Transfer-Encoding: 7bit",
    "",
    plain,
    "",
    `--${boundary}`,
    'Content-Type: text/html; charset="UTF-8"',
    "Content-Transfer-Encoding: 7bit",
    "",
    html,
    "",
    `--${boundary}--`,
    "",
  ];
  return b64url(lines.join("\r\n"));
}

function ordinary(subject, from, bodyHtml, daysAgo = 1) {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  return {
    from,
    subject,
    date: d.toUTCString(),
    html: `<!DOCTYPE html><html><body style="font-family:Georgia,serif;color:#222;line-height:1.5;padding:24px">${bodyHtml}</body></html>`,
  };
}

function loadReceipt(file, from, subject, daysAgo) {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  return {
    from,
    subject,
    date: d.toUTCString(),
    html: readFileSync(join(SEED_DIR, file), "utf8"),
  };
}

const EMAILS = [
  // ── 2 clothing receipts with product images ─────────────────────────────
  loadReceipt(
    "01-madewell-order.html",
    "Madewell <orders@madewell.com>",
    "Your Madewell order confirmation · #MW-8842103",
    2,
  ),
  loadReceipt(
    "02-jcrew-order.html",
    "J.Crew <orders@jcrew.com>",
    "Your J.Crew order is confirmed · #JC-5510288",
    1,
  ),
  // ── 8 ordinary / diverse messages ───────────────────────────────────────
  ordinary(
    "This week’s Substack: quiet mornings + new reads",
    "Morning Pages <digest@substack.com>",
    `<h2>Quiet mornings</h2><p>Three essays worth your coffee. Not a purchase receipt — just a newsletter for inbox variety.</p><p><a href="https://example.com">Read on Substack</a></p>`,
    3,
  ),
  ordinary(
    "Lunch Friday?",
    "Alex Rivera <alex.rivera.demo@gmail.com>",
    `<p>Hey Clem — want to grab lunch near the office on Friday? I’m free after 12:30.</p><p>— Alex</p>`,
    1,
  ),
  ordinary(
    "Your Spotify Premium receipt",
    "Spotify <noreply@spotify.com>",
    `<p>Thanks for being Premium.</p><p>Plan: Individual · $11.99 · Next bill Aug 28, 2026</p><p>This is music billing, not clothing.</p>`,
    4,
  ),
  ordinary(
    "Security alert: new sign-in on Chrome",
    "Google <no-reply@accounts.google.com>",
    `<p>We noticed a new sign-in to your Google Account.</p><p>If this was you, you can ignore this email.</p>`,
    5,
  ),
  ordinary(
    "Your United Airlines itinerary — EWR → SFO",
    "United Airlines <united@email.united.com>",
    `<p>Confirmation: UA8821</p><p>EWR → SFO · Departs Sat Sep 12, 2026 · Seat 14A</p><p>Flight confirmation only — not apparel.</p>`,
    6,
  ),
  ordinary(
    "DoorDash order delivered",
    "DoorDash <no-reply@doordash.com>",
    `<p>Your order from Green Bowl Kitchen was delivered.</p><p>Total: $24.80 · Tortilla soup + side salad</p>`,
    2,
  ),
  ordinary(
    "Welcome to Notion — verify your workspace",
    "Notion <team@mail.notion.so>",
    `<p>You’re in. Finish setting up your Clem QA workspace when you have a minute.</p>`,
    7,
  ),
  ordinary(
    "Photos from Saturday",
    "Sam Chen <sam.chen.demo@gmail.com>",
    `<p>Dropped a few photos from the park in the shared album. No shopping involved — just friends.</p>`,
    0,
  ),
];

async function exchangeCode(clientId, clientSecret, code) {
  const body = new URLSearchParams({
    code,
    client_id: clientId,
    client_secret: clientSecret,
    redirect_uri: REDIRECT_URI,
    grant_type: "authorization_code",
  });
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  const json = await res.json();
  if (!res.ok) throw new Error(`Token exchange failed: ${JSON.stringify(json)}`);
  json.obtained_at = Date.now();
  return json;
}

async function refreshAccess(clientId, clientSecret, refreshToken) {
  const body = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    refresh_token: refreshToken,
    grant_type: "refresh_token",
  });
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  const json = await res.json();
  if (!res.ok) throw new Error(`Refresh failed: ${JSON.stringify(json)}`);
  return json;
}

async function fetchProfileEmail(accessToken) {
  const res = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/profile", {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) return "";
  const d = await res.json();
  return d.emailAddress || "";
}

function openBrowser(url) {
  const cmd =
    process.platform === "darwin"
      ? `open "${url}"`
      : process.platform === "win32"
        ? `start "" "${url}"`
        : `xdg-open "${url}"`;
  exec(cmd);
}

function authorizeInteractive(clientId, clientSecret) {
  return new Promise((resolvePromise, reject) => {
    let settled = false;
    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      try { rl.close(); } catch { /* ignore */ }
      try { server.close(); } catch { /* ignore */ }
      fn(value);
    };

    const authUrl =
      "https://accounts.google.com/o/oauth2/v2/auth?" +
      new URLSearchParams({
        client_id: clientId,
        redirect_uri: REDIRECT_URI,
        response_type: "code",
        scope: SCOPES,
        access_type: "offline",
        prompt: "consent",
        login_hint: TARGET_EMAIL,
        include_granted_scopes: "true",
      }).toString();

    const server = createServer(async (req, res) => {
      try {
        const u = new URL(req.url, REDIRECT_URI);
        if (u.pathname !== "/api/auth/callback") {
          res.writeHead(404);
          res.end("Not found");
          return;
        }
        const err = u.searchParams.get("error");
        if (err) throw new Error(`OAuth error: ${err}`);
        const code = u.searchParams.get("code");
        if (!code) throw new Error("No code in callback");
        const tokens = await exchangeCode(clientId, clientSecret, code);
        res.writeHead(200, { "Content-Type": "text/html" });
        res.end(
          "<html><body style='font-family:sans-serif;padding:40px'><h2>Clem Gmail seed authorized</h2><p>You can close this tab and return to the terminal.</p></body></html>",
        );
        finish(resolvePromise, tokens);
      } catch (e) {
        res.writeHead(500, { "Content-Type": "text/plain" });
        res.end(String(e));
        finish(reject, e);
      }
    });

    const rl = createInterface({ input: process.stdin, output: process.stdout });

    server.listen(8080, "127.0.0.1", () => {
      console.log(`\nOpen this URL and sign in as ${TARGET_EMAIL}:\n${authUrl}\n`);
      console.log("(Waiting up to 3 minutes for OAuth callback on localhost:8080…)\n");
      openBrowser(authUrl);
    });

    server.on("error", (e) => finish(reject, e));

    // Fallback: paste code if browser redirect fails
    rl.question(
      "(If the browser does not redirect, paste the full callback URL or code here)\n> ",
      async (line) => {
        try {
          let code = line.trim();
          if (!code) return;
          if (code.includes("code=")) {
            code = new URL(code.includes("://") ? code : `http://localhost/?${code}`).searchParams.get("code");
          }
          if (!code) return;
          const tokens = await exchangeCode(clientId, clientSecret, code);
          finish(resolvePromise, tokens);
        } catch (e) {
          finish(reject, e);
        }
      },
    );

    setTimeout(() => {
      finish(reject, new Error("Timed out waiting for OAuth consent (3 minutes)"));
    }, 180_000);
  });
}

async function getAccessToken(clientId, clientSecret) {
  if (!FORCE_AUTH && existsSync(TOKEN_PATH)) {
    try {
      const saved = JSON.parse(readFileSync(TOKEN_PATH, "utf8"));
      if (saved.refresh_token) {
        const refreshed = await refreshAccess(clientId, clientSecret, saved.refresh_token);
        const merged = { ...saved, ...refreshed, refresh_token: saved.refresh_token };
        writeFileSync(TOKEN_PATH, JSON.stringify(merged, null, 2));
        return merged.access_token;
      }
    } catch (e) {
      console.warn("Saved token unusable, starting interactive auth:", e.message);
    }
  }
  const tokens = await authorizeInteractive(clientId, clientSecret);
  writeFileSync(TOKEN_PATH, JSON.stringify(tokens, null, 2));
  return tokens.access_token;
}

async function insertMessage(accessToken, email) {
  const raw = buildRawMessage({
    from: email.from,
    to: TARGET_EMAIL,
    subject: email.subject,
    html: email.html,
    date: email.date,
  });
  const res = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages?internalDateSource=dateHeader", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      raw,
      labelIds: ["INBOX", "UNREAD"],
    }),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`insert failed (${res.status}): ${text.slice(0, 400)}`);
  return JSON.parse(text);
}

async function main() {
  console.log(`Seeding ${EMAILS.length} messages into ${TARGET_EMAIL}`);
  const { clientId, clientSecret } = resolveCredentials();
  const accessToken = await getAccessToken(clientId, clientSecret);
  const email = await fetchProfileEmail(accessToken);
  console.log(`Authenticated as: ${email || "(unknown)"}`);
  if (email && email.toLowerCase() !== TARGET_EMAIL) {
    throw new Error(
      `Wrong account (${email}). Re-run with --force-auth and choose ${TARGET_EMAIL}.`,
    );
  }

  const results = [];
  for (const [i, msg] of EMAILS.entries()) {
    const inserted = await insertMessage(accessToken, msg);
    results.push({ n: i + 1, id: inserted.id, subject: msg.subject, from: msg.from });
    console.log(`  [${i + 1}/10] inserted ${inserted.id} — ${msg.subject}`);
  }

  const receiptSubjects = results.slice(0, 2).map((r) => r.subject);
  console.log("\nDone.");
  console.log("Clothing receipt subjects:");
  for (const s of receiptSubjects) console.log(`  • ${s}`);
  writeFileSync(
    join(SEED_DIR, "last-seed-result.json"),
    JSON.stringify({ target: TARGET_EMAIL, authenticatedAs: email, at: new Date().toISOString(), results }, null, 2),
  );
}

main().catch((err) => {
  console.error("\nSeed failed:", err.message || err);
  console.error(`
What is missing / required (one-time):
1. OAuth client used by Clem/fashion_closet (GOOGLE_CLIENT_ID + GOOGLE_CLIENT_SECRET)
2. Authorized redirect URI: ${REDIRECT_URI}
3. OAuth consent screen test user: ${TARGET_EMAIL}
4. Interactive sign-in as ${TARGET_EMAIL} granting gmail.modify
5. Then re-run: node scripts/seed-testclem-gmail.mjs
`);
  process.exit(1);
});

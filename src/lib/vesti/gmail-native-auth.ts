/**
 * Native (iOS) Gmail OAuth: authorization-code flow with PKCE in the system
 * browser (SFSafariViewController), redirecting back via the reversed iOS
 * client ID URL scheme. Only loaded on native via dynamic import.
 *
 * Native plugin code comes from @capacitor/browser, @capacitor/app and
 * capacitor-secure-storage-plugin (installed via npm + `cap sync`). The JS
 * proxies are registered here by plugin name so this module needs nothing
 * beyond @capacitor/core at build time.
 */
import { registerPlugin, type PluginListenerHandle } from "@capacitor/core";
import {
  codeChallengeS256,
  createCodeVerifier,
  createState,
  iosRedirectUri,
  parseAuthRedirect,
} from "./pkce";

interface BrowserPlugin {
  open(options: {
    url: string;
    presentationStyle?: "fullscreen" | "popover";
  }): Promise<void>;
  close(): Promise<void>;
  addListener(
    event: "browserFinished",
    listener: () => void,
  ): Promise<PluginListenerHandle>;
}

interface AppPlugin {
  addListener(
    event: "appUrlOpen",
    listener: (event: { url: string }) => void,
  ): Promise<PluginListenerHandle>;
}

interface SecureStoragePlugin {
  get(options: { key: string }): Promise<{ value: string }>;
  set(options: { key: string; value: string }): Promise<{ value: boolean }>;
  remove(options: { key: string }): Promise<{ value: boolean }>;
}

const Browser = registerPlugin<BrowserPlugin>("Browser");
const App = registerPlugin<AppPlugin>("App");
const SecureStorage = registerPlugin<SecureStoragePlugin>(
  "SecureStoragePlugin",
);

const IOS_CLIENT_ID = import.meta.env.VITE_GOOGLE_IOS_CLIENT_ID as
  string | undefined;
const SCOPE = "https://www.googleapis.com/auth/gmail.readonly";
const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const REVOKE_URL = "https://oauth2.googleapis.com/revoke";
const REFRESH_KEY = "clem.gmail.refresh";
// localStorage is wiped when the app is deleted but the Keychain is not; this
// marker lets a fresh install discard a refresh token left by a previous one.
const REFRESH_MARKER = "clem.gmail.refresh.present";

export interface NativeTokens {
  accessToken: string;
  expiresIn: number; // seconds
}

export class GmailAuthCancelledError extends Error {
  constructor() {
    super("Gmail sign-in cancelled.");
    this.name = "GmailAuthCancelledError";
  }
}

class OAuthError extends Error {
  constructor(
    public code: string,
    message: string,
  ) {
    super(message);
    this.name = "OAuthError";
  }
}

function requireClientId(): string {
  if (!IOS_CLIENT_ID) {
    throw new Error(
      "Gmail import isn't set up in this build of the app yet (missing Google iOS client ID).",
    );
  }
  return IOS_CLIENT_ID.trim();
}

// ── Refresh token (iOS Keychain) ───────────────────────────────────────────

async function readRefreshToken(): Promise<string | null> {
  if (!localStorage.getItem(REFRESH_MARKER)) {
    await SecureStorage.remove({ key: REFRESH_KEY }).catch(() => undefined);
    return null;
  }
  try {
    const { value } = await SecureStorage.get({ key: REFRESH_KEY });
    return value || null;
  } catch {
    return null;
  }
}

async function saveRefreshToken(token: string): Promise<void> {
  await SecureStorage.set({ key: REFRESH_KEY, value: token });
  localStorage.setItem(REFRESH_MARKER, "1");
}

async function deleteRefreshToken(): Promise<void> {
  localStorage.removeItem(REFRESH_MARKER);
  await SecureStorage.remove({ key: REFRESH_KEY }).catch(() => undefined);
}

// ── Token endpoint ─────────────────────────────────────────────────────────

interface TokenResponse {
  access_token?: string;
  expires_in?: number;
  refresh_token?: string;
  scope?: string;
  error?: string;
  error_description?: string;
}

async function postForm(
  url: string,
  params: Record<string, string>,
): Promise<Response> {
  try {
    // Explicit string body + Content-Type: CapacitorHttp forwards string bodies verbatim.
    return await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(params).toString(),
    });
  } catch {
    throw new Error(
      "Couldn't reach Google. Check your connection and try again.",
    );
  }
}

async function tokenRequest(
  params: Record<string, string>,
): Promise<TokenResponse> {
  const res = await postForm(TOKEN_URL, params);
  const json = (await res.json().catch(() => ({}))) as TokenResponse;
  if (!res.ok || !json.access_token) {
    const code = json.error ?? `http_${res.status}`;
    throw new OAuthError(
      code,
      `Google sign-in failed (${code}). Please try again.`,
    );
  }
  return json;
}

async function revoke(token: string): Promise<void> {
  await Promise.race([
    postForm(REVOKE_URL, { token }).catch(() => undefined),
    new Promise((resolve) => setTimeout(resolve, 4000)),
  ]);
}

// ── Interactive sign-in ────────────────────────────────────────────────────

let cancelPending: (() => void) | null = null;

function waitForRedirect(
  authUrl: string,
  redirectUri: string,
  state: string,
): Promise<string> {
  cancelPending?.();

  return new Promise<string>((resolve, reject) => {
    const handles: Promise<PluginListenerHandle>[] = [];
    let cancelTimer: ReturnType<typeof setTimeout> | undefined;
    let done = false;

    const finish = (settle: () => void) => {
      if (done) return;
      done = true;
      clearTimeout(cancelTimer);
      cancelPending = null;
      for (const h of handles)
        void h.then((l) => l.remove()).catch(() => undefined);
      void Browser.close().catch(() => undefined);
      settle();
    };
    cancelPending = () => finish(() => reject(new GmailAuthCancelledError()));

    handles.push(
      App.addListener("appUrlOpen", ({ url }) => {
        const redirect = parseAuthRedirect(url, redirectUri);
        if (!redirect) return;
        if (redirect.state !== state) {
          finish(() =>
            reject(
              new Error(
                "Gmail sign-in response didn't match this request. Please try again.",
              ),
            ),
          );
        } else if (redirect.error === "access_denied") {
          finish(() => reject(new GmailAuthCancelledError()));
        } else if (redirect.error || !redirect.code) {
          finish(() =>
            reject(
              new Error(
                `Google sign-in failed (${redirect.error ?? "no_code"}). Please try again.`,
              ),
            ),
          );
        } else {
          const code = redirect.code;
          finish(() => resolve(code));
        }
      }),
    );

    handles.push(
      Browser.addListener("browserFinished", () => {
        // The user closed the sheet. Give a just-delivered redirect a moment to win.
        cancelTimer = setTimeout(
          () => finish(() => reject(new GmailAuthCancelledError())),
          1000,
        );
      }),
    );

    Browser.open({ url: authUrl }).catch(() => {
      finish(() =>
        reject(new Error("Couldn't open Google sign-in. Please try again.")),
      );
    });
  });
}

export async function signInNative(): Promise<NativeTokens> {
  const clientId = requireClientId();
  const redirectUri = iosRedirectUri(clientId);
  const verifier = createCodeVerifier();
  const state = createState();
  const challenge = await codeChallengeS256(verifier);

  // Installed-app clients always receive a refresh token; access_type/prompt aren't needed.
  const authUrl = `${AUTH_URL}?${new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: SCOPE,
    code_challenge: challenge,
    code_challenge_method: "S256",
    state,
  }).toString()}`;

  const code = await waitForRedirect(authUrl, redirectUri, state);

  const tokens = await tokenRequest({
    grant_type: "authorization_code",
    code,
    code_verifier: verifier,
    client_id: clientId,
    redirect_uri: redirectUri,
  });

  const granted = (tokens.scope ?? "").split(" ");
  if (!granted.includes(SCOPE)) {
    await revoke(tokens.refresh_token ?? tokens.access_token!);
    throw new Error(
      "Clem needs read-only Gmail access to import receipts. Please allow it to continue.",
    );
  }

  if (tokens.refresh_token) await saveRefreshToken(tokens.refresh_token);
  return {
    accessToken: tokens.access_token!,
    expiresIn: tokens.expires_in ?? 3600,
  };
}

// ── Silent refresh ─────────────────────────────────────────────────────────

/** New access token from the stored refresh token; null when interactive sign-in is needed. */
export async function refreshNative(): Promise<NativeTokens | null> {
  const clientId = requireClientId();
  const refreshToken = await readRefreshToken();
  if (!refreshToken) return null;
  try {
    const tokens = await tokenRequest({
      grant_type: "refresh_token",
      refresh_token: refreshToken,
      client_id: clientId,
    });
    return {
      accessToken: tokens.access_token!,
      expiresIn: tokens.expires_in ?? 3600,
    };
  } catch (e) {
    if (
      e instanceof OAuthError &&
      (e.code === "invalid_grant" || e.code === "unauthorized_client")
    ) {
      await deleteRefreshToken();
      return null;
    }
    throw e;
  }
}

// ── Sign-out ───────────────────────────────────────────────────────────────

/** Revoke with Google (refresh token preferred) and delete stored credentials. */
export async function signOutNative(accessToken?: string): Promise<void> {
  cancelPending?.();
  const refreshToken = await readRefreshToken();
  await deleteRefreshToken();
  const token = refreshToken ?? accessToken;
  if (token) await revoke(token);
}

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { Capacitor } from "@capacitor/core";
import { supabase, type SupabaseUser, type SupabaseSession } from "./supabase";
import { SITE_URL } from "./site";
import { getApiUrl } from "./api-base";
import { closet } from "./vesti/store";
import { profileStore } from "./vesti/profile";
import { clearTryOnPhoto } from "./vesti/look-tryon";

interface AuthContextValue {
  user: SupabaseUser | null;
  session: SupabaseSession | null;
  loading: boolean;
  signIn: (email: string, password: string) => Promise<{ error: string | null }>;
  signUp: (
    email: string,
    password: string,
    firstName: string,
    lastName: string,
  ) => Promise<{ error: string | null }>;
  signOut: () => Promise<void>;
  resetPassword: (email: string) => Promise<{ error: string | null }>;
  /** Permanently deletes the account server-side, then wipes this device and reloads signed out. */
  deleteAccount: () => Promise<{ error: string | null }>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

// Every key Clem writes to web storage starts with one of these prefixes.
const OWNED_STORAGE_KEY = /^(clem\.|vesti\.|sb\.)/;

function clearOwnedStorage(storage: Storage) {
  const keys: string[] = [];
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (key && OWNED_STORAGE_KEY.test(key)) keys.push(key);
  }
  keys.forEach((key) => storage.removeItem(key));
}

// The account whose personal data (try-on photo, profile) is on this device.
const DEVICE_USER_KEY = "clem.deviceUser.v1";

/** Removes the try-on photo, its consent and the local profile copy. */
function forgetPersonalData() {
  clearTryOnPhoto();
  profileStore.forgetLocal();
}

/** When a different account signs in on this device, the previous account's personal data goes. */
function claimDevice(userId: string) {
  try {
    const previous = localStorage.getItem(DEVICE_USER_KEY);
    if (previous && previous !== userId) forgetPersonalData();
    localStorage.setItem(DEVICE_USER_KEY, userId);
  } catch {
    /* storage unavailable */
  }
}

async function deleteAccount(): Promise<{ error: string | null }> {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session?.access_token) {
    return { error: "Your session has expired. Sign in again, then retry." };
  }

  let res: Response;
  try {
    res = await fetch(getApiUrl("/api/delete-account"), {
      method: "POST",
      headers: { Authorization: `Bearer ${session.access_token}`, "Content-Type": "application/json" },
      body: "{}",
    });
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Network error. Check your connection and retry." };
  }
  const body = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
  if (!res.ok || !body?.ok) {
    return { error: body?.error ?? `Account deletion failed (${res.status}). Please retry.` };
  }

  // The account is gone; everything below is best-effort local cleanup.
  try {
    const { disconnectGmail } = await import("./vesti/gmail-sync");
    await disconnectGmail();
  } catch {
    /* token is cleared with the rest of local storage below */
  }
  await supabase.auth.signOut();
  clearOwnedStorage(localStorage);
  clearOwnedStorage(sessionStorage);
  // Full reload drops in-memory closet/profile state. Native has no prerendered
  // /login, so it boots at "/" which routes signed-out users to sign-in.
  window.location.replace(Capacitor.isNativePlatform() ? "/" : "/login");
  return { error: null };
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<SupabaseUser | null>(null);
  const [session, setSession] = useState<SupabaseSession | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session);
      setUser(session?.user ?? null);
      setLoading(false);
      // Sync closet data on initial load if already authenticated
      if (session?.user?.id) {
        claimDevice(session.user.id);
        void closet.syncUser(session.user.id);
        void profileStore.syncUser(session.user.id);
      }
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      setSession(session);
      setUser(session?.user ?? null);
      if (session?.user?.id) claimDevice(session.user.id);
      void closet.syncUser(session?.user?.id ?? null);
      void profileStore.syncUser(session?.user?.id ?? null);
    });

    return () => subscription.unsubscribe();
  }, []);

  async function signIn(email: string, password: string) {
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    return { error: error?.message ?? null };
  }

  async function signUp(email: string, password: string, firstName: string, lastName: string) {
    const { error } = await supabase.auth.signUp({
      email,
      password,
      options: { data: { first_name: firstName, last_name: lastName } },
    });
    if (!error) {
      // Seed the local profile so the name is already there once the user signs in
      // (avoids re-prompting for it later, e.g. on the "Right now" page).
      profileStore.save({ ...profileStore.get(), firstName, lastName });
    }
    return { error: error?.message ?? null };
  }

  async function signOut() {
    await supabase.auth.signOut();
    forgetPersonalData();
    try {
      localStorage.removeItem(DEVICE_USER_KEY);
    } catch {
      /* storage unavailable */
    }
  }

  async function resetPassword(email: string) {
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${SITE_URL}/reset-password`,
    });
    return { error: error?.message ?? null };
  }

  return (
    <AuthContext.Provider value={{ user, session, loading, signIn, signUp, signOut, resetPassword, deleteAccount }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}

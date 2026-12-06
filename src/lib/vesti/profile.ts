import { useEffect, useState, useSyncExternalStore } from "react";
import { dbUpsertProfile, fetchUserProfile } from "@/lib/vesti/db";
import type { ShopFor } from "@/lib/vesti/shop-fit";

const KEY = "clem.profile.v1";

export type BodyShape = "hourglass" | "athletic" | "pear" | "straight" | "petite" | "plus" | "";
export type SkinTone = "porcelain" | "fair" | "light" | "medium" | "tan" | "deep" | "rich" | "";

export interface UserProfile {
  firstName?: string;
  lastName?: string;
  city?: string;
  styleIdentities: string[];
  brands: string[];
  confidence: string;
  boldness: number; // 1..5
  /** Whose clothes to suggest when shopping. "" until the user chooses. */
  shopFor: ShopFor;
  /** Style dial: 1 solids only, 2 some pattern (automatic), 3 loves pattern. */
  patternTolerance: number;
  /** Style dial: -2 very relaxed to +2 very polished. 0 is balanced. */
  dressLevel: number;
  occasions: string[];
  height: string;
  weight: string;
  topSize: string;
  bottomSize: string;
  shoeSize: string;
  bodyShape: BodyShape | string;
  skinTone: SkinTone;
  colors: string[];
  avoidColors: string;
  frustration: string;
  inspiration: string[];
  shoppingHabits: string[];
  budget: string[];
  completedAt: number | null;
}

export const EMPTY_PROFILE: UserProfile = {
  firstName: "",
  lastName: "",
  city: "",
  styleIdentities: [],
  brands: [],
  confidence: "",
  boldness: 3,
  shopFor: "",
  patternTolerance: 2,
  dressLevel: 0,
  occasions: [],
  height: "",
  weight: "",
  topSize: "",
  bottomSize: "",
  shoeSize: "",
  bodyShape: "",
  skinTone: "",
  colors: [],
  avoidColors: "",
  frustration: "",
  inspiration: [],
  shoppingHabits: [],
  budget: [],
  completedAt: null,
};

function load(): UserProfile {
  if (typeof window === "undefined") return EMPTY_PROFILE;
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return EMPTY_PROFILE;
    return { ...EMPTY_PROFILE, ...(JSON.parse(raw) as Partial<UserProfile>) };
  } catch {
    return EMPTY_PROFILE;
  }
}

let state: UserProfile = typeof window !== "undefined" ? load() : EMPTY_PROFILE;
const listeners = new Set<() => void>();
/** Storage is read once per session, not on every component mount. */
let didHydrate = false;

function persist() {
  if (typeof window === "undefined") return;
  localStorage.setItem(KEY, JSON.stringify(state));
  dbUpsertProfile(state);
  listeners.forEach((l) => l());
}

export const profileStore = {
  subscribe(cb: () => void) {
    listeners.add(cb);
    return () => listeners.delete(cb);
  },
  get() {
    return state;
  },
  save(next: UserProfile) {
    state = next;
    persist();
  },
  complete(next: UserProfile) {
    state = { ...next, completedAt: Date.now() };
    persist();
  },
  reset() {
    state = EMPTY_PROFILE;
    persist();
  },
  /** Forgets the profile on this device only (sign-out); the account's saved profile is kept. */
  forgetLocal() {
    state = EMPTY_PROFILE;
    if (typeof window !== "undefined") {
      try {
        localStorage.removeItem(KEY);
      } catch {
        /* ignore */
      }
    }
    listeners.forEach((l) => l());
  },
  async syncUser(userId: string | null) {
    didHydrate = true;
    if (!userId) {
      state = load();
      listeners.forEach((l) => l());
      return;
    }
    const dbData = await fetchUserProfile(userId).catch(() => null);
    if (dbData) {
      state = { ...EMPTY_PROFILE, ...(dbData as Partial<UserProfile>) };
      localStorage.setItem(KEY, JSON.stringify(state));
      listeners.forEach((l) => l());
    }
  },
};

export function useProfile() {
  const [hydrated, setHydrated] = useState(didHydrate);
  useEffect(() => {
    // Re-reading storage on a later mount would replace newer edits (or a
    // cloud-synced profile) with a stale snapshot.
    if (!didHydrate) {
      didHydrate = true;
      state = load();
      listeners.forEach((l) => l());
    }
    setHydrated(true);
  }, []);
  const snap = useSyncExternalStore(
    (cb) => profileStore.subscribe(cb),
    () => state,
    () => EMPTY_PROFILE,
  );
  return { profile: snap, hydrated };
}

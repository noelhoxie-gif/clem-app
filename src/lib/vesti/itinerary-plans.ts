// Itinerary plans, kept on this device only (localStorage). Nothing here is sent anywhere: the
// itinerary file itself is never stored, only the days, events and the pieces picked.
import { useSyncExternalStore } from "react";
import type { SavedDay, SavedPlan } from "./itinerary-plan";

const KEY = "clem.itinerary-plans.v1";
const MAX_PLANS = 10;
const empty: SavedPlan[] = [];

let plans: SavedPlan[] = load();
const listeners = new Set<() => void>();

function load(): SavedPlan[] {
  if (typeof window === "undefined") return empty;
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(raw) ? (raw as SavedPlan[]).filter((p) => p && typeof p.id === "string" && Array.isArray(p.days)) : empty;
  } catch {
    return empty;
  }
}

function persist(next: SavedPlan[]) {
  plans = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* storage full: the plan stays for this session */
  }
  listeners.forEach((l) => l());
}

export const itineraryPlans = {
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  get: () => plans,
  add(name: string, days: SavedDay[]): SavedPlan {
    const plan: SavedPlan = { id: crypto.randomUUID(), createdAt: Date.now(), name, days };
    persist([plan, ...plans].slice(0, MAX_PLANS));
    return plan;
  },
  replaceDays(id: string, days: SavedDay[]) {
    persist(plans.map((p) => (p.id === id ? { ...p, days } : p)));
  },
  remove(id: string) {
    persist(plans.filter((p) => p.id !== id));
  },
};

export function useItineraryPlans(): SavedPlan[] {
  return useSyncExternalStore(itineraryPlans.subscribe, itineraryPlans.get, () => empty);
}

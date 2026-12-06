import { useEffect, useState } from "react";

const CREDITS_KEY = "clem.credits";
const RENEWAL_KEY = "clem.credits.month";
const GRANT_KEY = "clem.credits.grant.100";
const DEFAULT_CREDITS = 100;
/** One-time top-up for a device that already had a balance when this allowance was introduced. */
const TOP_UP = 100;

/** Every AI image action costs one credit. */
export const CREDIT_COSTS = {
  bgRemoval: 1,
  aiSuggest: 1,
  flatLay: 1,
  smartEdit: 1,
  randomEdit: 1,
  gptStudio: 1,
  tryOn: 1,
} as const;

function currentMonth(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

function emit() {
  window.dispatchEvent(new CustomEvent("clem.credits"));
}

/**
 * Returns the balance. Applies the one-time top-up to an existing balance, then renews to
 * DEFAULT_CREDITS when the calendar month has rolled over.
 */
export function getCredits(): number {
  try {
    const existing = localStorage.getItem(CREDITS_KEY);
    if (existing !== null && localStorage.getItem(GRANT_KEY) !== "done") {
      localStorage.setItem(CREDITS_KEY, String(Number(existing) + TOP_UP));
      localStorage.setItem(GRANT_KEY, "done");
    }
    if (localStorage.getItem(RENEWAL_KEY) !== currentMonth()) {
      // New month: reset to the monthly allowance and remember the month.
      localStorage.setItem(CREDITS_KEY, String(DEFAULT_CREDITS));
      localStorage.setItem(RENEWAL_KEY, currentMonth());
    }
    const balance = localStorage.getItem(CREDITS_KEY);
    return balance !== null ? Number(balance) : DEFAULT_CREDITS;
  } catch {
    return DEFAULT_CREDITS;
  }
}

/** Returns false if insufficient credits; otherwise deducts and returns true. */
export function consumeCredits(amount: number): boolean {
  const current = getCredits();
  if (current < amount) return false;
  try { localStorage.setItem(CREDITS_KEY, String(current - amount)); } catch { /* ignore */ }
  emit();
  return true;
}

export function addCredits(amount: number): void {
  try { localStorage.setItem(CREDITS_KEY, String(getCredits() + amount)); } catch { /* ignore */ }
  emit();
}

export function useCredits(): number {
  const [credits, setCredits] = useState(getCredits);
  useEffect(() => {
    const handler = () => setCredits(getCredits());
    window.addEventListener("clem.credits", handler);
    return () => window.removeEventListener("clem.credits", handler);
  }, []);
  return credits;
}

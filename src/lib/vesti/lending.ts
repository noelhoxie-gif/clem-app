// Lending data model. Shared between Closet grid, Profile, and /lent detail.
// Loans aren't recorded anywhere yet, so every reader sees an empty list until a
// persisted store backs getLoans().

export interface Loan {
  itemId: string;
  borrower: string;
  start: string; // ISO yyyy-mm-dd
  due: string;   // ISO yyyy-mm-dd
}

export function getLoans(): Loan[] {
  return [];
}

// Pieces the owner has marked as not available to lend (sentimental, fragile,
// etc.). Would be a per-item flag in a real schema; nothing sets it yet.
export const NOT_LENDABLE = new Set<string>();

export function getLoanForItem(itemId: string): Loan | undefined {
  return getLoans().find((l) => l.itemId === itemId);
}

export function isCurrentlyLent(itemId: string): boolean {
  return getLoans().some((l) => l.itemId === itemId);
}

export function isNotLendable(itemId: string): boolean {
  return NOT_LENDABLE.has(itemId);
}

export function isAvailableToLend(itemId: string): boolean {
  return !isCurrentlyLent(itemId) && !isNotLendable(itemId);
}

export type LendingFilter = "all" | "available" | "lent" | "not-lendable";

export function matchesLendingFilter(itemId: string, filter: LendingFilter): boolean {
  switch (filter) {
    case "available":   return isAvailableToLend(itemId);
    case "lent":        return isCurrentlyLent(itemId);
    case "not-lendable": return isNotLendable(itemId);
    case "all":
    default:            return true;
  }
}

export function formatDueDate(due: string): string {
  return new Date(due + "T00:00:00").toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  });
}

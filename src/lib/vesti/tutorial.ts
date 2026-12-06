// Tracks whether the user has completed (or skipped) the product tour shown
// once after first sign-in. Persisted so it never reappears once dismissed.
// Re-open anytime from Account → Step-by-step tutorial.
//
// Keys checked (either counts as dismissed):
//   clem.tutorial.seen       — primary
//   clem.tutorial.dismissed  — alias

const SEEN_KEY = "clem.tutorial.seen";
const DISMISSED_KEY = "clem.tutorial.dismissed";

export function hasSeenTutorial(): boolean {
  if (typeof window === "undefined") return true;
  try {
    return (
      localStorage.getItem(SEEN_KEY) === "1" ||
      localStorage.getItem(DISMISSED_KEY) === "1"
    );
  } catch {
    return true;
  }
}

export function markTutorialSeen() {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(SEEN_KEY, "1");
    localStorage.setItem(DISMISSED_KEY, "1");
  } catch {
    /* ignore */
  }
}

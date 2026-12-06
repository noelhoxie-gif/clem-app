// Turns the app's foreground, activity and sign-out moments into a small event log, so the time
// people spend actively in Clem can be worked out later. Pure: the clock, the id generator and the
// event sink are passed in, so it can be tested without a browser or Supabase.
//
// Events and what they mean:
//   open        the app came to the foreground (or a user signed in while it was open): counting starts
//   active      the user touched, typed or scrolled again after a quiet stretch: counting resumes
//   idle        no touch, key or scroll for `idleMs`: counting stops at the user's last touch
//   background  the app went to the background: counting stops
//   signout     the user signed out: counting stops
// Active time is the time from an open or active event to the next event in the same session.

export type AppEventName = "open" | "active" | "idle" | "background" | "signout";

export interface TrackedEvent {
  user_id: string;
  session_id: string;
  event: AppEventName;
  /** ISO 8601 time from the device clock. */
  occurred_at: string;
  platform: string;
}

export interface TrackerDeps {
  now: () => number;
  newId: () => string;
  emit: (event: TrackedEvent) => void;
  platform: string;
  idleMs?: number;
}

/** Two minutes without a touch, key or scroll counts as away from the app. */
export const DEFAULT_IDLE_MS = 2 * 60_000;

interface Current {
  userId: string;
  sessionId: string;
  active: boolean;
  lastActivity: number;
}

export function createTracker(deps: TrackerDeps) {
  const idleMs = deps.idleMs ?? DEFAULT_IDLE_MS;
  let current: Current | null = null;

  const record = (c: Current, event: AppEventName, at: number) =>
    deps.emit({
      user_id: c.userId,
      session_id: c.sessionId,
      event,
      occurred_at: new Date(at).toISOString(),
      platform: deps.platform,
    });

  const end = (event: AppEventName) => {
    if (!current) return;
    record(current, event, deps.now());
    current = null;
  };

  return {
    /** The app is in the foreground for a signed-in user. Does nothing if counting already. */
    begin(userId: string) {
      if (current) return;
      const now = deps.now();
      current = { userId, sessionId: deps.newId(), active: true, lastActivity: now };
      record(current, "open", now);
    },
    /** A touch, key or scroll. Restarts counting after an idle stretch. */
    activity() {
      if (!current) return;
      current.lastActivity = deps.now();
      if (!current.active) {
        current.active = true;
        record(current, "active", current.lastActivity);
      }
    },
    /** Called on a timer. Marks idle once the quiet stretch is long enough, dated to the last touch. */
    tick() {
      if (!current || !current.active) return;
      if (deps.now() - current.lastActivity >= idleMs) {
        current.active = false;
        record(current, "idle", current.lastActivity);
      }
    },
    background() {
      end("background");
    },
    signOut() {
      end("signout");
    },
    isCounting(): boolean {
      return current !== null;
    },
  };
}

/**
 * Active milliseconds in one session, from its events. The same rule the SQL view uses: an open or
 * active event counts until the next event, and any single gap is capped so a missing event cannot
 * add hours.
 */
export function activeMs(events: Array<Pick<TrackedEvent, "event" | "occurred_at">>, capMs = 30 * 60_000): number {
  const sorted = [...events].sort((a, b) => a.occurred_at.localeCompare(b.occurred_at));
  let total = 0;
  for (let i = 0; i < sorted.length - 1; i += 1) {
    const e = sorted[i];
    if (e.event !== "open" && e.event !== "active") continue;
    const gap = Date.parse(sorted[i + 1].occurred_at) - Date.parse(e.occurred_at);
    total += Math.min(gap, capMs);
  }
  return total;
}

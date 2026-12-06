// Records how long a signed-in user has the app open and in use. Events are queued on this device
// (so offline use and a closed app lose nothing) and sent to the app_events table in small batches.
// Only the event type, a timestamp, a random session id and the platform are sent. No screens, no
// content. See supabase/migrations/20261206_add_app_events.sql.
import { Capacitor } from "@capacitor/core";
import { supabase } from "@/lib/supabase";
import { createTracker, type TrackedEvent } from "@/lib/vesti/app-events-tracker";

const QUEUE_KEY = "clem.app-events.v1";
const MAX_QUEUE = 500;
const BATCH = 200;
const TICK_MS = 15_000;
const FLUSH_MS = 60_000;
const ACTIVITY = ["pointerdown", "keydown", "touchstart", "scroll"] as const;

type QueuedEvent = TrackedEvent & { key: string };

let started = false;

function readQueue(): QueuedEvent[] {
  try {
    const raw = JSON.parse(localStorage.getItem(QUEUE_KEY) ?? "[]");
    return Array.isArray(raw) ? (raw as QueuedEvent[]) : [];
  } catch {
    return [];
  }
}

function writeQueue(queue: QueuedEvent[]) {
  try {
    localStorage.setItem(QUEUE_KEY, JSON.stringify(queue.slice(-MAX_QUEUE)));
  } catch {
    /* storage full: drop these events rather than break the app */
  }
}

function enqueue(event: TrackedEvent) {
  writeQueue([...readQueue(), { ...event, key: crypto.randomUUID() }]);
}

let flushing = false;

/**
 * Sends queued events for the signed-in user. Events for another account stay queued until that
 * account signs in again. A failed send keeps everything for the next try.
 */
async function flush(): Promise<void> {
  if (flushing) return;
  flushing = true;
  try {
    const { data } = await supabase.auth.getSession();
    const uid = data.session?.user.id;
    if (!uid) return;
    const batch = readQueue().filter((e) => e.user_id === uid).slice(0, BATCH);
    if (batch.length === 0) return;
    const rows = batch.map(({ key: _key, ...row }) => row);
    const { error } = await supabase.from("app_events").insert(rows, { returning: "minimal" });
    if (error) return;
    const sent = new Set(batch.map((e) => e.key));
    writeQueue(readQueue().filter((e) => !sent.has(e.key)));
  } catch {
    /* offline: try again on the next flush */
  } finally {
    flushing = false;
  }
}

/** Starts recording. Safe to call more than once; does nothing on the server. */
export function startAppEvents(): void {
  if (started || typeof window === "undefined") return;
  started = true;

  const tracker = createTracker({
    now: () => Date.now(),
    newId: () => crypto.randomUUID(),
    emit: enqueue,
    platform: Capacitor.getPlatform(),
  });

  const currentUser = async (): Promise<string | null> => {
    try {
      const { data } = await supabase.auth.getSession();
      return data.session?.user.id ?? null;
    } catch {
      return null;
    }
  };

  const onForeground = () => {
    void currentUser().then((uid) => {
      if (uid) tracker.begin(uid);
    });
  };
  const onBackground = () => {
    tracker.background();
    void flush();
  };

  // The web view reports foreground and background through the page's visibility, on iOS too.
  document.addEventListener("visibilitychange", () => (document.hidden ? onBackground() : onForeground()));
  window.addEventListener("pagehide", onBackground);

  for (const type of ACTIVITY) {
    window.addEventListener(type, () => tracker.activity(), { capture: true, passive: true });
  }

  supabase.auth.onAuthStateChange((event, session) => {
    if (event === "SIGNED_OUT") tracker.signOut();
    else if (session && !document.hidden) tracker.begin(session.user.id);
  });

  if (!document.hidden) onForeground();

  setInterval(() => tracker.tick(), TICK_MS);
  setInterval(() => void flush(), FLUSH_MS);
  void flush();
}

// Gathers what the engine needs to personalise looks: the style profile and what the user's
// behaviour says about their pairings. Reads the stores once, for places that are not React
// components (the morning picker).
import type { Item } from "./store";
import { profilePrefs, type LookOptions } from "./looks";
import { buildSignals } from "./look-signals";
import { buildTaste } from "./look-taste";
import { profileStore } from "./profile";
import { heartedLooks } from "./hearted-looks";
import { wearLog } from "./wear-log";
import { lookFeedback } from "./look-feedback";

export function currentLookOptions(items: Item[], now: Date = new Date()): LookOptions {
  const hearted = heartedLooks.get().looks;
  const wearEntries = wearLog.get().entries;
  const { dislikes, learned } = lookFeedback.get();
  return {
    taste: buildTaste({ hearted, wearEntries, dislikes, items, now }),
    prefs: profilePrefs(profileStore.get(), learned),
    signals: buildSignals({
      hearted,
      wearEntries,
      dislikes,
      itemDislikes: learned.items,
      items,
      now,
    }),
    now,
  };
}

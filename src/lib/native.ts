import { Capacitor } from "@capacitor/core";

/** True inside the Capacitor native shell (iOS app); always false on the web. */
export function isNativeApp(): boolean {
  return Capacitor.isNativePlatform();
}

/**
 * Gmail receipt import is hidden in the native iOS app for the first App Store
 * submission (Gmail sign-in isn't ready there yet). The web app keeps it.
 * To re-enable on iOS later, return `true` here (and see inbox.tsx / README notes).
 */
export const GMAIL_ENABLED_ON_NATIVE = false;

export function isGmailEnabled(): boolean {
  return !isNativeApp() || GMAIL_ENABLED_ON_NATIVE;
}

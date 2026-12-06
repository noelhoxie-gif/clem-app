import { SITE_NAME, SITE_URL } from "./site";

/**
 * schema.org description of the app, emitted as JSON-LD in <head> on every page.
 * Gives Google's OAuth brand verification a machine-readable app name and
 * purpose that match the consent screen configuration.
 */
export const APP_JSON_LD = JSON.stringify({
  "@context": "https://schema.org",
  "@type": "SoftwareApplication",
  name: SITE_NAME,
  applicationCategory: "LifestyleApplication",
  operatingSystem: "Web, iOS, Android",
  url: SITE_URL,
  description:
    "Clem is a digital closet app: organize the clothes you own, plan outfits, and optionally import clothing purchases from Gmail with read-only access.",
  privacyPolicy: `${SITE_URL}/privacy`,
});

/** Primary public site URL (apex). Used for OAuth, privacy policy, and canonical links. */
export const SITE_URL = "https://clemcloset.online";

/**
 * App name exactly as configured on the Google OAuth consent screen. Google's brand
 * verification string-matches this against the home page, so title, og:site_name,
 * and JSON-LD name must all carry this value verbatim — no tagline, no separator,
 * no suffix. The brand line in the hero must also render it verbatim on screen,
 * which rules out a text-transform that would display it as "CLEM".
 */
export const SITE_NAME = "Clem";

/** Public contact for privacy and support questions. Shown on the privacy page and App Store listing. */
export const SUPPORT_EMAIL = "noel.hoxie@gmail.com";

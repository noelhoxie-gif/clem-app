import { SITE_NAME } from "@/lib/site";

interface Props {
  /** Tailwind size/color overrides. Font family, weight, and tracking come from the base. */
  className?: string;
}

/**
 * The brand wordmark, rendered as live text rather than a raster.
 *
 * Google's OAuth brand verification reads the app name out of the served HTML,
 * and reports from other developers hitting the same "app name does not match
 * your home page" finding point at the page header specifically: an image or
 * CSS-drawn mark leaves the header with no text content for the check to read.
 * Rendering SITE_NAME here keeps the displayed mark character-for-character
 * identical to the consent-screen app name, in the same case, with no
 * text-transform and no surrounding whitespace.
 */
export function Wordmark({ className = "text-[26px]" }: Props) {
  return (
    <span
      className={`inline-block font-serif font-medium leading-none tracking-[0.06em] text-ink ${className}`}
    >{SITE_NAME}</span>
  );
}

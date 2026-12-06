import { createFileRoute } from "@tanstack/react-router";

/**
 * Build-time target for the SPA shell (see `spa.maskPath` in vite.config.ts).
 * The prerenderer fetches this path with the shell header, so only the root
 * route renders and the result becomes shell.html — the document Vercel serves
 * for any path that isn't prerendered. Keeping it off "/" is what lets the
 * homepage be prerendered with real, crawlable content.
 */
export const Route = createFileRoute("/shell")({
  head: () => ({ meta: [{ name: "robots", content: "noindex" }] }),
  component: () => null,
});

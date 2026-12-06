// @lovable.dev/vite-tanstack-config already includes the following — do NOT add them manually
// or the app will break with duplicate plugins:
//   - tanstackStart, viteReact, tailwindcss, tsConfigPaths, nitro (build-only using cloudflare as a default target),
//     componentTagger (dev-only), VITE_* env injection, @ path alias, React/TanStack dedupe,
//     error logger plugins, and sandbox detection (port/host/strictPort).
// You can pass additional config via defineConfig({ vite: { ... }, etc... }) if needed.
import { loadEnv, type ConfigEnv } from "vite";
import { defineConfig } from "@lovable.dev/vite-tanstack-config";

// `vite build --mode capacitor` (npm run build:mobile) produces the native app bundle.
const CAPACITOR_MODE = "capacitor";
// Backend the native app calls for /api/* when VITE_SERVER_BASE_URL isn't set.
const NATIVE_DEFAULT_SERVER_BASE_URL = "https://clemcloset.online";

// Web (Vercel) output.
const webPrerender = {
  // SPA build — packages client assets into dist/client.
  // The shell is generated from /_shell instead of / and written to shell.html,
  // which frees "/" to be prerendered as a real page (index.html). Without this
  // the shell overwrites index.html and the homepage ships as an empty document,
  // so crawlers that don't run JS — including Google's OAuth brand verification
  // — see no content. Vercel rewrites unmatched paths to shell.html.
  spa: {
    enabled: true,
    maskPath: "/shell",
    prerender: {
      crawlLinks: false,
      outputPath: "shell.html",
    },
  },
  // Prerender the public pages to real static HTML. "/" seeds the crawl, which
  // picks up /privacy and /login from the marketing page's links.
  pages: [{ path: "/", prerender: { enabled: true, crawlLinks: true } }],
};

// Native (Capacitor) output. Capacitor boots dist/client/index.html and serves it
// for every route, so index.html must be the empty SPA shell that starts the
// router — not the prerendered marketing page, whose markup is locked to "/".
const nativePrerender = {
  spa: {
    enabled: true,
    prerender: {
      crawlLinks: false,
      outputPath: "index.html",
    },
  },
};

export default (env: ConfigEnv) => {
  const isNative = env.mode === CAPACITOR_MODE;

  return defineConfig({
    tanstackStart: {
      // Redirect TanStack Start's bundled server entry to src/server.ts (our SSR error wrapper).
      // nitro/vite builds from this
      server: { entry: "server" },
      ...(isNative ? nativePrerender : webPrerender),
    },
    vite: {
      build: {
        outDir: "dist",
      },
      ...(isNative
        ? {
            define: {
              "import.meta.env.VITE_SERVER_BASE_URL": JSON.stringify(
                loadEnv(env.mode, ".", "VITE_").VITE_SERVER_BASE_URL ||
                  NATIVE_DEFAULT_SERVER_BASE_URL,
              ),
            },
          }
        : {}),
      server: {
        cors: {
          origin: "*",
          credentials: true,
          methods: ["GET", "POST", "PUT", "DELETE", "PATCH", "OPTIONS"],
          allowedHeaders: ["Content-Type"],
        },
      },
    },
  })(env);
};

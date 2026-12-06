# Clem — Mobile (Capacitor)

Clem is packaged for iOS and Android using [Capacitor](https://capacitorjs.com/). The app builds as a **SPA** (single-page app) and runs in a native WebView. Closet data lives in `localStorage` on-device; server APIs (e.g. color analysis) call the `api/*` functions on the Vercel deployment at https://clemcloset.online.

## Prerequisites

- Node.js 20+
- **iOS:** Xcode + CocoaPods (macOS only)
- **Android:** Android Studio + SDK

## First-time setup

```bash
cd clem
npm install

# Point native API calls at your deployed Clem backend
cp .env.example .env
# Edit .env — set VITE_SERVER_BASE_URL to the production site:
# VITE_SERVER_BASE_URL=https://clemcloset.online
# (npm run build:mobile falls back to https://clemcloset.online if it's empty.)

# Add native platforms (once)
npx cap add ios
npx cap add android
```

### iOS notes (verified with Capacitor 7.6 + Xcode 27)

- Capacitor 7's CLI only supports **CocoaPods** (`--packagemanager SPM` arrived in Capacitor 8). Install it with `brew install cocoapods` before `npx cap add ios`.
- Open **`ios/App/App.xcworkspace`** (not `App.xcodeproj`) in Xcode.
- Xcode 27 no longer supports an iOS 14 deployment target, so `ios/App/Podfile` and the Xcode project use **15.0**, and the Podfile `post_install` forces pods to 15.0. `cap sync` does not overwrite the Podfile, but recreating `ios/` from scratch would need this redone.
- If `xcodebuild` says it needs Xcode, run `sudo xcode-select -s /Applications/Xcode.app/Contents/Developer` once.
- `ios/` is gitignored, so the `Info.plist` usage strings and icon live only on this machine; re-apply them if you regenerate the folder.

## Build and run

```bash
# Build SPA + sync web assets into native projects
npm run cap:build

# Open in Xcode or Android Studio
npm run cap:open:ios
npm run cap:open:android

# Or build and run on a simulator/device
npm run cap:run:ios
npm run cap:run:android
```

## Native build mode (`--mode capacitor`)

The web and native builds write different `dist/client/index.html` files, so always build the app bundle with:

```bash
npm run build:mobile   # = vite build --mode capacitor
```

`npm run cap:build` / `cap:run:ios` already call it. Never feed plain `npm run build` output to Capacitor.

| | `npm run build` (web / Vercel) | `npm run build:mobile` (Capacitor) |
|---|---|---|
| `index.html` | Prerendered marketing page (Google brand verification) | Empty SPA shell that boots the router |
| `shell.html`, `privacy/`, `login/` | Prerendered; Vercel rewrites unknown paths to `shell.html` | Not generated (the app routes client-side) |
| `VITE_SERVER_BASE_URL` | Unused (relative `/api/*`) | From `.env` / `.env.capacitor`, default `https://clemcloset.online` |

On native, `/` never shows the marketing page: signed-out users go to `/login`, signed-in users get the closet (with the tutorial/onboarding gates in `__root.tsx` unchanged). Both builds write to `dist/`, so run `npm run build` again afterwards if you also need the web output locally.

## Development workflow

| Command | Purpose |
|---------|---------|
| `npm run dev` | Web dev server (browser) |
| `npm run serve:backend` | Dev server on LAN (`--host`) for device testing |
| `npm run build:mobile` | Native SPA build (`--mode capacitor`) → `dist/client` |
| `npm run cap:sync` | Copy `dist/client` into `ios/` and `android/` |

For live reload on a physical device during development, run `npm run serve:backend`, note your machine's LAN IP, and temporarily set `server.url` in `capacitor.config.ts` to `http://<your-ip>:5173` (remove before App Store builds).

## Architecture notes

- **SPA mode** is enabled in `vite.config.ts` (`tanstackStart.spa`) so Capacitor gets static assets in `dist/client`.
- **API routes** (`/api/color-analysis`) do not run inside the native shell. On device, `getApiUrl()` in `src/lib/api-base.ts` prefixes paths with `VITE_SERVER_BASE_URL`, and throws with a console error if it is missing. Every client `/api/*` call goes through it.
- **Server functions** live in `api/*.ts` (Vercel): `wishlist`, `replicate-image`, `color-analysis`, `delete-account`, `image-edit` (Gemini photo edits; requires a signed-in user's Supabase access token). They must be deployed to Vercel before the native app can use them. `src/routes/api/color-analysis.ts` is the same endpoint for `vite dev` only; the static Vercel deploy doesn't run TanStack server routes.
- **CORS:** each `api/*.ts` answers `OPTIONS` and allows `capacitor://localhost`, `ionic://localhost`, `https://localhost` (Android), `https://clemcloset.online`, and `http://localhost[:port]`.
- **CapacitorHttp** is enabled to route fetch through native HTTP and avoid CORS issues on device.
- Most features (closet, outfits, wishlist) work offline via `localStorage` — no backend required.

## Gmail on iOS

Google blocks OAuth inside WKWebView (`disallowed_useragent`), so the native app does not use Google Identity Services. On native, `connectGmail()` in `src/lib/vesti/gmail-sync.ts` dynamically loads `src/lib/vesti/gmail-native-auth.ts`, which runs the OAuth 2.0 authorization-code flow with PKCE in the system browser. The web flow is unchanged.

- **Client:** Google OAuth client of type **iOS** (bundle ID `app.clem.closet`) → `VITE_GOOGLE_IOS_CLIENT_ID` in `.env` (baked in at build time).
- **Redirect:** the reversed client ID, derived in code: `com.googleusercontent.apps.<ID_PREFIX>:/oauth2redirect`. The app must register that scheme in `Info.plist` (below).
- **Flow:** `@capacitor/browser` opens Google's consent page (SFSafariViewController) with scope `gmail.readonly` only, S256 challenge and random `state` → `@capacitor/app` `appUrlOpen` receives the redirect → `state` checked → code exchanged at `oauth2.googleapis.com/token` (no client secret; iOS clients are public) via CapacitorHttp.
- **Tokens:** access token + expiry in `localStorage` (`clem.gmail.token`, same as web). Refresh token in the iOS Keychain via `capacitor-secure-storage-plugin`; used silently when the access token expires or Gmail returns 401. Interactive sign-in only when refresh fails (`invalid_grant`).
- **Disconnect:** revokes the refresh token at `oauth2.googleapis.com/revoke`, deletes it from the Keychain, clears the access token.
- **Testing users:** until Google finishes brand + restricted-scope (CASA) verification, only accounts listed under the consent screen's **Test users** can sign in.

After `npx cap add ios`, add the URL scheme to `ios/App/App/Info.plist` (replace the placeholder with the reversed iOS client ID):

```xml
<key>CFBundleURLTypes</key>
<array>
  <dict>
    <key>CFBundleURLName</key>
    <string>google-oauth</string>
    <key>CFBundleURLSchemes</key>
    <array>
      <string>com.googleusercontent.apps.YOUR_IOS_CLIENT_ID_PREFIX</string>
    </array>
  </dict>
</array>
```

If `CFBundleURLTypes` already exists, add the `<dict>` to the existing array. Then `npm run cap:build` (re-run after any `.env` change).

## App Store checklist

1. Set `VITE_SERVER_BASE_URL` to production URL before `npm run cap:build`
2. Remove any `server.url` override from `capacitor.config.ts`
3. Configure app icons and splash screens in Xcode / Android Studio
4. Update `appId` in `capacitor.config.ts` if needed (currently `app.clem.closet`)
5. Deploy the `api/*` functions to Vercel and set `SUPABASE_SERVICE_ROLE_KEY`, `GEMINI_API_KEY` and `GROQ_API_KEY` (server-only, never `VITE_`-prefixed: `api/ai.ts` proxies all Gemini and Groq calls for signed-in users, and color analysis and image edits read the Gemini key too; image edits need a billed Gemini project; optional `GEMINI_IMAGE_MODEL`), `REPLICATE_API_KEY`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` there (delete any `VITE_GEMINI_API_KEY` / `VITE_GROQ_API_KEY` from Vercel; they would be bundled into the app)
6. Test **Profile → Delete account** (Guideline 5.1.1(v)) on a throwaway account against production
7. Add `Info.plist` usage strings for what the app requests: `NSCameraUsageDescription` (photo capture, barcode scan), `NSPhotoLibraryUsageDescription` (choosing photos), `NSLocationWhenInUseUsageDescription` (local weather for outfit suggestions)
8. Fill in App Store Connect privacy "nutrition labels" to match the privacy policy's third-party list

## References

- [TanStack Start + Capacitor guide](https://dev.to/aaronksaunders/tanstack-start-to-mobile-building-robust-apps-with-capacitor-24ae)
- [Capacitor docs](https://capacitorjs.com/docs)

## Native iOS tweaks (App Store readiness)

`ios/` is generated and gitignored, so Clem's native changes are scripted. After `npx cap add ios`
(or any time the native project is regenerated), run:

```bash
./scripts/ios-native-setup.sh
```

It sets `UIRequiredDeviceCapabilities` to `arm64`, targets iPhone only, replaces Capacitor's stock
splash with the branded one (`scripts/make-ios-splash.swift`), and adds
`scripts/ios-resources/PrivacyInfo.xcprivacy` to the App target. If you add an SDK or start collecting
a new kind of data, update that manifest and the App Store privacy answers together.

AI consent: nothing is sent to Gemini, Groq or Replicate until the user agrees in the in-app dialog
(`src/lib/vesti/ai-consent.ts`). Any new AI call must go through `geminiFetch`, `groqFetch` or
`authedFetch(path, init, { aiConsent: true })`.

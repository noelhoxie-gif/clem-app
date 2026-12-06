import { createFileRoute, Link } from "@tanstack/react-router";
import { Wordmark } from "@/components/vesti/Wordmark";
import { SITE_URL, SUPPORT_EMAIL } from "@/lib/site";

export const Route = createFileRoute("/privacy")({
  head: () => ({
    meta: [
      { title: "Privacy Policy — Clem" },
      {
        name: "description",
        content:
          "How Clem uses Google account data, Gmail read-only access, AI providers, trip planning, virtual try-on and app usage.",
      },
      { property: "og:title", content: "Privacy Policy — Clem" },
      { property: "og:url", content: `${SITE_URL}/privacy` },
    ],
    links: [{ rel: "canonical", href: `${SITE_URL}/privacy` }],
  }),
  component: PrivacyPage,
});

function PrivacyPage() {
  return (
    <div className="min-h-screen bg-cream text-ink">
      <header className="px-8 pt-[max(env(safe-area-inset-top),2rem)] pb-6 border-b border-taupe/50 flex items-center justify-between gap-4">
        <Link to="/" className="block leading-none">
          <Wordmark className="text-[26px]" />
        </Link>
        <Link
          to="/login"
          className="text-[10px] uppercase tracking-[0.22em] text-ink/70 hover:text-ink transition"
        >
          Sign in
        </Link>
      </header>

      <article className="mx-auto max-w-2xl px-8 py-14 pb-24">
        <p className="text-[10px] uppercase tracking-[0.32em] text-mint mb-4">Legal</p>
        <h1 className="font-serif text-[40px] leading-[1.05] tracking-[0.06em] uppercase text-ink">
          Privacy Policy
        </h1>
        <p className="mt-4 text-xs tracking-wide text-ink/55">
          Last updated: December 6, 2026 · Effective for Clem at{" "}
          <a
            href={SITE_URL}
            className="underline underline-offset-2 decoration-ink/30 hover:text-ink"
          >
            clemcloset.online
          </a>
        </p>

        <div className="mt-12 space-y-10 text-sm leading-relaxed tracking-wide text-ink/80">
          <section>
            <h2 className="font-serif text-xl tracking-[0.04em] uppercase text-ink mb-3">
              Who we are
            </h2>
            <p>
              Clem (“we”, “us”) is a digital closet app. This policy explains how we handle account
              data, app usage, and Google user data when you use features such as Gmail receipt import,
              trip planning and virtual try-on.
            </p>
          </section>

          <section>
            <h2 className="font-serif text-xl tracking-[0.04em] uppercase text-ink mb-3">
              Account information
            </h2>
            <p>
              When you create a Clem account we store your email and profile details you provide
              (for example first and last name) via our authentication provider (Supabase). Closet
              items, folders, wishlist entries, and related preferences you save may be stored in
              your browser (localStorage) and synced to our Supabase database so they persist across
              devices when you are signed in. When you sign out, Clem removes your try-on photo, your
              try-on consent and your profile from that device.
            </p>
          </section>

          <section>
            <h2 className="font-serif text-xl tracking-[0.04em] uppercase text-ink mb-3">
              App usage
            </h2>
            <p>
              Clem records when the app is opened, when you become active or idle, when it goes to the
              background, and when you sign out. Each record has a random session ID, a timestamp and the
              platform (web or iOS). We use this only to understand how long people actively use Clem. It
              is stored in our Supabase database and linked to your account. It does not include the
              screens you visit or anything you type, and we do not sell it, use it for advertising, or
              share it with other companies.
            </p>
          </section>

          <section>
            <h2 className="font-serif text-xl tracking-[0.04em] uppercase text-ink mb-3">
              Trips and itineraries
            </h2>
            <p className="mb-3">
              When you plan a trip, you can paste your itinerary as text, or add a screenshot or PDF of
              it. Clem sends that content through our server to Google Gemini to read the dates, places
              and plans. The destination of each trip is sent to Open-Meteo to look up the weather.
            </p>
            <p>
              Itinerary plans are kept on your device only. Trips, and the looks you save to them, are
              saved to your account so they sync across your devices.
            </p>
          </section>

          <section>
            <h2 className="font-serif text-xl tracking-[0.04em] uppercase text-ink mb-3">
              Virtual try-on
            </h2>
            <p className="mb-3">
              Try-on uses a photo of you that you choose to add. The photo is kept only on your device.
              It is not uploaded to our database or storage. Each time you render a look, your photo and
              the pieces in that look are sent through our server to Google Gemini to create the image.
              Rendered images are not stored on our servers.
            </p>
            <p>
              You give separate consent before the first render. You can remove your photo and withdraw
              consent at any time from your Profile.
            </p>
          </section>

          <section>
            <h2 className="font-serif text-xl tracking-[0.04em] uppercase text-ink mb-3">
              AI features and your choice
            </h2>
            <p>
              Before Clem sends your content to an AI service for the first time, it asks you to agree on
              your device. You can turn AI features off in Profile → AI features at any time. While they
              are off, nothing is sent to AI services.
            </p>
          </section>

          <section>
            <h2 className="font-serif text-xl tracking-[0.04em] uppercase text-ink mb-3">
              Google / Gmail access
            </h2>
            <p className="mb-3">
              If you choose <strong className="font-medium text-ink">Connect Gmail</strong> (Sign in
              with Google), Clem requests only the restricted scope{" "}
              <code className="text-[12px] text-ink bg-sand/80 px-1.5 py-0.5">
                gmail.readonly
              </code>
              . We use this read-only access solely to search for and read shopping / fashion-brand
              emails that may contain clothing purchase or return receipts, so we can suggest items
              for your closet.
            </p>
            <ul className="list-disc pl-5 space-y-2">
              <li>
                We do <strong className="font-medium text-ink">not</strong> send email, delete
                messages, or modify your mailbox.
              </li>
              <li>
                We do <strong className="font-medium text-ink">not</strong> use Gmail data for
                advertising, selling personal data, or unrelated profiling.
              </li>
              <li>
                Short-lived Google OAuth access tokens (and your Gmail address for display) are
                stored in your browser’s <code className="text-[12px]">localStorage</code> under a
                Clem key so you can sync again until the token expires or you disconnect.
              </li>
              <li>
                In the Clem iOS app, Google also issues a longer-lived refresh token so Clem can
                renew access without asking you to sign in again. It is stored in the iOS Keychain on
                your device (never on our servers) until you disconnect Gmail. If you delete the app
                without disconnecting, iOS may keep the Keychain item; a reinstalled copy of Clem
                deletes it instead of reusing it, and you can revoke access at any time in your
                Google Account.
              </li>
            </ul>
          </section>

          <section>
            <h2 className="font-serif text-xl tracking-[0.04em] uppercase text-ink mb-3">
              How receipt import works
            </h2>
            <p className="mb-3">
              After you connect, Clem fetches candidate emails (subject, from, snippet, and a
              truncated body excerpt) in your browser, then sends that email text to AI providers
              (currently Groq and/or Google Gemini, depending on configuration) to decide whether
              the message is a clothing receipt and to extract fields such as item name, brand,
              color, category, season, and price.
            </p>
            <p className="mb-3">
              Parsed clothing items you approve may be saved to your closet in Clem (localStorage and,
              when signed in, Supabase). You review pending receipts in the Inbox before they become
              wardrobe pieces.
            </p>
            <p>
              Email content is processed for this extraction purpose under Google’s Limited Use
              requirements for restricted Gmail scopes. We do not sell Gmail data, use it for ads,
              or use it to train generalized AI / ML models. Third-party AI providers process the
              text we send for extraction only under their respective terms; we do not use your
              Gmail content to train Clem’s own models.
            </p>
          </section>

          <section>
            <h2 className="font-serif text-xl tracking-[0.04em] uppercase text-ink mb-3">
              Google Limited Use disclosure
            </h2>
            <p>
              Clem’s use and transfer of information received from Google APIs to any other app
              will adhere to the{" "}
              <a
                href="https://developers.google.com/terms/api-services-user-data-policy"
                target="_blank"
                rel="noopener noreferrer"
                className="underline underline-offset-2 decoration-ink/40 hover:text-ink"
              >
                Google API Services User Data Policy
              </a>
              , including the Limited Use requirements.
            </p>
          </section>

          <section>
            <h2 className="font-serif text-xl tracking-[0.04em] uppercase text-ink mb-3">
              Disconnecting Google / Gmail
            </h2>
            <p className="mb-3">You can revoke Clem’s access at any time:</p>
            <ol className="list-decimal pl-5 space-y-2">
              <li>
                In Clem, open <strong className="font-medium text-ink">Inbox</strong> and tap{" "}
                <strong className="font-medium text-ink">Disconnect Gmail</strong>. This clears the
                stored token in your browser and attempts to revoke it with Google. In the iOS app
                it also deletes the refresh token from the Keychain.
              </li>
              <li>
                Or visit{" "}
                <a
                  href="https://myaccount.google.com/permissions"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="underline underline-offset-2 decoration-ink/40 hover:text-ink"
                >
                  Google Account → Third-party access
                </a>{" "}
                and remove Clem / the Clem Google Cloud OAuth client.
              </li>
            </ol>
            <p className="mt-3">
              Disconnecting stops further Gmail reads. Closet items you already saved remain in your
              Clem account until you delete them.
            </p>
          </section>

          <section>
            <h2 className="font-serif text-xl tracking-[0.04em] uppercase text-ink mb-3">
              Data retention
            </h2>
            <p>
              Gmail OAuth tokens are short-lived and removed on expiry, disconnect, or when you
              clear site data. In the iOS app, the Gmail refresh token stays in the Keychain until
              you disconnect Gmail, or until Clem finds it was revoked. Closet and account data remain until you
              delete items or delete your account. App usage records remain while your account exists
              and are deleted with it. Itinerary plans stay on your device until you delete them or
              clear site data.
            </p>
          </section>

          <section>
            <h2 className="font-serif text-xl tracking-[0.04em] uppercase text-ink mb-3">
              Deleting your account
            </h2>
            <p className="mb-3">
              You can delete your Clem account yourself at any time, on the web or in the app: open{" "}
              <strong className="font-medium text-ink">Profile</strong>, scroll to House-keeping, tap{" "}
              <strong className="font-medium text-ink">Delete account</strong>, and confirm.
            </p>
            <p className="mb-3">
              Deletion is immediate and permanent. It removes your closet items and the photos you
              uploaded, your folders and trips, your wishlist, your style profile, your app usage
              records, and your sign-in (email and password) from our Supabase database and storage. It
              cannot be undone.
            </p>
            <p>
              Clem also clears its data from the device you delete from, including your try-on photo,
              and disconnects Gmail there. Data Clem keeps only on your devices (for example wear
              history, itinerary plans and pending receipts) is not on our servers; clearing site data
              or deleting the app removes it from other devices.
            </p>
          </section>

          <section>
            <h2 className="font-serif text-xl tracking-[0.04em] uppercase text-ink mb-3">
              Third-party services
            </h2>
            <p className="mb-3">
              Clem sends data to the following services only to provide the feature you are using:
            </p>
            <ul className="list-disc pl-5 space-y-2">
              <li>
                <strong className="font-medium text-ink">Supabase</strong>: account sign-in, the
                database that stores your closet, trips and app usage records, and storage for the
                photos you upload.
              </li>
              <li>
                <strong className="font-medium text-ink">Google Gemini</strong>: identifies clothing
                in photos you add, suggests outfits from your closet, finds products for your
                wishlist, parses receipt emails, reads trip itineraries (text, screenshots and PDFs),
                and renders virtual try-on looks from your photo and the pieces in the look. When you
                choose a photo edit (background removal, flat lay or smart edit), the clothing photo is
                sent to Google Gemini to create the edited image. For the optional color analysis, it
                also analyzes the face photo you choose to upload, sent once for that single request.
              </li>
              <li>
                <strong className="font-medium text-ink">Groq</strong>: parses receipt emails.
              </li>
              <li>
                <strong className="font-medium text-ink">Replicate</strong> (running xAI’s Grok image
                model): restyles clothing photos when you use AI studio photos.
              </li>
              <li>
                <strong className="font-medium text-ink">Microlink</strong>: reads product page
                previews (title, image, brand) for links you paste. If no preview image is found, our
                server reads the page itself to look for one; the page is not stored.
              </li>
              <li>
                <strong className="font-medium text-ink">Open-Meteo</strong>: provides weather for
                outfit suggestions and trip plans. Your device's coordinates (when you allow location
                access) or the city you enter, and the destination of a trip, are sent to Open-Meteo to
                get the weather. They are not saved to your Clem account.
              </li>
            </ul>
          </section>

          <section>
            <h2 className="font-serif text-xl tracking-[0.04em] uppercase text-ink mb-3">
              Contact
            </h2>
            <p>
              Questions about privacy or your data: email {SUPPORT_EMAIL}. You can also delete your
              account and all of its data at any time from the app.
            </p>
          </section>
        </div>

        <p className="mt-14 text-[10px] uppercase tracking-[0.22em] text-ink/45">
          <Link to="/" className="hover:text-ink transition">
            ← Back to Clem
          </Link>
        </p>
      </article>
    </div>
  );
}

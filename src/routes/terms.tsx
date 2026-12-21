import { createFileRoute, Link } from "@tanstack/react-router";
import { Wordmark } from "@/components/vesti/Wordmark";
import { SITE_URL, SUPPORT_EMAIL } from "@/lib/site";

export const Route = createFileRoute("/terms")({
  head: () => ({
    meta: [
      { title: "Terms of Use — Clem" },
      {
        name: "description",
        content: "Terms of Use for Clem, the digital closet app, including the Clem membership and free trial.",
      },
      { property: "og:title", content: "Terms of Use — Clem" },
      { property: "og:url", content: `${SITE_URL}/terms` },
    ],
    links: [{ rel: "canonical", href: `${SITE_URL}/terms` }],
  }),
  component: TermsPage,
});

function TermsPage() {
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
          Terms of Use
        </h1>
        <p className="mt-4 text-xs tracking-wide text-ink/55">
          Last updated: December 20, 2026 · Clem at{" "}
          <a href={SITE_URL} className="underline underline-offset-2 decoration-ink/30 hover:text-ink">
            clemcloset.online
          </a>{" "}
          and the Clem iOS app
        </p>

        <div className="mt-12 space-y-10 text-sm leading-relaxed tracking-wide text-ink/80">
          <section>
            <h2 className="font-serif text-xl tracking-[0.04em] uppercase text-ink mb-3">Agreement</h2>
            <p>
              These Terms of Use govern your use of Clem, a digital closet app available on the web and as an
              iOS app. By creating an account or using Clem, you agree to these terms and to our{" "}
              <Link to="/privacy" className="underline underline-offset-2 decoration-ink/40 hover:text-ink">
                Privacy Policy
              </Link>
              . If you don't agree, don't use Clem.
            </p>
          </section>

          <section>
            <h2 className="font-serif text-xl tracking-[0.04em] uppercase text-ink mb-3">Your account</h2>
            <p>
              You must provide accurate information when you sign up and keep your sign-in details secure. You're
              responsible for activity under your account. You can delete your account at any time from the app.
            </p>
          </section>

          <section>
            <h2 className="font-serif text-xl tracking-[0.04em] uppercase text-ink mb-3">Free trial</h2>
            <p>
              New accounts get 7 days of free access, starting when the account is created. No payment method is
              required to start the trial. When the trial ends, continued access requires a Clem membership.
            </p>
          </section>

          <section>
            <h2 className="font-serif text-xl tracking-[0.04em] uppercase text-ink mb-3">Clem membership</h2>
            <ul className="list-disc pl-5 space-y-2">
              <li>
                The Clem membership costs <strong className="font-medium text-ink">$9.99 per month</strong>, or the
                price shown in the app at the time of purchase.
              </li>
              <li>
                Payment is charged to your Apple ID account when you confirm the purchase. The subscription
                renews automatically each month unless you cancel at least 24 hours before the end of the current
                period. Your account is charged for renewal within 24 hours before the period ends.
              </li>
              <li>
                Manage or cancel your subscription in the App Store app: tap your name, then Subscriptions. Deleting
                the app doesn't cancel the subscription.
              </li>
              <li>
                Refunds are handled by Apple under its refund policy. You can request one at{" "}
                <a
                  href="https://reportaproblem.apple.com"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="underline underline-offset-2 decoration-ink/40 hover:text-ink"
                >
                  reportaproblem.apple.com
                </a>
                .
              </li>
              <li>
                If you subscribe through the App Store, Apple's{" "}
                <a
                  href="https://www.apple.com/legal/internet-services/itunes/dev/stdeula/"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="underline underline-offset-2 decoration-ink/40 hover:text-ink"
                >
                  Licensed Application End User License Agreement
                </a>{" "}
                also applies to the iOS app.
              </li>
            </ul>
          </section>

          <section>
            <h2 className="font-serif text-xl tracking-[0.04em] uppercase text-ink mb-3">Your content</h2>
            <p>
              You keep ownership of the photos and information you add to Clem. You give us the permission we need
              to store and display that content and to process it with the AI features you choose to use. You
              confirm you have the right to upload anything you add, including photos of other people.
            </p>
          </section>

          <section>
            <h2 className="font-serif text-xl tracking-[0.04em] uppercase text-ink mb-3">Acceptable use</h2>
            <p>
              Don't use Clem to break the law, upload content you don't have rights to, interfere with the service,
              or try to access other people's accounts or data.
            </p>
          </section>

          <section>
            <h2 className="font-serif text-xl tracking-[0.04em] uppercase text-ink mb-3">AI features</h2>
            <p>
              Some features, such as outfit suggestions, photo tidying, and the try-on preview, use AI and may
              produce results that are inaccurate or imperfect. Check results before you rely on them. Clem's AI
              features only run when you choose them.
            </p>
          </section>

          <section>
            <h2 className="font-serif text-xl tracking-[0.04em] uppercase text-ink mb-3">Third-party services</h2>
            <p>
              Clem uses third-party services, including Google sign-in and the Gmail import feature, Apple's
              App Store, and AI providers. Their own terms also apply when you use them.
            </p>
          </section>

          <section>
            <h2 className="font-serif text-xl tracking-[0.04em] uppercase text-ink mb-3">Disclaimers and liability</h2>
            <p>
              Clem is provided "as is" without warranties of any kind. To the extent the law allows, Clem isn't
              liable for indirect or consequential losses, and its total liability is limited to the amount you paid
              for Clem in the 12 months before the claim.
            </p>
          </section>

          <section>
            <h2 className="font-serif text-xl tracking-[0.04em] uppercase text-ink mb-3">Changes</h2>
            <p>
              We may update these terms. If we make material changes, we'll post the new terms here and update the
              date above. Continued use after a change means you accept the updated terms.
            </p>
          </section>

          <section>
            <h2 className="font-serif text-xl tracking-[0.04em] uppercase text-ink mb-3">Contact</h2>
            <p>
              Questions about these terms: email{" "}
              <a
                href={`mailto:${SUPPORT_EMAIL}`}
                className="underline underline-offset-2 decoration-ink/40 hover:text-ink"
              >
                {SUPPORT_EMAIL}
              </a>
              .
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

import { Link } from "@tanstack/react-router";
import heroImage from "@/assets/item-trench.jpg";
import { Wordmark } from "@/components/vesti/Wordmark";
import { SITE_NAME } from "@/lib/site";

/**
 * Public marketing homepage for logged-out visitors.
 * Required for Google OAuth brand verification (homepage URL on consent screen).
 */
export function MarketingHome() {
  return (
    <div className="min-h-screen bg-cream text-ink">
      {/* Hero — brand + purpose visible without signing in */}
      <section className="relative overflow-hidden">
        <img
          src={heroImage}
          alt=""
          className="absolute inset-0 h-full w-full object-cover animate-[vesti-rise_1.1s_cubic-bezier(0.16,1,0.3,1)_both]"
        />
        <div
          className="absolute inset-0"
          style={{
            background:
              "linear-gradient(180deg, rgba(242,237,230,0.55) 0%, rgba(242,237,230,0.72) 42%, rgba(242,237,230,0.94) 78%, #F2EDE6 100%)",
          }}
        />

        <div className="relative z-10 flex flex-col px-8 pb-14 pt-[max(env(safe-area-inset-top),2.5rem)] min-h-[min(100svh,52rem)]">
          <nav className="flex items-center justify-between">
            <Wordmark className="text-[30px] animate-rise" />
            <Link
              to="/privacy"
              className="text-[10px] uppercase tracking-[0.22em] text-ink/70 hover:text-ink transition"
            >
              Privacy Policy
            </Link>
          </nav>

          <div className="mt-auto max-w-xl pt-16 pb-4">
            {/* Google's OAuth brand verification compares the app name shown on this
                page against the consent screen, so the h1's text content is exactly
                SITE_NAME — no tagline folded in, no text-transform (which would
                display it as "CLEM"), and no stray whitespace. The tagline sits in
                its own element below so it can't dilute the heading. */}
            <h1 className="font-serif text-[clamp(3.25rem,12vw,5.5rem)] leading-[0.92] tracking-[0.01em] text-ink animate-rise">{SITE_NAME}</h1>
            <p className="mt-4 font-serif text-[clamp(1.35rem,3.6vw,1.85rem)] leading-snug tracking-[0.02em] text-ink/90 animate-rise [animation-delay:80ms]">
              Your digital closet
            </p>
            <p className="mt-4 max-w-md text-[15px] leading-relaxed tracking-wide text-ink/80 animate-rise [animation-delay:140ms]">
              Clem helps you digitize the clothes you own, plan outfits, and optionally import clothing purchases from Gmail — using read-only access you start yourself, only when you want receipt help.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3 animate-rise [animation-delay:220ms]">
              <Link
                to="/login"
                className="inline-flex items-center bg-ink px-6 py-3 text-[11px] uppercase tracking-[0.22em] text-cream hover:bg-ink/90 transition"
              >
                Sign in
              </Link>
              <Link
                to="/privacy"
                className="inline-flex items-center border border-ink/30 px-6 py-3 text-[11px] uppercase tracking-[0.22em] text-ink hover:border-ink hover:bg-ink hover:text-cream transition"
              >
                Privacy Policy
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* Purpose — plain language for OAuth reviewers */}
      <section className="border-t border-taupe/50 px-8 py-16">
        {/* Eyebrow labels are uppercased by CSS, so they deliberately avoid the brand
            word — a reviewer comparing names should never see it displayed as "CLEM". */}
        <p className="text-[10px] uppercase tracking-[0.32em] text-mint mb-4">About the app</p>
        <h2 className="font-serif text-[28px] leading-[1.15] tracking-[0.06em] uppercase text-ink max-w-lg">
          A personal wardrobe app
        </h2>
        <p className="mt-5 max-w-lg text-[15px] leading-relaxed tracking-wide text-ink/75">
          Clem is built for people who want a simple digital closet: photograph or add items you already own, organize them, get outfit ideas, and keep purchases from cluttering your inbox workflow. It is not a shopping marketplace and does not sell your Gmail data.
        </p>

        <p className="mt-10 text-[10px] uppercase tracking-[0.32em] text-mint mb-4">
          What you can do
        </p>
        <ul className="max-w-lg space-y-5 text-[15px] text-ink/80 tracking-wide">
          <li className="border-b border-taupe/40 pb-5">
            <span className="font-serif italic text-ink">Digital closet</span>
            <span className="text-ink/50"> — </span>
            Save pieces with photos, categories, seasons, favorites, and trip folders so you know what you own.
          </li>
          <li className="border-b border-taupe/40 pb-5">
            <span className="font-serif italic text-ink">Outfit suggestions</span>
            <span className="text-ink/50"> — </span>
            Build looks from your closet, log what you wear, and get morning outfit ideas from what you already have.
          </li>
          <li className="pb-1">
            <span className="font-serif italic text-ink">Gmail receipt import</span>
            <span className="text-ink/50"> — </span>
            Optionally connect Gmail to find clothing order confirmations and review each item before it joins your closet.
          </li>
        </ul>
      </section>

      {/* Gmail — explicit optional / read-only */}
      <section className="border-t border-taupe/50 px-8 py-16 bg-sand/40">
        <p className="text-[10px] uppercase tracking-[0.32em] text-mint mb-4">Google / Gmail</p>
        <h2 className="font-serif text-[28px] leading-[1.15] tracking-[0.06em] uppercase text-ink max-w-lg">
          Optional Gmail access, read-only
        </h2>
        <p className="mt-5 max-w-lg text-[15px] leading-relaxed tracking-wide text-ink/75">
          Connecting Gmail is optional and only happens when you choose{" "}
          <span className="text-ink">Connect Gmail</span> in the app. Clem requests the single
          read-only scope{" "}
          <code className="text-[12px] text-ink bg-cream px-1.5 py-0.5 break-all">
            gmail.readonly
          </code>{" "}
          to scan for clothing order receipts. Clem does not send email, delete mail, or change your
          inbox. You review every suggested item before it is added, and you can disconnect Gmail at
          any time. See our{" "}
          <Link to="/privacy" className="underline underline-offset-2 decoration-ink/30 hover:text-ink">
            Privacy Policy
          </Link>{" "}
          for full details.
        </p>
      </section>

      <footer className="border-t border-taupe/50 px-8 py-10 flex flex-wrap items-center justify-between gap-4">
        <Wordmark className="text-[20px]" />
        <div className="flex gap-6 text-[10px] uppercase tracking-[0.22em] text-ink/60">
          <Link to="/login" className="hover:text-ink transition">
            Sign in
          </Link>
          <Link to="/privacy" className="hover:text-ink transition">
            Privacy Policy
          </Link>
        </div>
      </footer>
    </div>
  );
}

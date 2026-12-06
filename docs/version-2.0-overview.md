# Clem 2.0: what changed from 1.0

**1.0** is the web closet app as it stood on 25 July 2026 (commit `69d4478`).
**2.0** is the app as of 6 December 2026: an iPhone app with a much smarter styling engine, a trip planner, a try-on pilot, and the privacy and safety work the App Store requires.

In one line: 1.0 was a closet you looked at in a browser. 2.0 is an App Store app that understands how dressy and how warm each piece is, learns your taste, plans what to pack, and asks before it shares anything.

## At a glance

| Area | 1.0 | 2.0 |
| --- | --- | --- |
| Where it runs | Web browser | iPhone app (`app.clem.closet`) plus the web |
| Sign-in | Email and password | Adds a Google sign-in button and native Gmail sign-in on iPhone |
| Looks | Looks by time of day, lookbook, hearted looks | Every piece rated for dressiness and warmth, a style dial, "Not for me" with reasons, a plain-words taste summary |
| Trips | Collections with dates and day/evening slots | Trip planner from text, screenshot or PDF; save a look to one day; rename trips |
| Wishlist | Save a link, move to closet | Link always saves, details filled in automatically, so moving to the closet is complete |
| Try-on | None | Virtual try-on pilot using your own photo |
| Privacy | Basic | Consent before AI use, delete account in the app, privacy page, locked-down data and images |
| Usage insight | None | Engagement logging (how long the app is actively used) |
| Testing | Manual | About 4,200 automated checks across four suites |

## What 1.0 already did

These carry over and are still there:

- Digital closet with photo upload, brand guessing and brand autocomplete.
- Wishlist from product links.
- Looks and the lookbook, with morning picks that use the weather.
- Collections and trips, with daytime and evening slots.
- Receipt import from Gmail into an inbox.
- Wear log, lending, trends, closet score, colour analysis, sharing, tutorial and style-profile onboarding.

## What is new in 2.0

### 1. A real iPhone app
- Packaged with Capacitor and built for the App Store.
- Native Gmail sign-in on iPhone (opens the system browser and returns to the app).
- App icon, splash screen, status bar and Apple's privacy manifest.
- A public home page and privacy page that describe what Clem is and what it does with your data.

### 2. A styling engine that knows how dressy things are
- **Dressiness and warmth for every piece.** Each item gets a rating from casual (1) to formal (5), worked out from its name, with AI reading it when available. Joggers, jeans and Chelsea boots have fixed, correct ratings, and a button-down shirt is treated as smart casual, not formal.
- **No mismatched pairs.** A dressy shirt is no longer paired with casual sneakers.
- **Style dial.** You set how fun or polished your looks should lean.
- **"Not for me" with a reason.** "Too formal" teaches the engine something different from "wrong colours", so one rejected look does not make the pieces themselves unwearable.
- **Learns from you.** Hearts, wears and rejections shape future looks and what it suggests you buy.
- **Taste summary.** Clem describes your taste in plain words. It is worked out from what the engine really uses, so it always matches.
- **Honest answers for occasions.** For something like "October wedding", the quick match only offers pieces that are dressy enough (smart casual or above) and says what is missing.
- **Shopping suggestions respect your profile** (men's, women's or everyone).

### 3. Trips and the itinerary planner
- Paste a trip itinerary as text, a screenshot or a PDF. Clem reads the dates and plans, checks the weather for each day, and picks what to wear.
- It avoids repeating the same pieces too often across a trip.
- Add the plan to a trip, merging with what is already there.
- **Save a look to a specific day** of a trip, as daytime or evening.
- **Rename** a collection or trip after creating it.

### 4. Wishlist improvements
- Every wish gets a category, colour, season and dressiness rating when it is saved, so it becomes a complete closet item later.
- A link now **always saves**, even if the shop blocks reading the page. The name is taken from the link (for example, "Traveler Collection Slim Fit Spread Collar Check Dress Shirt Clearance").
- Duplicate check when adding closet items.

### 5. Virtual try-on (pilot)
- See a look on your own photo. The photo stays on your device, costs one credit per new render, and needs your consent first.

### 6. Privacy, safety and App Store readiness
- **Consent first.** Nothing is sent to AI services (Gemini, Groq, Replicate) until you agree on the device.
- **Delete account** from inside the app, as Apple requires.
- **Server-side AI.** AI and shopping features run through signed-in server endpoints with rate limits and size caps, instead of being called straight from the app.
- **Safe link reading.** The server refuses to fetch private or internal addresses.
- **Locked-down data.** Each user can only read and write their own rows, and closet images are in a private bucket.

### 7. Usage insight
- A new `app_events` table records when the app opens, goes idle, goes to the background, and when you sign out. Views turn that into active time per session and per day. Users can only add their own events and cannot read them back.

## Size of the change

- 151 files changed, about 15,000 lines added.
- The server now has 7 endpoints (`api/`) and the database has 8 migrations.
- About 4,200 automated checks: looks 3,950, try-on 81, itinerary 141, usage events 23.

## Before 2.0 goes to the App Store

- Update the privacy page and the App Store privacy answers for itineraries, try-on photos sent to Google, and usage tracking.
- Run any outstanding database migrations.
- Check on a real phone that backgrounding is detected for usage tracking, and try the itinerary planner and wishlist links off the work network.
- Version is set to **2.0 (build 3)** in the Xcode project. The `ios/` folder is not in git, so this setting is local to this Mac.

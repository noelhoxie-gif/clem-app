# Clem test inbox seed — testclem510@gmail.com

## Clothing receipts (for Gmail capture)

| # | Subject | From | Image |
|---|---------|------|-------|
| 1 | Your Madewell order confirmation · #MW-8842103 | orders@madewell.com | Unsplash denim product photo + schema.org Order |
| 2 | Your J.Crew order is confirmed · #JC-5510288 | orders@jcrew.com | Unsplash sweater photo + schema.org Order |

These match Clem’s `gmail-sync.ts` subject keywords (`confirmation` / `order is confirmed`) and fashion domains used in `gmail.functions.ts`.

## Ordinary emails (inbox diversity)

| # | Subject | From |
|---|---------|------|
| 3 | This week’s Substack: quiet mornings + new reads | digest@substack.com |
| 4 | Lunch Friday? | alex.rivera.demo@gmail.com |
| 5 | Your Spotify Premium receipt | noreply@spotify.com |
| 6 | Security alert: new sign-in on Chrome | no-reply@accounts.google.com |
| 7 | Your United Airlines itinerary — EWR → SFO | united@email.united.com |
| 8 | DoorDash order delivered | no-reply@doordash.com |
| 9 | Welcome to Notion — verify your workspace | team@mail.notion.so |
| 10 | Photos from Saturday | sam.chen.demo@gmail.com |

## Upload

```bash
cd clem
node scripts/seed-testclem-gmail.mjs
```

Sign in as **testclem510@gmail.com** when the browser opens. Requires `gmail.modify` and redirect URI `http://localhost:8080/api/auth/callback` on the OAuth client.

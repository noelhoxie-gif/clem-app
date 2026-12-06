// Reads a travel itinerary into days and events, and rates how dressy each event is.
// Pure logic with no network or storage, so it can be tested on its own: the AI call lives in
// itinerary-ai.ts and the weather lookup in itinerary-weather.ts.

export type DayPart = "day" | "evening";

export interface ItineraryEvent {
  title: string;
  /** 24-hour "HH:MM" when the itinerary gives a time. */
  time?: string;
  venue?: string;
  /** A dress code written in the itinerary, such as "smart casual". */
  dressCode?: string;
  part: DayPart;
  /** How dressy to be, 1 (loungewear) to 5 (formal). */
  formality: number;
  /** Why it was rated that way, shown to the user. */
  reason: string;
  /** Travel and check-in time: it counts toward the day only when nothing else is planned. */
  travel?: boolean;
}

export interface ItineraryDay {
  date: string; // YYYY-MM-DD
  place: string;
  events: ItineraryEvent[];
}

export interface Itinerary {
  name: string;
  days: ItineraryDay[];
}

export const MAX_DAYS = 21;
const MAX_EVENTS_PER_DAY = 8;

// ── Dates ────────────────────────────────────────────────────────────────────

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isIsoDate(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const m = ISO_DATE.exec(value);
  if (!m) return false;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.getUTCFullYear() === Number(m[1]) && d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3]);
}

export function addDays(date: string, n: number): string {
  const m = ISO_DATE.exec(date)!;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + n));
  return d.toISOString().slice(0, 10);
}

export function daysBetween(a: string, b: string): number {
  const ms = (s: string) => {
    const m = ISO_DATE.exec(s)!;
    return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  };
  return Math.round((ms(b) - ms(a)) / 86_400_000);
}

export function isoOf(date: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}`;
}

// ── How dressy is an event ───────────────────────────────────────────────────

interface Rule {
  re: RegExp;
  formality: number;
  reason: string;
  /** Marks travel logistics. */
  travel?: boolean;
}

/** A dress code written in the itinerary beats any guess from the title. */
const DRESS_CODES: Rule[] = [
  { re: /black[\s-]?tie|white[\s-]?tie|formal attire|evening gown|tuxedo/, formality: 5, reason: "Black-tie dress code" },
  { re: /cocktail|dressy|jacket required|dress to impress/, formality: 4.3, reason: "Cocktail dress code" },
  { re: /business formal|\bformal\b/, formality: 4.2, reason: "Formal dress code" },
  { re: /business casual|smart[\s-]?casual|smart/, formality: 3.2, reason: "Smart-casual dress code" },
  { re: /beach|athletic|sporty|activewear|swim/, formality: 1.4, reason: "Active dress code" },
  { re: /casual|informal|relaxed|comfortable|come as you are/, formality: 2.1, reason: "Casual dress code" },
];

// Order matters: the first rule that matches wins.
const EVENT_RULES: Rule[] = [
  { re: /\bgala\b|\bopera\b|\bballet\b|symphony|orchestra|black[\s-]?tie|awards? (dinner|night|ceremony)|wedding ceremony|\bwedding\b(?!.*rehearsal)/, formality: 4.7, reason: "Formal event" },
  { re: /michelin|tasting menu|fine dining|omakase|chef'?s table|rooftop|cocktail|speakeasy|champagne|theat(er|re)|broadway|west end|jazz club|supper club|rehearsal dinner/, formality: 4.2, reason: "Upscale evening" },
  { re: /dinner|supper|reservation at/, formality: 3.8, reason: "Dinner out" },
  { re: /meeting|conference|keynote|presentation|interview|client|summit|workshop|board\b|panel|networking|expo\b/, formality: 3.5, reason: "Work event" },
  { re: /hike|hiking|trek|trail|climb|ski\b|skiing|snowboard|surf|kayak|paddle|cycling|bike|\brun\b|marathon|gym|yoga|swim|snorkel|\bdive\b|diving|beach|\bpool\b|safari|camping|zip[\s-]?line|rafting|sail|golf|tennis|workout|spa\b/, formality: 1.4, reason: "Active outing" },
  { re: /brunch|lunch|breakfast|cafe|café|coffee|bakery|market|tea\b|picnic|food tour|tasting|winery|vineyard|brewery/, formality: 2.6, reason: "Casual meal or stroll" },
  { re: /museum|gallery|exhibit|tour|sightsee|cathedral|church|castle|temple|palace|shopping|walk|stroll|garden|park\b|zoo|aquarium|cruise|monument|landmark|old town|viewpoint|observation/, formality: 2.4, reason: "Sightseeing on foot" },
  { re: /\bbar\b|\bpub\b|\bclub\b|nightlife|drinks|happy hour|lounge|karaoke|concert|\bshow\b|\bgig\b/, formality: 3.6, reason: "Night out" },
  { re: /flight|airport|\btrain\b|transfer|check[\s-]?in|check[\s-]?out|drive|driving|depart|arrive|arrival|shuttle|layover|\bferry\b|\bbus\b|\btaxi\b|\bboard/, formality: 2.2, reason: "Travel day, so comfort first", travel: true },
];

const NIGHT_WORDS = /dinner|supper|cocktail|\bbar\b|\bpub\b|\bclub\b|nightlife|drinks|happy hour|lounge|karaoke|concert|\bshow\b|\bgig\b|theat(er|re)|opera|ballet|symphony|gala|jazz|broadway|west end|night\b|evening|tasting menu|omakase|rehearsal/;

const DEFAULT_FORMALITY = 2.8;

/** Reads "19:30", "7:30 pm", "7pm" and "1930" as minutes after midnight. */
export function minutesOf(time: string | undefined | null): number | null {
  if (!time) return null;
  const m = /^\s*(\d{1,2})(?::?(\d{2}))?\s*([ap])?\.?m?\.?\s*$/i.exec(time);
  if (!m) return null;
  let h = Number(m[1]);
  const min = m[2] ? Number(m[2]) : 0;
  if (m[3]) {
    const pm = m[3].toLowerCase() === "p";
    if (h < 1 || h > 12) return null;
    h = (h % 12) + (pm ? 12 : 0);
  }
  if (h > 23 || min > 59) return null;
  return h * 60 + min;
}

function clean(value: unknown, max = 120): string {
  if (typeof value !== "string") return "";
  const text = value.replace(/\s+/g, " ").trim().slice(0, max);
  // The AI sometimes writes the word instead of a JSON null.
  return /^(null|none|n\/a|undefined|-)$/i.test(text) ? "" : text;
}

/** Rates one event: how dressy it is, whether it is a day or evening event, and why. */
export function rateEvent(input: { title?: string; time?: string; venue?: string; dressCode?: string }): ItineraryEvent {
  const title = clean(input.title) || "Plans";
  const venue = clean(input.venue) || undefined;
  const dressCode = clean(input.dressCode, 60) || undefined;
  const haystack = `${title} ${venue ?? ""}`.toLowerCase();

  let formality = DEFAULT_FORMALITY;
  let reason = "No dress cues, so a relaxed smart look";
  let travel = false;

  const byCode = dressCode ? DRESS_CODES.find((r) => r.re.test(dressCode.toLowerCase())) : undefined;
  if (byCode) {
    formality = byCode.formality;
    reason = byCode.reason;
  } else {
    const rule = EVENT_RULES.find((r) => r.re.test(haystack));
    if (rule) {
      formality = rule.formality;
      reason = rule.reason;
      travel = Boolean(rule.travel);
    }
  }

  // The time decides day or evening; without one, the kind of event does.
  const parsed = clean(input.time, 20);
  const minutes = minutesOf(parsed);
  const part: DayPart = minutes !== null ? (minutes >= 17 * 60 ? "evening" : "day") : NIGHT_WORDS.test(haystack) ? "evening" : "day";
  const time = minutes !== null ? `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}` : undefined;

  return { title, time, venue, dressCode, part, formality, reason, ...(travel ? { travel: true } : {}) };
}

// ── Reading the AI's answer ──────────────────────────────────────────────────

export class ItineraryError extends Error {}

function extractJson(raw: string): unknown {
  let text = raw.trim();
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(text);
  if (fenced) text = fenced[1].trim();
  try {
    return JSON.parse(text);
  } catch {
    const start = text.search(/[[{]/);
    const end = Math.max(text.lastIndexOf("}"), text.lastIndexOf("]"));
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(text.slice(start, end + 1));
      } catch {
        /* fall through */
      }
    }
  }
  throw new ItineraryError("Couldn't read the itinerary. Try a clearer screenshot or paste the text.");
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === "object" && !Array.isArray(v);
}

/**
 * Turns the AI's JSON into a clean itinerary: valid dates in order, one entry per date, gaps filled
 * with the previous place, every event rated. Throws an ItineraryError with a readable message.
 */
export function parseItinerary(raw: string, today: string): Itinerary {
  const data = extractJson(raw);
  const root = Array.isArray(data) ? { days: data } : isRecord(data) ? data : null;
  const rawDays = root && Array.isArray(root.days) ? root.days : null;
  if (!root || !rawDays) throw new ItineraryError("Couldn't find any dated plans in that itinerary.");

  const byDate = new Map<string, ItineraryDay>();
  for (const entry of rawDays) {
    if (!isRecord(entry) || !isIsoDate(entry.date)) continue;
    const date = entry.date;
    const place = clean(entry.place ?? entry.city ?? entry.location, 80);
    const events = (Array.isArray(entry.events) ? entry.events : [])
      .filter(isRecord)
      .slice(0, MAX_EVENTS_PER_DAY)
      .map((e) =>
        rateEvent({
          title: clean(e.title ?? e.name),
          time: clean(e.time, 20),
          venue: clean(e.venue ?? e.location),
          dressCode: clean(e.dressCode ?? e.dress_code),
        }),
      );
    const existing = byDate.get(date);
    if (existing) {
      existing.events = [...existing.events, ...events].slice(0, MAX_EVENTS_PER_DAY);
      if (!existing.place && place) existing.place = place;
    } else {
      byDate.set(date, { date, place, events });
    }
  }

  const dates = [...byDate.keys()].sort();
  if (dates.length === 0) throw new ItineraryError("Couldn't find any dated plans in that itinerary.");
  // Past trips can't be planned, and a date years out is almost always a misread year.
  const last = dates[dates.length - 1];
  if (daysBetween(today, last) < 0) throw new ItineraryError("Every date in that itinerary is in the past.");

  const first = dates.find((d) => daysBetween(today, d) >= 0) ?? dates[0];
  const span = daysBetween(first, last) + 1;
  if (span > MAX_DAYS) throw new ItineraryError(`That trip is longer than ${MAX_DAYS} days. Try a shorter stretch of it.`);

  const days: ItineraryDay[] = [];
  let previousPlace = "";
  for (let i = 0; i < span; i += 1) {
    const date = addDays(first, i);
    const known = byDate.get(date);
    const place = known?.place || previousPlace;
    if (known?.place) previousPlace = known.place;
    days.push({ date, place, events: known?.events ?? [] });
  }
  // A leading day with no place takes the first place the itinerary names.
  const firstPlace = days.find((d) => d.place)?.place ?? "";
  if (!firstPlace) throw new ItineraryError("Couldn't tell where this trip is. Add the city and try again.");
  for (const d of days) if (!d.place) d.place = firstPlace;

  const name = clean(root.name ?? root.title, 60) || `Trip to ${firstPlace.split(",")[0]}`;
  return { name, days };
}

// ── What to wear, per part of the day ────────────────────────────────────────

export interface SlotTarget {
  part: DayPart;
  formality: number;
  events: ItineraryEvent[];
  /** What the look is based on, in words. */
  why: string;
}

const NO_PLANS_DAY = 2.6;
const NO_PLANS_EVENING = 3.2;

/**
 * How dressy a look must be for part of a day: the most formal event in it (you dress for the
 * dressiest thing you will do). Travel counts only when nothing else is planned. With no plans a
 * relaxed default is used, and the reason says so.
 */
export function slotTarget(day: ItineraryDay, part: DayPart): SlotTarget {
  const inPart = day.events.filter((e) => e.part === part);
  const real = inPart.filter((e) => !e.travel);
  const pool = real.length > 0 ? real : inPart;
  if (pool.length === 0) {
    return {
      part,
      formality: part === "day" ? NO_PLANS_DAY : NO_PLANS_EVENING,
      events: [],
      why: part === "day" ? "Nothing planned, so an easy day out" : "Nothing planned, so a relaxed dinner look",
    };
  }
  const top = pool.reduce((a, b) => (b.formality > a.formality ? b : a));
  return { part, formality: top.formality, events: inPart, why: `${top.title}: ${top.reason.toLowerCase()}` };
}

/** The look occasion closest to a formality target. */
export function occasionFor(formality: number): "weekend" | "casual" | "smart" | "work" | "evening" {
  if (formality < 1.85) return "weekend";
  if (formality < 2.6) return "casual";
  if (formality < 3.3) return "smart";
  if (formality < 3.8) return "work";
  return "evening";
}

/** A short label for a formality number. */
export function dressLabel(formality: number): string {
  if (formality < 1.85) return "Active";
  if (formality < 2.6) return "Casual";
  if (formality < 3.3) return "Smart casual";
  if (formality < 4) return "Dressy";
  if (formality < 4.5) return "Cocktail";
  return "Formal";
}

// ── The request to the AI ────────────────────────────────────────────────────

export function itineraryPrompt(today: string, pastedText?: string): string {
  return `You read travel itineraries. Today's date is ${today}.
Extract the trip day by day and return ONLY JSON in exactly this shape:
{"name": "short trip name", "days": [{"date": "YYYY-MM-DD", "place": "City, Country", "events": [{"time": "HH:MM or null", "title": "what is happening", "venue": "venue name or null", "dressCode": "dress code written in the itinerary or null"}]}]}

Rules:
- One entry per calendar day, in date order, with the city the traveller is in that day (use the destination on travel days).
- Dates must be YYYY-MM-DD. If the year is missing, use the next time that date occurs on or after ${today}.
- "time" is 24-hour HH:MM, or null when no time is given.
- "dressCode" only if the itinerary states one (for example "smart casual" or "black tie"); otherwise null.
- Include flights, check-ins, tours, meals, meetings and activities as events. Keep titles under 10 words.
- Never include confirmation numbers, booking references, passenger names, prices, phone numbers or addresses.
- At most ${MAX_DAYS} days and ${MAX_EVENTS_PER_DAY} events per day.
- If there is no itinerary in the input, return {"name": "", "days": []}.${pastedText ? `\n\nItinerary text:\n${pastedText}` : ""}`;
}

// ── Display helpers ──────────────────────────────────────────────────────────

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "Fri, Dec 11". */
export function formatDay(date: string): string {
  const m = ISO_DATE.exec(date);
  if (!m) return date;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return `${WEEKDAYS[d.getUTCDay()]}, ${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`;
}

/** The place the traveller spends the most days in. */
export function primaryPlace(days: Array<{ place: string }>): string {
  const counts = new Map<string, number>();
  for (const d of days) counts.set(d.place, (counts.get(d.place) ?? 0) + 1);
  let best = "";
  let bestCount = 0;
  for (const [place, count] of counts) {
    if (count > bestCount) {
      best = place;
      bestCount = count;
    }
  }
  return best;
}

// ── Building the request and reading the reply ───────────────────────────────

export interface ItineraryFile {
  /** image/jpeg, image/png, image/webp or application/pdf. */
  mime: string;
  /** Base64, without the data: prefix. */
  data: string;
  name: string;
}

/** The AI proxy takes at most four parts: the instructions plus three files. */
export const MAX_FILES = 3;
/** The proxy caps all files together at 4,000,000 base64 characters. */
export const MAX_FILE_CHARS = 3_900_000;
/** The proxy caps a text part at 30,000 characters, and the instructions take about 1,500. */
export const MAX_PASTED_CHARS = 25_000;

export function buildItineraryBody(files: ItineraryFile[], text: string, today: string) {
  const pasted = text.trim();
  if (files.length === 0 && pasted.length < 20) {
    throw new ItineraryError("Add a screenshot, a PDF or some text from your itinerary first.");
  }
  if (files.length > MAX_FILES) throw new ItineraryError(`Add up to ${MAX_FILES} files at a time.`);
  if (files.reduce((sum, f) => sum + f.data.length, 0) > MAX_FILE_CHARS) {
    throw new ItineraryError("Those files are too large together. Try fewer pages, or screenshots instead of a PDF.");
  }
  if (pasted.length > MAX_PASTED_CHARS) throw new ItineraryError("That text is too long. Paste just the days you need.");
  return {
    contents: [
      {
        role: "user",
        parts: [
          { text: itineraryPrompt(today, pasted || undefined) },
          ...files.map((f) => ({ inline_data: { mime_type: f.mime, data: f.data } })),
        ],
      },
    ],
    generationConfig: { temperature: 0.1, maxOutputTokens: 4096, responseMimeType: "application/json" },
  };
}

interface GeminiReply {
  candidates?: Array<{ content?: { parts?: Array<{ text?: string }> }; finishReason?: string }>;
  promptFeedback?: { blockReason?: string };
  error?: { message?: string };
}

/** Reads Gemini's generateContent reply into an itinerary. */
export function itineraryFromReply(reply: unknown, today: string): Itinerary {
  const r = (reply ?? {}) as GeminiReply;
  if (r.error?.message) throw new ItineraryError(r.error.message);
  if (r.promptFeedback?.blockReason) throw new ItineraryError("The itinerary couldn't be read. Try a different screenshot.");
  const candidate = r.candidates?.[0];
  const text = candidate?.content?.parts?.map((p) => p.text ?? "").join("") ?? "";
  if (!text.trim()) throw new ItineraryError("Nothing came back from the itinerary reader. Try again.");
  try {
    return parseItinerary(text, today);
  } catch (err) {
    if (candidate?.finishReason === "MAX_TOKENS") {
      throw new ItineraryError("That itinerary is too long to read at once. Try fewer pages or days.");
    }
    throw err;
  }
}

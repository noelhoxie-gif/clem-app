// Weather for each day of an itinerary, by place. Open-Meteo is free and needs no key.
// Dates in the next 15 days get a real forecast. Later dates get "typical" weather: the average
// for the same dates in the last three years that are in the archive.
import { addDays, daysBetween } from "./itinerary";
import { packForTempC } from "./weather";
import type { Season } from "./store";

export interface DayWeather {
  high: number; // °F
  low: number; // °F
  precip: number; // mm
  source: "forecast" | "typical";
}

type Fetch = typeof fetch;

export const FORECAST_DAYS = 15;
/** The archive trails real time by a few days. */
const ARCHIVE_LAG_DAYS = 7;
const TYPICAL_YEARS = 3;

const cToF = (c: number) => Math.round((c * 9) / 5 + 32);
export const fToC = (f: number) => ((f - 32) * 5) / 9;

interface Geo {
  latitude: number;
  longitude: number;
}

/** "Paris, France" -> the city and, if given, the country to pick the right Paris. */
function splitPlace(place: string): { city: string; hint: string } {
  const [city, ...rest] = place.split(",").map((s) => s.trim());
  return { city: city || place, hint: rest.join(" ").toLowerCase() };
}

export async function geocodePlace(place: string, fetchFn: Fetch): Promise<Geo | null> {
  const { city, hint } = splitPlace(place);
  const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=5&language=en&format=json`;
  const res = await fetchFn(url);
  if (!res.ok) return null;
  const data = (await res.json()) as {
    results?: Array<{ latitude: number; longitude: number; country?: string; admin1?: string }>;
  };
  const results = data.results ?? [];
  if (results.length === 0) return null;
  const match = hint
    ? results.find((r) => `${r.country ?? ""} ${r.admin1 ?? ""}`.toLowerCase().split(/\s+/).some((w) => w && hint.includes(w)) || hint.includes((r.country ?? "").toLowerCase()))
    : undefined;
  const pick = match ?? results[0];
  return { latitude: pick.latitude, longitude: pick.longitude };
}

interface Daily {
  time?: string[];
  temperature_2m_max?: number[];
  temperature_2m_min?: number[];
  precipitation_sum?: number[];
}

const DAILY = "temperature_2m_max,temperature_2m_min,precipitation_sum";

async function fetchDaily(base: string, geo: Geo, start: string, end: string, fetchFn: Fetch): Promise<Daily | null> {
  const url = `${base}?latitude=${geo.latitude}&longitude=${geo.longitude}&daily=${DAILY}&timezone=auto&start_date=${start}&end_date=${end}`;
  const res = await fetchFn(url);
  if (!res.ok) return null;
  const data = (await res.json()) as { daily?: Daily };
  return data.daily ?? null;
}

/** The same calendar date `years` earlier (29 Feb becomes 28 Feb). */
export function shiftYears(date: string, years: number): string {
  const [y, m, d] = date.split("-").map(Number);
  const target = y - years;
  const probe = new Date(Date.UTC(target, m - 1, d));
  if (probe.getUTCMonth() !== m - 1) return `${target}-${String(m).padStart(2, "0")}-28`;
  return `${target}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

function usable(n: unknown): n is number {
  return typeof n === "number" && Number.isFinite(n);
}

/** Forecast for dates inside the window. */
async function forecastFor(geo: Geo, dates: string[], fetchFn: Fetch): Promise<Record<string, DayWeather>> {
  const out: Record<string, DayWeather> = {};
  if (dates.length === 0) return out;
  const daily = await fetchDaily("https://api.open-meteo.com/v1/forecast", geo, dates[0], dates[dates.length - 1], fetchFn);
  if (!daily?.time) return out;
  daily.time.forEach((date, i) => {
    const hi = daily.temperature_2m_max?.[i];
    const lo = daily.temperature_2m_min?.[i];
    if (!usable(hi) || !usable(lo)) return;
    out[date] = { high: cToF(hi), low: cToF(lo), precip: usable(daily.precipitation_sum?.[i]) ? daily.precipitation_sum![i] : 0, source: "forecast" };
  });
  return out;
}

/** Average weather for these dates in earlier years. */
async function typicalFor(geo: Geo, dates: string[], today: string, fetchFn: Fetch): Promise<Record<string, DayWeather>> {
  const out: Record<string, DayWeather> = {};
  if (dates.length === 0) return out;
  const start = dates[0];
  const end = dates[dates.length - 1];
  const latest = addDays(today, -ARCHIVE_LAG_DAYS);
  let first = 1;
  while (shiftYears(end, first) > latest) first += 1;

  const years = Array.from({ length: TYPICAL_YEARS }, (_, i) => first + i);
  const results = await Promise.all(
    years.map((n) => fetchDaily("https://archive-api.open-meteo.com/v1/archive", geo, shiftYears(start, n), shiftYears(end, n), fetchFn).catch(() => null)),
  );

  for (const date of dates) {
    const offset = daysBetween(start, date);
    const highs: number[] = [];
    const lows: number[] = [];
    const rains: number[] = [];
    results.forEach((daily, idx) => {
      if (!daily?.time) return;
      // Find the shifted date in that year's answer; a leap day can move the index by one.
      const wanted = shiftYears(date, years[idx]);
      let i = daily.time.indexOf(wanted);
      if (i < 0) i = offset < daily.time.length ? offset : -1;
      if (i < 0) return;
      const hi = daily.temperature_2m_max?.[i];
      const lo = daily.temperature_2m_min?.[i];
      if (!usable(hi) || !usable(lo)) return;
      highs.push(hi);
      lows.push(lo);
      rains.push(usable(daily.precipitation_sum?.[i]) ? daily.precipitation_sum![i] : 0);
    });
    if (highs.length === 0) continue;
    const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
    out[date] = { high: cToF(avg(highs)), low: cToF(avg(lows)), precip: Math.round(avg(rains) * 10) / 10, source: "typical" };
  }
  return out;
}

/**
 * Weather for every day. A place that can't be found or a failed request just leaves its days
 * out of the result, so the plan can still be built without them.
 */
export async function weatherForDays(
  days: Array<{ date: string; place: string }>,
  opts: { fetchFn?: Fetch; today: string },
): Promise<Record<string, DayWeather>> {
  const fetchFn = opts.fetchFn ?? fetch;
  const lastForecast = addDays(opts.today, FORECAST_DAYS);
  const byPlace = new Map<string, string[]>();
  for (const d of days) {
    const key = d.place.toLowerCase();
    byPlace.set(key, [...(byPlace.get(key) ?? []), d.date]);
  }

  const out: Record<string, DayWeather> = {};
  // Dates are keyed per place, but a day only ever has one place, so the date alone is the key.
  await Promise.all(
    [...byPlace.entries()].map(async ([key, dates]) => {
      try {
        const place = days.find((d) => d.place.toLowerCase() === key)!.place;
        const geo = await geocodePlace(place, fetchFn);
        if (!geo) return;
        const sorted = [...dates].sort();
        const near = sorted.filter((d) => d >= opts.today && d <= lastForecast);
        const far = sorted.filter((d) => !(d >= opts.today && d <= lastForecast));
        const [a, b] = await Promise.all([forecastFor(geo, near, fetchFn), typicalFor(geo, far, opts.today, fetchFn)]);
        Object.assign(out, b, a);
        // A forecast that failed still deserves typical weather as a fallback.
        const missing = near.filter((d) => !out[d]);
        if (missing.length > 0) Object.assign(out, await typicalFor(geo, missing, opts.today, fetchFn));
      } catch {
        /* leave these days without weather */
      }
    }),
  );
  return out;
}

/** The season pack for the day (by its high) and for the evening (cooler: a quarter of the way up from the low). */
export function packsFor(w: DayWeather): { day: Season; evening: Season; wantOuterDay: boolean; wantOuterEvening: boolean } {
  const highC = fToC(w.high);
  const eveningC = fToC(w.low + (w.high - w.low) * 0.25);
  const wet = w.precip >= 2;
  const day = packForTempC(highC);
  const evening = packForTempC(eveningC);
  return {
    day,
    evening,
    wantOuterDay: day === "Cold" || wet,
    // Evenings drop; under about 60°F a layer is wanted even after a warm day.
    wantOuterEvening: evening === "Cold" || wet || w.low <= 60,
  };
}

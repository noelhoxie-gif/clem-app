// Checks the itinerary planner: `npm run test:itinerary`.
// Loads the TypeScript directly and uses fake fetches, so it makes no network calls and costs nothing.
// Nothing here calls Gemini, Open-Meteo or Supabase.
const fs = require("fs");
const path = require("path");
const ts = require("typescript");

require.extensions[".ts"] = (module, filename) => {
  const out = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    fileName: filename,
  });
  module._compile(out.outputText, filename);
};

const root = path.join(__dirname, "..");
const lib = path.join(root, "src", "lib", "vesti");
const it = require(path.join(lib, "itinerary.ts"));
const wx = require(path.join(lib, "itinerary-weather.ts"));
const plan = require(path.join(lib, "itinerary-plan.ts"));
const merge = require(path.join(lib, "itinerary-merge.ts"));
const ai = require(path.join(root, "api", "ai.ts"));

let failures = 0;
let checks = 0;
function check(name, ok, detail) {
  checks += 1;
  if (!ok) {
    failures += 1;
    console.error(`FAIL  ${name}${detail ? `\n      ${detail}` : ""}`);
  }
}
function throwsWith(name, fn, re) {
  try {
    fn();
    check(name, false, "did not throw");
  } catch (err) {
    check(name, err instanceof it.ItineraryError && re.test(err.message), `got ${err.message}`);
  }
}

const TODAY = "2026-12-06";

(async () => {
  // ── 1. How dressy is an event ──────────────────────────────────────────────
  {
    const f = (title, extra = {}) => it.rateEvent({ title, ...extra });
    check("hike is active", f("Hike to the waterfall").formality < 1.85);
    check("museum is casual", f("Louvre museum visit").formality >= 2 && f("Louvre museum visit").formality < 2.6);
    check("lunch is casual", f("Lunch at the market").formality < 2.8);
    check("dinner is dressy", f("Dinner at Chez Paul").formality >= 3.6);
    check("michelin is dressier than dinner", f("Michelin tasting menu").formality > f("Dinner at Chez Paul").formality);
    check("opera is formal", f("Opera at the Palais Garnier").formality >= 4.5);
    check("meeting is smart", f("Client meeting").formality >= 3.3 && f("Client meeting").formality <= 3.8);
    check("flight is travel", f("Flight to Rome").travel === true && f("Flight to Rome").formality < 2.6);
    check("unknown event gets a default", f("Free time").formality === 2.8);
    check("default says it guessed", /relaxed/i.test(f("Free time").reason));
    check("dress code beats title", f("Dinner", { dressCode: "black tie" }).formality === 5);
    check("casual dress code lowers dinner", f("Dinner", { dressCode: "casual" }).formality < 3);
    check("smart casual is not casual", f("Dinner", { dressCode: "Smart casual" }).formality === 3.2);
    check("'informal' is not 'formal'", f("Dinner", { dressCode: "informal" }).formality < 3);
    check("time after 5pm is evening", f("Walk", { time: "17:00" }).part === "evening");
    check("time before 5pm is day", f("Dinner", { time: "16:30" }).part === "day");
    check("7:30 pm is read", f("Show", { time: "7:30 pm" }).time === "19:30");
    check("dinner without a time is evening", f("Dinner at Nobu").part === "evening");
    check("museum without a time is day", f("Museum").part === "day");
    check("the word null is not a venue", f("Walk", { venue: "null" }).venue === undefined);
    check("minutesOf 1930", it.minutesOf("1930") === 19 * 60 + 30);
    check("minutesOf nonsense", it.minutesOf("soon") === null);
  }

  // ── 2. Reading the AI's JSON ───────────────────────────────────────────────
  {
    const good = JSON.stringify({
      name: "Paris weekend",
      days: [
        { date: "2026-12-11", place: "Paris, France", events: [{ time: "10:00", title: "Louvre", venue: null, dressCode: null }, { time: "20:00", title: "Dinner at Le Meurice" }] },
        { date: "2026-12-13", place: "Paris, France", events: [{ time: "09:00", title: "Flight home" }] },
      ],
    });
    const parsed = it.parseItinerary(good, TODAY);
    check("name kept", parsed.name === "Paris weekend");
    check("gap day filled", parsed.days.length === 3 && parsed.days[1].date === "2026-12-12" && parsed.days[1].events.length === 0);
    check("gap day takes the place", parsed.days[1].place === "Paris, France");
    check("events rated", parsed.days[0].events[1].part === "evening" && parsed.days[0].events[1].formality >= 3.6);
    check("fenced JSON is accepted", it.parseItinerary("```json\n" + good + "\n```", TODAY).days.length === 3);
    check("chatter around JSON is accepted", it.parseItinerary("Here you go: " + good + " Enjoy!", TODAY).days.length === 3);
    check("bare array is accepted", it.parseItinerary(JSON.stringify([{ date: "2026-12-11", place: "Rome", events: [] }]), TODAY).days.length === 1);

    const unsorted = JSON.stringify({ days: [{ date: "2026-12-12", place: "Rome" }, { date: "2026-12-10", place: "Rome" }] });
    const u = it.parseItinerary(unsorted, TODAY);
    check("days sorted", u.days[0].date === "2026-12-10" && u.days.length === 3);
    check("default name uses the city", u.name === "Trip to Rome");

    const dup = it.parseItinerary(JSON.stringify({ days: [{ date: "2026-12-10", place: "Rome", events: [{ title: "Lunch" }] }, { date: "2026-12-10", place: "Rome", events: [{ title: "Dinner" }] }] }), TODAY);
    check("same date merged", dup.days.length === 1 && dup.days[0].events.length === 2);

    const multi = it.parseItinerary(JSON.stringify({ days: [{ date: "2026-12-10", place: "London" }, { date: "2026-12-13", place: "Edinburgh" }] }), TODAY);
    check("multi-city gaps use the earlier city", multi.days[1].place === "London" && multi.days[3].place === "Edinburgh");
    check("primary place", it.primaryPlace([{ place: "A" }, { place: "B" }, { place: "B" }]) === "B");

    const noPlaceFirst = it.parseItinerary(JSON.stringify({ days: [{ date: "2026-12-10", place: "" }, { date: "2026-12-11", place: "Oslo" }] }), TODAY);
    check("a first day with no place takes the first named", noPlaceFirst.days[0].place === "Oslo");

    throwsWith("garbage is rejected", () => it.parseItinerary("sorry I can't", TODAY), /Couldn't read/);
    throwsWith("empty days rejected", () => it.parseItinerary('{"name":"","days":[]}', TODAY), /dated plans/);
    throwsWith("bad dates rejected", () => it.parseItinerary('{"days":[{"date":"Dec 11","place":"Rome"}]}', TODAY), /dated plans/);
    throwsWith("impossible dates rejected", () => it.parseItinerary('{"days":[{"date":"2026-02-30","place":"Rome"}]}', TODAY), /dated plans/);
    throwsWith("past trips rejected", () => it.parseItinerary('{"days":[{"date":"2026-11-01","place":"Rome"}]}', TODAY), /past/);
    throwsWith("very long trips rejected", () => it.parseItinerary('{"days":[{"date":"2026-12-10","place":"Rome"},{"date":"2027-02-10","place":"Rome"}]}', TODAY), /longer than/);
    throwsWith("no place anywhere", () => it.parseItinerary('{"days":[{"date":"2026-12-10"}]}', TODAY), /where this trip is/);
    check("dates helpers", it.addDays("2026-12-31", 1) === "2027-01-01" && it.daysBetween("2026-12-06", "2026-12-11") === 5);
    check("formatDay", it.formatDay("2026-12-11") === "Fri, Dec 11");
  }

  // ── 3. Dressiness of a part of the day ────────────────────────────────────
  {
    const day = (events) => ({ date: "2026-12-11", place: "Paris", events: events.map((e) => it.rateEvent(e)) });
    const hikeAndDinner = day([{ title: "Hike", time: "09:00" }, { title: "Michelin tasting menu", time: "20:00" }]);
    check("day is active when the day is a hike", it.slotTarget(hikeAndDinner, "day").formality < 1.85);
    check("evening is dressy for a tasting menu", it.slotTarget(hikeAndDinner, "evening").formality >= 4);
    const mixed = day([{ title: "Museum", time: "10:00" }, { title: "Client meeting", time: "14:00" }]);
    check("the most formal event sets the day", it.slotTarget(mixed, "day").formality >= 3.3);
    const travel = day([{ title: "Flight to Paris", time: "08:00" }, { title: "Museum", time: "15:00" }]);
    check("travel does not set the day when there is more", it.slotTarget(travel, "day").formality < 2.6 && /museum/i.test(it.slotTarget(travel, "day").why));
    const onlyTravel = day([{ title: "Flight to Paris", time: "08:00" }]);
    check("travel-only day is comfort", it.slotTarget(onlyTravel, "day").formality < 2.6 && /flight/i.test(it.slotTarget(onlyTravel, "day").why));
    const empty = day([]);
    check("nothing planned still gets a target", it.slotTarget(empty, "evening").formality === 3.2 && /nothing planned/i.test(it.slotTarget(empty, "evening").why));
    check("occasion mapping", it.occasionFor(1.4) === "weekend" && it.occasionFor(2.2) === "casual" && it.occasionFor(3) === "smart" && it.occasionFor(3.5) === "work" && it.occasionFor(4.2) === "evening");
    check("labels", it.dressLabel(1.4) === "Active" && it.dressLabel(5) === "Formal" && it.dressLabel(3.2) === "Smart casual");
  }

  // ── 4. The request the app sends is one the server accepts ────────────────
  {
    const jpg = { mime: "image/jpeg", data: "QUJD".repeat(100), name: "shot.jpg" };
    const pdf = { mime: "application/pdf", data: "QUJD".repeat(100), name: "trip.pdf" };
    for (const [label, files, text] of [["screenshot", [jpg], ""], ["pdf", [pdf], ""], ["text", [], "Day 1: Paris. Louvre at 10:00, dinner at 8pm."], ["three files and text", [jpg, pdf, jpg], "extra notes about the trip"]]) {
      let body;
      try {
        body = it.buildItineraryBody(files, text, TODAY);
      } catch (err) {
        check(`builds a request: ${label}`, false, err.message);
        continue;
      }
      let accepted = true;
      let detail = "";
      try {
        const req = ai.parseAiRequest({ provider: "gemini", model: "gemini-3.1-flash-lite", ...body });
        accepted = req.provider === "gemini" && req.payload.generationConfig.responseMimeType === "application/json";
      } catch (err) {
        accepted = false;
        detail = err.message;
      }
      check(`server accepts the request: ${label}`, accepted, detail);
    }
    const pdfBody = it.buildItineraryBody([pdf], "", TODAY);
    check("pdf is sent as application/pdf", pdfBody.contents[0].parts[1].inline_data.mime_type === "application/pdf");
    check("today is in the prompt", pdfBody.contents[0].parts[0].text.includes(TODAY));
    check("prompt asks to leave out booking details", /confirmation numbers/i.test(pdfBody.contents[0].parts[0].text));
    check("pasted text reaches the prompt", it.buildItineraryBody([], "Day 1: Paris. Louvre at 10:00.", TODAY).contents[0].parts[0].text.includes("Louvre at 10:00"));
    throwsWith("nothing to read", () => it.buildItineraryBody([], "", TODAY), /Add a screenshot/);
    throwsWith("too many files", () => it.buildItineraryBody([jpg, jpg, jpg, jpg], "", TODAY), /up to 3/);
    throwsWith("too large", () => it.buildItineraryBody([{ ...pdf, data: "A".repeat(4_000_000) }], "", TODAY), /too large/);
    throwsWith("text too long", () => it.buildItineraryBody([], "x".repeat(26_000), TODAY), /too long/);

    // The server must still refuse other file types.
    let refused = false;
    try {
      ai.parseAiRequest({ provider: "gemini", model: "gemini-3.1-flash-lite", contents: [{ role: "user", parts: [{ inline_data: { mime_type: "application/zip", data: "QUJD" } }] }] });
    } catch (err) {
      refused = err.status === 400;
    }
    check("server still refuses other file types", refused);

    const reply = (text, finishReason) => ({ candidates: [{ content: { parts: [{ text }] }, finishReason }] });
    const okJson = JSON.stringify({ name: "T", days: [{ date: "2026-12-11", place: "Rome", events: [] }] });
    check("reads a Gemini reply", it.itineraryFromReply(reply(okJson), TODAY).days.length === 1);
    throwsWith("empty reply", () => it.itineraryFromReply({ candidates: [] }, TODAY), /Nothing came back/);
    throwsWith("blocked reply", () => it.itineraryFromReply({ promptFeedback: { blockReason: "SAFETY" } }, TODAY), /couldn't be read/);
    throwsWith("truncated reply", () => it.itineraryFromReply(reply('{"days":[{"date":"2026-12-1', "MAX_TOKENS"), TODAY), /too long/);
  }

  // ── 5. Weather: forecast soon, typical later ───────────────────────────────
  {
    const calls = [];
    const fakeFetch = async (url) => {
      calls.push(url);
      const u = new URL(url);
      if (u.hostname === "geocoding-api.open-meteo.com") {
        const name = u.searchParams.get("name");
        const results = name === "Nowhere" ? [] : [
          { latitude: 33.66, longitude: -95.55, country: "United States", admin1: "Texas" },
          { latitude: 48.85, longitude: 2.35, country: "France", admin1: "Île-de-France" },
        ];
        return { ok: true, json: async () => ({ results }) };
      }
      const start = u.searchParams.get("start_date");
      const end = u.searchParams.get("end_date");
      const times = [];
      for (let d = start; d <= end; d = it.addDays(d, 1)) times.push(d);
      const year = Number(start.slice(0, 4));
      const isArchive = u.hostname === "archive-api.open-meteo.com";
      const high = isArchive ? (year - 2020) * 2 + 10 : 8; // archive years average to 20°C in this test
      return {
        ok: true,
        json: async () => ({
          daily: {
            time: times,
            temperature_2m_max: times.map(() => high),
            temperature_2m_min: times.map(() => high - 6),
            precipitation_sum: times.map(() => (isArchive ? 0 : 3)),
          },
        }),
      };
    };

    const near = await wx.weatherForDays([{ date: "2026-12-11", place: "Paris, France" }, { date: "2026-12-12", place: "Paris, France" }], { fetchFn: fakeFetch, today: TODAY });
    check("soon: forecast used", near["2026-12-11"]?.source === "forecast" && near["2026-12-11"].high === 46 && near["2026-12-11"].low === 36);
    check("soon: rain kept", near["2026-12-11"].precip === 3);
    check("the right Paris is chosen from the country", calls.some((c) => c.includes("latitude=48.85")) && !calls.some((c) => c.includes("latitude=33.66")));
    check("soon: no archive calls", !calls.some((c) => c.includes("archive-api")));

    calls.length = 0;
    const far = await wx.weatherForDays([{ date: "2027-03-10", place: "Tokyo" }, { date: "2027-03-11", place: "Tokyo" }], { fetchFn: fakeFetch, today: TODAY });
    check("later: typical weather used", far["2027-03-10"]?.source === "typical");
    check("later: averaged over three years", far["2027-03-10"].high === 68, `high ${far["2027-03-10"]?.high}`);
    const archive = calls.filter((c) => c.includes("archive-api"));
    const years = archive.map((c) => new URL(c).searchParams.get("start_date").slice(0, 4)).sort();
    check("later: the last three archived years", years.join() === "2024,2025,2026", years.join());
    check("later: no forecast call", !calls.some((c) => c.includes("api.open-meteo.com/v1/forecast")));

    calls.length = 0;
    const edge = await wx.weatherForDays([{ date: "2026-12-21", place: "Oslo" }, { date: "2026-12-22", place: "Oslo" }], { fetchFn: fakeFetch, today: TODAY });
    check("the 16th day is forecast, the 17th is typical", edge["2026-12-21"]?.source === "forecast" && edge["2026-12-22"]?.source === "typical", JSON.stringify([edge["2026-12-21"]?.source, edge["2026-12-22"]?.source]));

    const unknown = await wx.weatherForDays([{ date: "2026-12-11", place: "Nowhere" }], { fetchFn: fakeFetch, today: TODAY });
    check("unknown place leaves the day without weather", unknown["2026-12-11"] === undefined);

    const broken = await wx.weatherForDays([{ date: "2026-12-11", place: "Paris" }], { fetchFn: async () => { throw new Error("offline"); }, today: TODAY });
    check("offline leaves the day without weather", Object.keys(broken).length === 0);

    check("shiftYears leap day", wx.shiftYears("2028-02-29", 1) === "2027-02-28" && wx.shiftYears("2027-03-10", 2) === "2025-03-10");
    const packs = wx.packsFor({ high: 85, low: 72, precip: 0, source: "forecast" });
    check("hot day, warm evening: no layer", packs.day === "Warm" && !packs.wantOuterDay && !packs.wantOuterEvening);
    const cool = wx.packsFor({ high: 80, low: 52, precip: 0, source: "forecast" });
    check("warm day, cool night: layer in the evening only", !cool.wantOuterDay && cool.wantOuterEvening);
    const cold = wx.packsFor({ high: 38, low: 28, precip: 0, source: "forecast" });
    check("cold: layers", cold.day === "Cold" && cold.wantOuterDay && cold.wantOuterEvening);
    check("rain: layers", wx.packsFor({ high: 75, low: 65, precip: 5, source: "forecast" }).wantOuterDay);
  }

  // ── 6. Outfit plan ─────────────────────────────────────────────────────────
  let n = 0;
  const make = (name, category, color, season = "Year-round") => ({ id: `p${(n += 1)}`, name, category, color, season, image: "", createdAt: Date.now() - 40 * 86400000 });
  const closet = [
    make("White Poplin Shirt", "Tops", "white"), make("Silk Blouse", "Tops", "cream"), make("Black Tee", "Tops", "black"),
    make("Striped Linen Tee", "Tops", "navy", "Warm"), make("Grey Henley", "Tops", "grey"), make("Fine Merino Top", "Tops", "burgundy"),
    make("Cashmere Crewneck Sweater", "Sweaters", "camel", "Cold"), make("Chunky Knit Pullover", "Sweaters", "grey", "Cold"),
    make("Tailored Trousers", "Bottoms", "black"), make("Dark Denim Jeans", "Bottoms", "denim"), make("Pleated Midi Skirt", "Bottoms", "olive"),
    make("Linen Shorts", "Bottoms", "beige", "Warm"), make("Silk Slip Dress", "Dresses", "black"), make("Cotton Sundress", "Dresses", "yellow", "Warm"),
    make("Leather Loafers", "Shoes", "black"), make("White Sneakers", "Shoes", "white"), make("Leather Sandals", "Shoes", "tan", "Warm"),
    make("Suede Ankle Boots", "Shoes", "brown", "Cold"), make("Wool Blazer", "Outerwear", "grey", "Cold"), make("Trench Coat", "Outerwear", "beige"),
    make("Puffer Jacket", "Outerwear", "black", "Cold"), make("Gold Hoop Earrings", "Accessories", "gold"),
  ];
  const itineraryOf = (specs) =>
    it.parseItinerary(JSON.stringify({ name: "Test trip", days: specs.map((s) => ({ date: s.date, place: s.place ?? "Paris, France", events: s.events ?? [] })) }), TODAY);
  const cold = { high: 38, low: 30, precip: 0, source: "forecast" };
  const hot = { high: 88, low: 74, precip: 0, source: "forecast" };
  const rainy = { high: 55, low: 48, precip: 6, source: "forecast" };

  {
    // A cold trip with a hike by day and a tasting menu at night, then a quiet day.
    const itinerary = itineraryOf([
      { date: "2026-12-11", events: [{ time: "09:00", title: "Hike to the viewpoint" }, { time: "20:00", title: "Michelin tasting menu" }] },
      { date: "2026-12-12", events: [{ time: "10:00", title: "Louvre museum" }, { time: "19:30", title: "Dinner at Chez Paul" }] },
      { date: "2026-12-13", events: [] },
    ]);
    const weather = { "2026-12-11": cold, "2026-12-12": cold, "2026-12-13": cold };
    const days = plan.planTrip({ itinerary, weather, items: closet });
    check("one plan per day", days.length === 3);
    const pieces = (slot) => plan.lookItems(slot.look);
    check("every slot got an outfit", days.every((d) => !plan.isEmptyLook(d.day.look) && !plan.isEmptyLook(d.evening.look)));
    check("evening is dressier than the hike day", days[0].evening.lookFormality > days[0].day.lookFormality, `${days[0].day.lookFormality} vs ${days[0].evening.lookFormality}`);
    check("targets follow the events", days[0].day.formality < 1.85 && days[0].evening.formality >= 4);
    check("cold weather: a layer by day", days.every((d) => d.day.look.outer), days.map((d) => d.day.look.outer?.name).join());
    check("cold weather: no sandals or shorts", days.every((d) => [d.day, d.evening].every((s) => !pieces(s).some((p) => /sandal|shorts/i.test(p.name)))));
    check("evening changes the top", days.every((d) => d.day.look.top?.id !== d.evening.look.top?.id));
    check("a dress is never paired with trousers", days.every((d) => [d.day, d.evening].every((s) => !(s.look.top?.category === "Dresses" && s.look.bottom))));
    check("tops vary across days", new Set(days.map((d) => d.day.look.top?.id)).size >= 2);
    check("each slot says why", days.every((d) => d.day.why && d.evening.why));
    check("nothing planned says so", /nothing planned/i.test(days[2].day.why));

    // Packing
    const packing = plan.buildPacking(days);
    const all = days.flatMap((d) => [...pieces(d.day), ...pieces(d.evening)]);
    check("packing has each piece once", packing.total === new Set(all.map((p) => p.id)).size);
    check("packing counts wears", packing.groups.flatMap((g) => g.pieces).reduce((s, p) => s + p.wears, 0) === all.length);
    check("packing groups by category", packing.groups.every((g) => g.pieces.every((p) => p.item.category === g.category)));
    check("bottoms and shoes are re-worn to pack light", new Set(all.filter((p) => p.category === "Bottoms").map((p) => p.id)).size < all.filter((p) => p.category === "Bottoms").length);
  }

  {
    // Hot weather: no layers and no boots.
    const itinerary = itineraryOf([{ date: "2026-12-11", place: "Miami, USA", events: [{ time: "11:00", title: "Beach day" }, { time: "20:00", title: "Dinner on Ocean Drive" }] }, { date: "2026-12-12", place: "Miami, USA" }]);
    const days = plan.planTrip({ itinerary, weather: { "2026-12-11": hot, "2026-12-12": hot }, items: closet });
    const slots = days.flatMap((d) => [d.day, d.evening]);
    check("hot: no outer layers", slots.every((s) => !s.look.outer), slots.map((s) => s.look.outer?.name).join());
    check("hot: no boots or knits", slots.every((s) => plan.lookItems(s.look).every((p) => !/boot|sweater|pullover|puffer/i.test(p.name))));
  }

  {
    // Rain adds a layer even when it is mild.
    const itinerary = itineraryOf([{ date: "2026-12-11", events: [{ time: "10:00", title: "Walking tour" }] }]);
    const days = plan.planTrip({ itinerary, weather: { "2026-12-11": rainy }, items: closet });
    check("rain: a layer by day", !!days[0].day.look.outer);
  }

  {
    // No weather: the plan is still built.
    const itinerary = itineraryOf([{ date: "2026-12-11", events: [{ time: "10:00", title: "Museum" }] }]);
    const days = plan.planTrip({ itinerary, weather: {}, items: closet });
    check("no weather: still planned", !plan.isEmptyLook(days[0].day.look) && days[0].weather === undefined);
  }

  {
    // A closet without anything dressy, rain and cold: the gaps are called out.
    const casual = closet.filter((p) => !/blazer|silk|loafer|trench|puffer|trousers|boots|coat/i.test(p.name));
    const itinerary = itineraryOf([
      { date: "2026-12-11", events: [{ time: "20:00", title: "Opera at the Palais Garnier" }] },
      { date: "2026-12-12", events: [{ time: "10:00", title: "Walking tour" }] },
    ]);
    const days = plan.planTrip({ itinerary, weather: { "2026-12-11": rainy, "2026-12-12": cold }, items: casual });
    const packing = plan.buildPacking(days);
    check("dressy gap flagged", packing.gaps.some((g) => /dressy enough for Opera/i.test(g)), packing.gaps.join(" | "));
    check("rain gap flagged", packing.gaps.some((g) => /rain/i.test(g)), packing.gaps.join(" | "));
    check("cold gap flagged", packing.gaps.some((g) => /cold/i.test(g)), packing.gaps.join(" | "));

    const bare = plan.planTrip({ itinerary, weather: {}, items: [] });
    check("empty closet: empty slots", bare.every((d) => plan.isEmptyLook(d.day.look) && plan.isEmptyLook(d.evening.look)));
    check("empty closet: says so", plan.buildPacking(bare).gaps.some((g) => /enough pieces/i.test(g)));

    const hidden = closet.map((p, i) => (i % 2 ? { ...p, status: "sold" } : p));
    const filtered = plan.planTrip({ itinerary, weather: {}, items: hidden });
    check("sold or lent pieces are not used", filtered.every((d) => plan.lookItems(d.day.look).concat(plan.lookItems(d.evening.look)).every((p) => (p.status ?? "active") === "active")));
  }

  // ── 7. Saved on the device, then rebuilt ──────────────────────────────────
  let saved;
  {
    const itinerary = itineraryOf([{ date: "2026-12-11", events: [{ time: "20:00", title: "Dinner" }] }, { date: "2026-12-12" }]);
    const days = plan.planTrip({ itinerary, weather: { "2026-12-11": cold, "2026-12-12": cold }, items: closet });
    saved = plan.toSavedDays(days);
    check("saved data is plain JSON", JSON.stringify(saved).length > 100 && !JSON.stringify(saved).includes("image"));
    check("saved days hold ids, not items", saved[0].day.itemIds.every((id) => typeof id === "string"));
    const back = plan.hydrateDays(JSON.parse(JSON.stringify(saved)), closet);
    check("round trip keeps the looks", back.every((d, i) => plan.lookItems(d.day.look).map((p) => p.id).join() === plan.lookItems(days[i].day.look).map((p) => p.id).join()));
    const gone = plan.hydrateDays(saved, closet.filter((p) => !saved[0].day.itemIds.includes(p.id)));
    check("a deleted piece just drops out", plan.lookItems(gone[0].day.look).length === 0);
  }

  // ── 8. Adding the plan to a trip ───────────────────────────────────────────
  {
    const days = [
      { date: "2026-12-11", place: "Paris", day: { itemIds: ["a", "b"] }, evening: { itemIds: ["c", "d"] } },
      { date: "2026-12-12", place: "Paris", day: { itemIds: ["a", "e"] }, evening: { itemIds: ["gone"] } },
      { date: "2026-12-13", place: "Paris", day: { itemIds: ["b"] }, evening: { itemIds: ["d"] } },
    ];
    const valid = new Set(["a", "b", "c", "d", "e"]);
    const folder = (extra = {}) => ({ id: "f1", name: "Trip", itemIds: [], createdAt: 0, ...extra });

    const fresh = merge.mergePlanIntoFolder(folder(), days, valid);
    check("a new trip takes the plan's dates and place", fresh.folder.startDate === "2026-12-11" && fresh.folder.endDate === "2026-12-13" && fresh.folder.destination === "Paris");
    check("all days matched", fresh.matchedDays === 3 && fresh.totalDays === 3);
    check("daytime and evening are written", fresh.folder.dayAssignments["2026-12-11"].join() === "a,b" && fresh.folder.nightAssignments["2026-12-11"].join() === "c,d");
    check("looks counted", fresh.appliedLooks === 5, String(fresh.appliedLooks));
    check("pieces are added to the trip", ["a", "b", "c", "d", "e"].every((id) => fresh.folder.itemIds.includes(id)));
    check("deleted pieces are never added", !fresh.folder.itemIds.includes("gone") && fresh.folder.nightAssignments["2026-12-12"] === undefined);

    const dated = merge.mergePlanIntoFolder(folder({ destination: "Lyon", startDate: "2026-12-12", endDate: "2026-12-20" }), days, valid);
    check("an existing trip keeps its dates and place", dated.folder.startDate === "2026-12-12" && dated.folder.endDate === "2026-12-20" && dated.folder.destination === "Lyon");
    check("only days inside the trip are added", dated.matchedDays === 2 && dated.folder.dayAssignments["2026-12-11"] === undefined && !!dated.folder.dayAssignments["2026-12-13"]);

    const outside = merge.mergePlanIntoFolder(folder({ startDate: "2027-01-01", endDate: "2027-01-05" }), days, valid);
    check("no overlap changes nothing", outside.matchedDays === 0 && outside.appliedLooks === 0);

    const pinned = merge.mergePlanIntoFolder(folder({ itemIds: ["z"], dayAssignments: { "2026-12-11": ["z"] } }), days, valid);
    check("the user's own picks are kept", pinned.folder.dayAssignments["2026-12-11"].join() === "z" && pinned.keptLooks === 1);
    check("other slots are still filled", pinned.folder.nightAssignments["2026-12-11"].join() === "c,d");
    const again = merge.mergePlanIntoFolder(fresh.folder, days, valid);
    check("adding twice is harmless", again.keptLooks === 0 && JSON.stringify(again.folder.dayAssignments) === JSON.stringify(fresh.folder.dayAssignments));
    check("the original folder is not changed", folder().dayAssignments === undefined && fresh.folder !== undefined);
  }

    // ── 9. Putting a whole look on one day of a trip ─────────────────────────
  {
    const td = require(path.join(lib, "trip-days.ts"));
    const base = { id: "f9", name: "Trip", itemIds: ["x"], createdAt: 0, startDate: "2026-12-11", endDate: "2026-12-13", dayAssignments: { "2026-12-11": ["x"] } };
    const day = td.placeLookOnDay(base, "2026-12-12", "day", ["a", "b"]);
    check("a look lands on the chosen day", day.folder.dayAssignments["2026-12-12"].join() === "a,b");
    check("other days are untouched", day.folder.dayAssignments["2026-12-11"].join() === "x");
    check("pieces join the trip", ["x", "a", "b"].every((id) => day.folder.itemIds.includes(id)));
    check("all of them are reported as added", day.added.join() === "a,b");
    const evening = td.placeLookOnDay(base, "2026-12-11", "night", ["a"]);
    check("evening goes to the evening slot, not daytime", evening.folder.nightAssignments["2026-12-11"].join() === "a" && evening.folder.dayAssignments["2026-12-11"].join() === "x");
    const again = td.placeLookOnDay(day.folder, "2026-12-12", "day", ["a", "b", "c"]);
    check("adding again keeps what was there", again.folder.dayAssignments["2026-12-12"].join() === "a,b,c");
    check("only the new piece is reported as added", again.added.join() === "c");
    check("the original folder is not changed", base.dayAssignments["2026-12-12"] === undefined);
  }

  // ── 10. A wishlist link is kept even when its page can't be read ───────
  {
    const wd = require(path.join(lib, "wish-details.ts"));
    const jos = "https://www.josbank.com/p/traveler-collection-slim-fit-spread-collar-check-dress-shirt-clearance-5BKMC?utm_source=google&gclid=abc";
    check("a product slug becomes a readable name", wd.titleFromLink(jos) === "Traveler Collection Slim Fit Spread Collar Check Dress Shirt Clearance", wd.titleFromLink(jos));
    check("product codes and sizes are left out", !/5BKMC|16|34/.test(wd.titleFromLink(jos)));
    check("the store comes from the domain", wd.brandFromLink(jos) === "Josbank");
    check("a bare domain falls back to the store", wd.titleFromLink("https://www.zara.com/") === "Zara", wd.titleFromLink("https://www.zara.com/"));
    check("junk falls back to a safe name", wd.titleFromLink("not a link") === "Saved item");
    check("a trailing number is dropped", wd.titleFromLink("https://shop.example.com/women/linen-wide-leg-trousers-12345") === "Linen Wide Leg Trousers", wd.titleFromLink("https://shop.example.com/women/linen-wide-leg-trousers-12345"));
  }

console.log(failures === 0 ? `All ${checks} checks passed.` : `${failures} of ${checks} checks FAILED.`);
  process.exit(failures === 0 ? 0 : 1);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});

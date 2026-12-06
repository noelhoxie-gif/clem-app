// Checks the look engine against sample closets: `npm run test:looks`.
// It loads the TypeScript modules directly, so it needs no build step and calls no network.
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

const lib = path.join(__dirname, "..", "src", "lib", "vesti");
const looks = require(path.join(lib, "looks.ts"));
const attrs = require(path.join(lib, "attributes.ts"));
const signalsLib = require(path.join(lib, "look-signals.ts"));
const occasion = require(path.join(lib, "occasion.ts"));

let failures = 0;
let checks = 0;
function check(name, ok, detail) {
  checks += 1;
  if (!ok) {
    failures += 1;
    console.error(`FAIL  ${name}${detail ? `\n      ${detail}` : ""}`);
  }
}

let n = 0;
const make = (name, category, color, season = "Year-round", extra = {}) => ({
  id: `i${(n += 1)}`, name, category, color, season, image: "", createdAt: Date.now() - 40 * 86400000, ...extra,
});

const closet = [
  make("White Poplin Shirt", "Tops", "white"),
  make("Silk Blouse", "Tops", "cream"),
  make("Black Tee", "Tops", "black"),
  make("Striped Linen Tee", "Tops", "navy", "Warm"),
  make("Running Tank", "Tops", "grey", "Warm"),
  make("Floral Camisole", "Tops", "pink", "Warm"),
  make("Cashmere Crewneck Sweater", "Sweaters", "camel", "Cold"),
  make("Chunky Knit Pullover", "Sweaters", "grey", "Cold"),
  make("Tailored Trousers", "Bottoms", "black"),
  make("Dark Denim Jeans", "Bottoms", "denim"),
  make("Running Leggings", "Bottoms", "black"),
  make("Pleated Midi Skirt", "Bottoms", "olive"),
  make("Linen Shorts", "Bottoms", "beige", "Warm"),
  make("Silk Slip Dress", "Dresses", "black"),
  make("Cotton Sundress", "Dresses", "yellow", "Warm"),
  make("Leather Loafers", "Shoes", "black"),
  make("White Sneakers", "Shoes", "white"),
  make("Running Trainers", "Shoes", "grey"),
  make("Leather Sandals", "Shoes", "tan", "Warm"),
  make("Suede Ankle Boots", "Shoes", "brown", "Cold"),
  make("Wool Blazer", "Outerwear", "grey", "Cold"),
  make("Trench Coat", "Outerwear", "beige"),
  make("Puffer Jacket", "Outerwear", "black", "Cold"),
  make("Gold Hoop Earrings", "Accessories", "gold"),
  make("Leather Belt", "Accessories", "brown"),
];

const SPORTY = /legging|running|trainer|athletic|sport|track|gym/i;
const DRESSY = /blazer|tailor|silk|satin|loafer|heel|pump|blouse/i;
const LAYER = /\b(cardigans?|hoodies?|sweatshirts?|fleece|blazers?|jackets?|coats?|vests?|trench|puffer)\b/i;
const pieces = (o) => [o.outer, o.top, o.bottom, o.shoes, o.accessory].filter(Boolean);
const label = (o) => pieces(o).map((p) => p.name).join(" + ");

const Monday = new Date(2026, 10, 30, 9);
const Saturday = new Date(2026, 10, 28, 9);

// 1. Rules hold for every pack, day and reshuffle.
for (const pack of [undefined, "Warm", "Cold"]) {
  for (const now of [Monday, Saturday]) {
    const shown = new Set();
    for (let seed = 0; seed < 12; seed += 1) {
      const set = looks.buildOutfits(closet, seed, pack, shown, { now });
      check(`produces looks (pack ${pack}, seed ${seed})`, set.length >= 4, `got ${set.length}`);
      const seenInSet = new Set();
      for (const o of set) {
        const where = `[${pack ?? "no weather"}, seed ${seed}] ${label(o)}`;
        const ps = pieces(o);
        check(`no sporty with dressy: ${where}`, !(ps.some((p) => SPORTY.test(p.name)) && ps.some((p) => DRESSY.test(p.name))));
        check(`no double layer: ${where}`, !(o.outer && o.top && LAYER.test(o.top.name)));
        check(`not a sweater-as-outer: ${where}`, !o.outer || o.outer.category === "Outerwear");
        check(`no repeated look in one set: ${where}`, !seenInSet.has(label(o)));
        seenInSet.add(label(o));
        check(`dress worn alone: ${where}`, !(o.top?.category === "Dresses" && o.bottom));
        if (pack === "Warm") {
          check(`no outerwear when warm: ${where}`, !o.outer);
          check(`no boots when warm: ${where}`, !(o.shoes && /boot/i.test(o.shoes.name)));
        }
        if (pack === "Cold") check(`no open shoes when cold: ${where}`, !(o.shoes && /sandal/i.test(o.shoes.name)));
        const core = [o.top, o.bottom, o.shoes].filter(Boolean).map((p) => attrs.getAttributes(p).formality);
        check(`formality gap within 2.5: ${where}`, Math.max(...core) - Math.min(...core) <= 2.5);
        const patterned = [o.top, o.bottom, o.outer].filter((p) => p && attrs.getAttributes(p).pattern !== "solid").length;
        check(`at most one pattern: ${where}`, patterned <= 1);
      }
      for (const o of set) for (const k of looks.lookKeys(o)) shown.add(k);
    }
  }
}

// 2. Reshuffle really changes the clothes, and keeps changing them.
{
  const first = looks.buildOutfits(closet, 0, undefined, undefined, { now: Monday });
  const avoid = new Set(first.flatMap(looks.lookKeys));
  const second = looks.buildOutfits(closet, 1, undefined, avoid, { now: Monday });
  const firstCores = new Set(first.map((o) => `${o.top?.id}|${o.bottom?.id}`));
  const changed = second.filter((o) => !firstCores.has(`${o.top?.id}|${o.bottom?.id}`)).length;
  check("reshuffle gives new clothes", changed >= Math.ceil(second.length / 2), `${changed}/${second.length} new`);
}

// 3. Occasions follow the day of the week.
{
  const mon = looks.buildOutfits(closet, 0, undefined, undefined, { now: Monday });
  const sat = looks.buildOutfits(closet, 0, undefined, undefined, { now: Saturday });
  check("weekday starts with Workday", mon[0]?.occasion === "work", mon[0]?.occasion);
  check("weekend starts with Weekend Easy", sat[0]?.occasion === "weekend", sat[0]?.occasion);
  const workFormality = mon.find((o) => o.occasion === "work")?.formality ?? 0;
  const weekendFormality = mon.find((o) => o.occasion === "weekend")?.formality ?? 9;
  check("workday is dressier than weekend", workFormality > weekendFormality, `${workFormality} vs ${weekendFormality}`);
}

// 4. Colours the user avoids stay out of looks.
{
  const withOrange = [...closet, make("Orange Knit Top", "Tops", "orange"), make("Orange Cardigan", "Sweaters", "orange")];
  const prefs = looks.profilePrefs({ avoidColors: "orange, neon", styleIdentities: [], colors: [], boldness: 3 });
  check("avoid colours are parsed", prefs.avoidFamilies.has("orange"));
  check("whole words only", !looks.profilePrefs({ avoidColors: "colored prints" }).avoidFamilies.has("red"));
  for (let seed = 0; seed < 6; seed += 1) {
    const set = looks.buildOutfits(withOrange, seed, undefined, undefined, { prefs, now: Monday });
    check(`no avoided colour (seed ${seed})`, set.every((o) => pieces(o).every((p) => p.color !== "orange")));
  }
}

// 5. "Not for me" and hearts shape the picks.
{
  const base = looks.buildOutfits(closet, 0, undefined, undefined, { now: Monday });
  const target = base[0];
  const ids = [target.top, target.bottom, target.shoes].filter(Boolean).map((p) => p.id);
  const dislikes = {};
  for (let i = 0; i < ids.length; i += 1) for (let j = i + 1; j < ids.length; j += 1) dislikes[signalsLib.pairKey(ids[i], ids[j])] = 2;
  const signals = signalsLib.buildSignals({ hearted: [], wearEntries: [], dislikes, items: closet, now: Monday });
  const after = looks.buildOutfits(closet, 0, undefined, undefined, { signals, now: Monday });
  check("disliked pairing is not suggested again", `${after[0].top?.id}|${after[0].bottom?.id}` !== `${target.top?.id}|${target.bottom?.id}`);

  const worn = signalsLib.buildSignals({
    hearted: [], dislikes: {}, items: closet, now: Monday,
    wearEntries: [{ date: "2026-11-29", itemIds: [target.top.id] }],
  });
  check("just-worn piece is rested", (worn.items.get(target.top.id) ?? 0) < 0);
}

// 6. Edge closets.
check("empty closet gives no looks", looks.buildOutfits([], 0).length === 0);
{
  const dressesOnly = closet.filter((i) => i.category === "Dresses");
  const set = looks.buildOutfits(dressesOnly, 0, undefined, undefined, { now: Monday });
  check("dress-only closet still gets looks", set.length > 0 && set.every((o) => o.top?.category === "Dresses"));
  const one = looks.buildOutfits([closet[0]], 0, undefined, undefined, { now: Monday });
  check("single item does not crash", Array.isArray(one));
  const noShoes = closet.filter((i) => i.category !== "Shoes");
  check("closet without shoes still gets looks", looks.buildOutfits(noShoes, 0, "Cold", undefined, { now: Monday }).length > 0);
}

// 7. Candidates for the AI stylist are valid and varied.
{
  const proposed = looks.proposeLooks(closet, { count: 12, now: Monday });
  check("stylist gets several candidates", proposed.length >= 8, `${proposed.length}`);
  check("candidates follow the rules", proposed.every(looks.lookIsCoherent));
  const cores = new Set(proposed.map((o) => `${o.top?.id}|${o.bottom?.id}`));
  check("candidates are different looks", cores.size === proposed.length);
}

// 8. Attribute handling.
{
  const jeans = attrs.deriveAttributes(closet.find((i) => /Jeans/.test(i.name)));
  const trousers = attrs.deriveAttributes(closet.find((i) => /Trousers/.test(i.name)));
  check("jeans are less formal than tailored trousers", jeans.formality < trousers.formality, `${jeans.formality} vs ${trousers.formality}`);
  check("stripes are detected", attrs.deriveAttributes(closet.find((i) => /Striped/.test(i.name))).pattern === "stripe");
  check("sandals are lighter than boots", attrs.deriveAttributes(closet.find((i) => /Sandals/.test(i.name))).warmth < attrs.deriveAttributes(closet.find((i) => /Boots/.test(i.name))).warmth);
  const parsed = attrs.parseAttributes({ formality: 9, warmth: -2, pattern: "Checked", fit: "LOOSE" });
  check("AI output is clamped", parsed && parsed.formality === 5 && parsed.warmth === 1 && parsed.fit === "loose", JSON.stringify(parsed));
  check("junk AI output is rejected", attrs.parseAttributes({ nope: true }) === null && attrs.parseAttributes(null) === null);
}

// 9. Every look comes with a plain-language reason that matches its pieces.
{
  for (const pack of [undefined, "Warm", "Cold"]) {
    for (const o of looks.buildOutfits(closet, 0, pack, undefined, { now: Monday })) {
      const text = looks.explainLook(o, { pack });
      check(`explanation is written: ${label(o)}`, typeof text === "string" && text.length > 30 && text.length < 420, text);
      check(`explanation names the occasion: ${label(o)}`, /polish|mix/.test(text), text);
      check(`no blank colour names: ${label(o)}`, !/undefined|null/.test(text), text);
      if (pack === "Warm") check(`warm look never mentions a coat: ${label(o)}`, !/warmth the cold/.test(text), text);
    }
  }
  const sample = looks.buildOutfits(closet, 0, undefined, undefined, { now: Monday })[0];
  const ids = pieces(sample).map((p) => p.id);
  const hearted = signalsLib.buildSignals({ hearted: [{ itemIds: ids }], wearEntries: [], dislikes: {}, items: closet, now: Monday });
  const text = looks.explainLook(sample, { signals: hearted });
  check("explanation mentions pairing history", /hearted or worn/.test(text), text);
  check("incomplete look asks for more pieces", /Add a piece/.test(looks.explainLook({ title: "x", vibe: "y", top: closet[0] })));
}

// 10. Things to buy are judged by the same ratings and feedback as the looks.
{
  const tasteLib = require(path.join(lib, "look-taste.ts"));
  const byName = (re) => closet.find((i) => re.test(i.name));
  const dressyLook = { top: byName(/Silk Blouse/), bottom: byName(/Tailored Trousers/), outer: byName(/Wool Blazer/) };
  const casualLook = { top: byName(/Black Tee/), bottom: byName(/Denim Jeans/) };
  const sportyLook = { top: byName(/Running Tank/), bottom: byName(/Leggings/) };
  const shop = (name, category, color, season = "Year-round", brand) => ({ id: `s${(n += 1)}`, name, category, color, season, brand, image: "", createdAt: 0 });

  const loafers = shop("Leather Loafers", "Shoes", "black");
  const sneakers = shop("Canvas Sneakers", "Shoes", "white");
  check("dressy look prefers loafers over sneakers", looks.fitForLook(dressyLook, loafers).score > looks.fitForLook(dressyLook, sneakers).score);
  check("casual look prefers sneakers over loafers", looks.fitForLook(casualLook, sneakers).score > looks.fitForLook(casualLook, loafers).score);

  const heels = shop("Silk Satin Heels", "Shoes", "black");
  check("dressy shoes are marked down for a sporty look", looks.fitForLook(sportyLook, heels).score < looks.fitForLook(sportyLook, shop("Running Trainers", "Shoes", "grey")).score - 8);
  check("a second outer layer is marked down", looks.fitForLook(dressyLook, shop("Trench Coat", "Outerwear", "beige")).score
    < looks.fitForLook({ ...dressyLook, outer: undefined }, shop("Trench Coat", "Outerwear", "beige")).score - 6);

  const stripedLook = { top: byName(/Striped Linen Tee/), bottom: byName(/Linen Shorts/) };
  const stripedScarf = shop("Striped Silk Scarf", "Accessories", "navy");
  const plainBelt = shop("Leather Belt", "Accessories", "brown");
  check("a patterned look prefers a plain piece", looks.fitForLook(stripedLook, plainBelt).score > looks.fitForLook(stripedLook, stripedScarf).score);

  const boots = shop("Suede Ankle Boots", "Shoes", "brown", "Cold");
  const sandals = shop("Leather Sandals", "Shoes", "tan", "Warm");
  check("cold weather prefers boots", looks.fitForLook(casualLook, boots, { pack: "Cold" }).score > looks.fitForLook(casualLook, sandals, { pack: "Cold" }).score);
  check("warm weather prefers sandals", looks.fitForLook(casualLook, sandals, { pack: "Warm" }).score > looks.fitForLook(casualLook, boots, { pack: "Warm" }).score);

  const prefs = looks.profilePrefs({ avoidColors: "red" });
  const redBag = shop("Red Leather Bag", "Accessories", "red");
  check("avoided colours are marked down", looks.fitForLook(casualLook, redBag, { prefs }).score < looks.fitForLook(casualLook, redBag).score - 6);

  // Taste from hearts, wear history and rejections.
  const favourite = byName(/Cashmere/);
  const taste = tasteLib.buildTaste({
    hearted: [{ itemIds: [favourite.id, byName(/Dark Denim/).id] }], wearEntries: [{ itemIds: [favourite.id] }],
    dislikes: {}, items: closet,
  });
  check("hearted colours gain taste", (taste.colors.get("brown") ?? 0) > 0, JSON.stringify([...taste.colors]));
  const camelBag = shop("Camel Tote", "Accessories", "camel");
  check("taste lifts a matching colour", looks.fitForLook(casualLook, camelBag, { taste }).score > looks.fitForLook(casualLook, camelBag).score);
  check("taste explains itself", looks.fitForLook(casualLook, camelBag, { taste }).reasons.includes("Close to pieces you have liked"));
  const disliked = tasteLib.buildTaste({ hearted: [], wearEntries: [], dislikes: { [signalsLib.pairKey(byName(/Black Tee/).id, byName(/Dark Denim/).id)]: 2 }, items: closet });
  check("rejections lower colour taste a little", (disliked.colors.get("black") ?? 0) < 0 && (disliked.colors.get("black") ?? 0) > -3);
  check("empty look gives no fit", looks.fitForLook({}, loafers).score === 0);
  check("fill-the-gap reason", looks.fitForLook({ top: byName(/Black Tee/), bottom: byName(/Denim Jeans/) }, loafers).reasons.some((r) => /Fills the missing shoes/.test(r)));
}

// 11. Outfits planned for future days are not treated as worn.
{
  const tasteLib = require(path.join(lib, "look-taste.ts"));
  const piece = closet.find((i) => /Cashmere/.test(i.name));
  const other = closet.find((i) => /Dark Denim/.test(i.name));
  const future = [{ date: "2026-12-05", itemIds: [piece.id, other.id] }];
  const planned = signalsLib.buildSignals({ hearted: [], wearEntries: future, dislikes: {}, items: closet, now: Monday });
  check("future plan does not rest a piece", (planned.items.get(piece.id) ?? 0) >= 0, String(planned.items.get(piece.id)));
  check("future plan does not boost a pairing", (planned.pairs.get(signalsLib.pairKey(piece.id, other.id)) ?? 0) === 0);
  const past = signalsLib.buildSignals({ hearted: [], wearEntries: [{ date: "2026-11-29", itemIds: [piece.id, other.id] }], dislikes: {}, items: closet, now: Monday });
  check("a real wear still rests the piece", (past.items.get(piece.id) ?? 0) < 0);
  check("a real wear still boosts the pairing", (past.pairs.get(signalsLib.pairKey(piece.id, other.id)) ?? 0) > 0);
  const futureTaste = tasteLib.buildTaste({ hearted: [], wearEntries: future, dislikes: {}, items: closet, now: Monday });
  check("future plan adds no taste", futureTaste.colors.size === 0);
}

// 12. Trip planner: filling gaps around pinned pieces follows the same rules.
{
  const byName = (re) => closet.find((i) => re.test(i.name));
  const slotOf = (item) =>
    ({ Tops: "top", Sweaters: "top", Dresses: "top", Bottoms: "bottom", Shoes: "shoes", Outerwear: "outer", Accessories: "accessory" })[item.category];

  // Every single pinned piece, in every kind of weather, gives a rule-following look.
  for (const pin of closet) {
    for (const pack of ["Warm", "Cold", "Year-round"]) {
      for (const part of ["day", "evening"]) {
        const out = looks.completeLook({ [slotOf(pin)]: pin }, closet, { pack, part, now: Monday });
        const where = `[pinned ${pin.name}, ${pack}, ${part}] ${label(out)}`;
        check(`pinned piece is kept: ${where}`, pieces(out).some((p) => p.id === pin.id));
        check(`completed look is coherent: ${where}`, looks.lookIsCoherent(out));
        const ps = pieces(out);
        check(`no sporty with dressy: ${where}`, !(ps.some((p) => SPORTY.test(p.name)) && ps.some((p) => DRESSY.test(p.name))));
        const core = [out.top, out.bottom, out.shoes].filter(Boolean).map((p) => attrs.getAttributes(p).formality);
        check(`formality gap within 2.5: ${where}`, Math.max(...core) - Math.min(...core) <= 2.5, core.join(","));
        check(`dress worn alone: ${where}`, !(out.top?.category === "Dresses" && out.bottom && pin.category !== "Bottoms"));
      }
    }
  }

  // The reported case: sneakers must not be dressed up with a dress shirt.
  const sneakers = byName(/White Sneakers/);
  for (const part of ["day", "evening"]) {
    const out = looks.completeLook({ shoes: sneakers }, closet, { pack: "Year-round", part, now: Monday });
    check(`sneakers get a casual top (${part})`, !/Poplin|Blouse|Silk/.test(out.top?.name ?? ""), label(out));
    check(`sneakers get casual bottoms (${part})`, !/Tailored|Pleated/.test(out.bottom?.name ?? ""), label(out));
  }
  const dressShirt = byName(/White Poplin Shirt/);
  const withShirt = looks.completeLook({ top: dressShirt }, closet, { pack: "Year-round", now: Monday });
  check("a dress shirt gets dressy shoes, not sneakers", withShirt.shoes && /Loafers|Boots/.test(withShirt.shoes.name), label(withShirt));

  // Pins are never overwritten and excluded pieces are never picked.
  const excluded = new Set(closet.filter((i) => /Loafers|Boots/.test(i.name)).map((i) => i.id));
  const noDressy = looks.completeLook({ top: dressShirt }, closet, { pack: "Year-round", exclude: excluded, now: Monday });
  check("excluded pieces are not picked", pieces(noDressy).every((p) => !excluded.has(p.id) || p.id === dressShirt.id), label(noDressy));
  check("pinned shirt is kept when shoes are limited", noDressy.top?.id === dressShirt.id);

  // Pinned pieces that clash are left exactly as chosen.
  const clash = looks.completeLook({ top: byName(/Silk Blouse/), bottom: byName(/Leggings/) }, closet, { now: Monday });
  check("clashing pins stay as chosen", clash.top?.name === "Silk Blouse" && clash.bottom?.name === "Running Leggings" && !clash.shoes, label(clash));

  // Days vary: five days do not repeat one outfit.
  const reuse = new Map();
  const tops = new Set();
  for (let day = 0; day < 5; day += 1) {
    const out = looks.completeLook({}, closet, { pack: "Year-round", reuse, now: Monday });
    tops.add(out.top?.id);
    for (const p of pieces(out)) reuse.set(p.id, (reuse.get(p.id) ?? 0) + 1);
  }
  check("five trip days use different tops", tops.size >= 4, `${tops.size} different`);
  check("nothing in the pool gives an empty look", pieces(looks.completeLook({}, [], {})).length === 0);

  // Wet days get a layer, warm dry days do not.
  const wet = looks.completeLook({}, closet, { pack: "Warm", wantOuter: true, now: Monday });
  check("rain adds an outer layer", Boolean(wet.outer), label(wet));
  const hot = looks.completeLook({}, closet, { pack: "Warm", now: Monday });
  check("warm dry day has no outer layer", !hot.outer, label(hot));
}

// 13. A wishlist entry carries everything the closet needs.
{
  const wish = require(path.join(lib, "wish-details.ts"));
  const cases = [
    { title: "Cashmere Crewneck Sweater in Camel", url: "https://shop.example/a", want: { category: "Sweaters", season: "Cold", color: "Camel" } },
    { title: "Leather Ankle Boots - Black | Net-a-Porter", url: "https://www.net-a-porter.com/x", want: { category: "Shoes", season: "Cold", color: "Black" } },
    { title: "Linen Wide-Leg Trousers Ivory", url: "https://shop.example/b", want: { category: "Bottoms", season: "Warm", color: "Ivory" } },
    { title: "Silk Slip Dress", description: "Cut from silk satin, available in emerald green.", url: "https://shop.example/c", want: { category: "Dresses", color: "Green" } },
    { title: "Gold Hoop Earrings", url: "https://shop.example/d", want: { category: "Accessories", color: "Gold" } },
    { title: "Wool Blazer", description: "Pairs with sneakers, a tee and boots for off-duty days.", url: "https://shop.example/e", want: { category: "Outerwear", season: "Cold" } },
    { title: "Canvas Sneakers", description: "Shown with black jeans.", url: "https://shop.example/f", want: { category: "Shoes" } },
  ];
  for (const c of cases) {
    const d = wish.inferWishDetails(c);
    for (const [key, value] of Object.entries(c.want)) check(`${c.title}: ${key} is ${value}`, d[key] === value, `got ${d[key]}`);
    check(`${c.title}: has ratings`, d.attributes && d.attributes.formality >= 1 && d.attributes.formality <= 5 && d.attributes.warmth >= 1, JSON.stringify(d.attributes));
    check(`${c.title}: marked as a guess`, d.source === "rules");
  }
  check("description does not choose the colour over the title", wish.guessColor("Black Tee", "Also in white and red") === "Black");
  check("no colour is reported as missing", wish.missingWishFields(wish.inferWishDetails({ title: "Wrap Top", url: "https://x.example" })).includes("colour"));
  check("trailing site name is removed", wish.cleanProductTitle("Leather Ankle Boots - Black | Net-a-Porter", "https://www.net-a-porter.com/p", undefined) === "Leather Ankle Boots - Black");
  check("trailing brand is removed", wish.cleanProductTitle("Wool Coat - Toteme", "https://shop.example/x", "Toteme") === "Wool Coat");
  check("product colour in the title is kept", wish.cleanProductTitle("Wool Coat - Camel", "https://shop.example/x", "Toteme") === "Wool Coat - Camel");
  check("long titles are shortened", wish.cleanProductTitle("A".repeat(300)).length === 90);
  check("a link as a title is not mangled", wish.cleanProductTitle("https://shop.example/x?y=1").startsWith("https://"));
  check("cache helpers are safe without a browser", wish.applyWishExtras([{ id: "w1", url: "u", title: "t", createdAt: 0 }]).length === 1);
}

// 14. The style dial steers the engine.
{
  const base = looks.profilePrefs({ boldness: 3 });
  check("automatic pattern setting keeps the default", looks.profilePrefs({ boldness: 3, patternTolerance: 2 }).patternLimit === base.patternLimit);
  check("solids only allows no patterned pieces", looks.profilePrefs({ patternTolerance: 1 }).patternLimit === 0);
  check("loves pattern allows more", looks.profilePrefs({ patternTolerance: 3 }).patternLimit >= 2);
  check("the dial wins over a minimalist identity", looks.profilePrefs({ styleIdentities: ["Minimalist"], patternTolerance: 3 }).patternPenalty === 0);
  check("no dial means no shift", looks.profilePrefs({}).formalityShift === 0);
  check("polished shifts the target up", looks.profilePrefs({ dressLevel: 2 }).formalityShift > 0);
  check("relaxed shifts the target down", looks.profilePrefs({ dressLevel: -2 }).formalityShift < 0);
  check("out-of-range dial values are clamped", looks.profilePrefs({ dressLevel: 99 }).formalityShift === looks.profilePrefs({ dressLevel: 2 }).formalityShift);

  const patterned = (o) => [o.outer, o.top, o.bottom].filter((p) => p && attrs.getAttributes(p).pattern !== "solid").length;
  const solidPrefs = looks.profilePrefs({ patternTolerance: 1 });
  let patternedLooks = 0;
  let total = 0;
  for (let seed = 0; seed < 12; seed += 1) {
    for (const o of looks.buildOutfits(closet, seed, undefined, undefined, { prefs: solidPrefs, now: Monday })) {
      total += 1;
      if (patterned(o) > 0) patternedLooks += 1;
    }
  }
  check("solids only gives solid looks when the closet has them", total > 0 && patternedLooks === 0, `${patternedLooks}/${total} patterned`);

  const avgFormality = (prefs) => {
    let sum = 0;
    let count = 0;
    for (let seed = 0; seed < 12; seed += 1) {
      for (const o of looks.buildOutfits(closet, seed, undefined, undefined, { prefs, now: Monday })) {
        sum += o.formality;
        count += 1;
      }
    }
    return sum / count;
  };
  const relaxed = avgFormality(looks.profilePrefs({ dressLevel: -2 }));
  const polished = avgFormality(looks.profilePrefs({ dressLevel: 2 }));
  check("the polish dial changes how dressed up looks are", polished > relaxed, `relaxed ${relaxed.toFixed(2)}, polished ${polished.toFixed(2)}`);
}

// 15. "Not for me" reasons teach different things.
{
  const reasons = require(path.join(lib, "look-reasons.ts"));
  const { NO_LEARNED } = signalsLib;
  const byName = (re) => closet.find((c) => re.test(c.name));
  const look = { top: byName(/Floral Camisole/), bottom: byName(/Pleated Midi Skirt/), shoes: byName(/Leather Sandals/) };

  check("no reasons learn nothing", !reasons.hasLearned(reasons.applyReasons(NO_LEARNED, look, [])));
  check("input is not changed", reasons.applyReasons(NO_LEARNED, look, ["too-formal"]) !== NO_LEARNED && NO_LEARNED.formality === 0);
  check("too formal aims lower", reasons.applyReasons(NO_LEARNED, look, ["too-formal"]).formality < 0);
  check("too casual aims higher", reasons.applyReasons(NO_LEARNED, look, ["too-casual"]).formality > 0);
  let many = NO_LEARNED;
  for (let i = 0; i < 20; i += 1) many = reasons.applyReasons(many, look, ["too-formal"]);
  check("formality learning is capped", many.formality === -1, String(many.formality));
  check("a pair of opposite taps cancels out", reasons.applyReasons(reasons.applyReasons(NO_LEARNED, look, ["too-formal"]), look, ["too-casual"]).formality === 0);
  check("repeating a reason in one tap counts once", reasons.applyReasons(NO_LEARNED, look, ["too-formal", "too-formal"]).formality === -0.25);

  check("too warm is learned for the current weather", reasons.applyReasons(NO_LEARNED, look, ["too-warm"], "Warm").warmth.Warm < 0);
  check("not warm enough is learned for the current weather", reasons.applyReasons(NO_LEARNED, look, ["not-warm-enough"], "Cold").warmth.Cold > 0);
  check("warmth is not learned without known weather", !reasons.hasLearned(reasons.applyReasons(NO_LEARNED, look, ["too-warm"])));
  check("warmth is not learned for year-round", !reasons.hasLearned(reasons.applyReasons(NO_LEARNED, look, ["too-warm"], "Year-round")));
  check("warmth said in summer leaves winter alone", (reasons.applyReasons(NO_LEARNED, look, ["too-warm"], "Warm").warmth.Cold ?? 0) === 0);

  check("too busy is counted", reasons.applyReasons(NO_LEARNED, look, ["too-busy"]).busy === 1);
  check("shoes are marked individually", reasons.applyReasons(NO_LEARNED, look, ["shoes"]).items[look.shoes.id] === 1);
  const clash = reasons.applyReasons(NO_LEARNED, look, ["colours-clash"]).clashes;
  check("a clash is recorded between accent colours", Object.keys(clash).length === 1, JSON.stringify(clash));
  const neutralLook = { top: byName(/White Poplin Shirt/), bottom: byName(/Tailored Trousers/), shoes: byName(/Leather Loafers/) };
  check("neutrals are never called a clash", Object.keys(reasons.applyReasons(NO_LEARNED, neutralLook, ["colours-clash"]).clashes).length === 0);

  check("no reason counts in full", reasons.pairingWeight([]) === 1);
  check("a context reason counts half", reasons.pairingWeight(["too-formal", "too-warm"]) === 0.5);
  check("a taste reason counts in full", reasons.pairingWeight(["too-formal", "not-my-style"]) === 1);

  // The learned values reach the engine.
  const formalLearned = { ...NO_LEARNED, formality: -1 };
  check("learned formality shifts the target", looks.profilePrefs({}, formalLearned).formalityShift === -1);
  check("the dial and the learned shift add up", Math.abs(looks.profilePrefs({ dressLevel: 1 }, formalLearned).formalityShift - (-0.6)) < 1e-9);
  check("the combined shift is capped", looks.profilePrefs({ dressLevel: -2 }, { ...NO_LEARNED, formality: -1 }).formalityShift >= -1.6);
  check("busy raises the pattern penalty", looks.profilePrefs({}, { ...NO_LEARNED, busy: 2 }).patternPenalty === 3);
  check("clashes become penalties", looks.profilePrefs({}, { ...NO_LEARNED, clashes: { "green|pink": 2 } }).clashPenalties.get("green|pink") === 8);
  check("warmth shifts reach the prefs", looks.profilePrefs({}, { ...NO_LEARNED, warmth: { Warm: -0.5 } }).warmthShift.Warm === -0.5);

  const avg = (prefs, pack) => {
    let sum = 0;
    let count = 0;
    for (let seed = 0; seed < 12; seed += 1) {
      for (const o of looks.buildOutfits(closet, seed, pack, undefined, { prefs, now: Monday })) {
        sum += o.formality;
        count += 1;
      }
    }
    return sum / count;
  };
  check("learning 'too formal' makes looks less formal", avg(looks.profilePrefs({}, { ...NO_LEARNED, formality: -1 })) < avg(looks.profilePrefs({})));

  const countWith = (prefs) => {
    let n = 0;
    for (let seed = 0; seed < 12; seed += 1) {
      for (const o of looks.buildOutfits(closet, seed, "Warm", undefined, { prefs, now: Monday })) {
        const colours = new Set([o.top, o.bottom, o.shoes, o.outer].filter(Boolean).map((p) => looks.colorFamily(p.color)));
        if (colours.has("pink") && colours.has("green")) n += 1;
      }
    }
    return n;
  };
  const clashed = countWith(looks.profilePrefs({}, { ...NO_LEARNED, clashes: { "green|pink": 3 } }));
  check("a flagged clash appears no more often", clashed <= countWith(looks.profilePrefs({})));

  // Piece-level dislikes lower that piece's score.
  const withItem = signalsLib.buildSignals({ hearted: [], wearEntries: [], dislikes: {}, itemDislikes: { [look.shoes.id]: 2 }, items: closet, now: Monday });
  const withoutItem = signalsLib.buildSignals({ hearted: [], wearEntries: [], dislikes: {}, items: closet, now: Monday });
  check("a disliked piece is marked down by 8", Math.abs((withoutItem.items.get(look.shoes.id) ?? 0) - (withItem.items.get(look.shoes.id) ?? 0) - 8) < 1e-9);

  // The feedback store records reasons and forgets them on request.
  const fb = require(path.join(lib, "look-feedback.ts"));
  fb.lookFeedback.clear();
  fb.lookFeedback.dislike(look, ["too-formal"], "Warm");
  const afterContext = fb.lookFeedback.get();
  const key = signalsLib.pairKey(look.top.id, look.bottom.id);
  check("a context reason marks the pairing lightly", afterContext.dislikes[key] === 0.5, String(afterContext.dislikes[key]));
  check("the reason is learned", afterContext.learned.formality < 0);
  fb.lookFeedback.dislike(look, []);
  check("no reason marks the pairing fully", fb.lookFeedback.get().dislikes[key] === 1.5, String(fb.lookFeedback.get().dislikes[key]));
  fb.lookFeedback.clear();
  check("forgetting clears reasons and dislikes", Object.keys(fb.lookFeedback.get().dislikes).length === 0 && !reasons.hasLearned(fb.lookFeedback.get().learned));
}

// 16. The taste summary reads like a person wrote it.
{
  const summaryLib = require(path.join(lib, "taste-summary.ts"));
  const tasteLib2 = require(path.join(lib, "look-taste.ts"));
  const { NO_LEARNED, EMPTY_TASTE } = signalsLib;
  const base = { profile: {}, taste: EMPTY_TASTE, learned: NO_LEARNED, items: closet, wearCounts: {}, wornDays: 0, heartedCount: 0 };

  check("joinWords: one", summaryLib.joinWords(["a"]) === "a");
  check("joinWords: two", summaryLib.joinWords(["a", "b"]) === "a and b");
  check("joinWords: three", summaryLib.joinWords(["a", "b", "c"]) === "a, b and c");
  check("joinWords: none", summaryLib.joinWords([]) === "");

  const fresh = summaryLib.buildTasteSummary(base);
  check("a new user gets the new stage", fresh.stage === "new");
  check("a new user still gets a sentence", /balanced/i.test(fresh.intro), fresh.intro);
  check("a new user has no made-up points", fresh.points.length === 0);

  const styled = summaryLib.buildTasteSummary({
    ...base,
    profile: { styleIdentities: ["Classic & timeless", "Minimalist", "Bohemian"], boldness: 2, patternTolerance: 1, dressLevel: 1, colors: ["Neutrals"], avoidColors: "Neon" },
  });
  check("identities lead the summary", styled.intro.startsWith("You lean classic & timeless and minimalist."), styled.intro);
  check("the dial is described", /keep colour quiet, stay with solids and dress on the polished side\./.test(styled.intro), styled.intro);
  const colourPoint = styled.points.find((p) => p.label === "Colour");
  check("palette and avoided colours are mentioned", colourPoint && /neutrals/.test(colourPoint.text) && /neon/.test(colourPoint.text), JSON.stringify(colourPoint));

  const byName = (re) => closet.find((c) => re.test(c.name));
  const navy = byName(/Striped Linen Tee/);
  const taste = tasteLib2.buildTaste({ hearted: [{ itemIds: [navy.id] }, { itemIds: [navy.id] }], wearEntries: [], dislikes: {}, items: closet, now: Monday });
  const behaved = summaryLib.buildTasteSummary({
    ...base,
    taste,
    wearCounts: { [byName(/White Poplin Shirt/).id]: 5, [byName(/Dark Denim Jeans/).id]: 3, [byName(/Black Tee/).id]: 1 },
    wornDays: 4,
    heartedCount: 2,
  });
  const behaviourColour = behaved.points.find((p) => p.label === "Colour");
  check("hearts show up as a colour", behaviourColour && /navy/.test(behaviourColour.text), JSON.stringify(behaviourColour));
  const goTo = behaved.points.find((p) => p.label === "Go-to pieces");
  check("most-worn pieces are named", goTo && /White Poplin Shirt and Dark Denim Jeans/.test(goTo.text), JSON.stringify(goTo));
  check("a piece worn once is not a go-to", goTo && !/Black Tee/.test(goTo.text));
  check("some behaviour means the learning stage", behaved.stage === "learning");

  const shoe = byName(/Leather Sandals/);
  const learned = { formality: -0.5, warmth: { Warm: -1 }, busy: 1, clashes: { "green|pink": 2 }, items: { [shoe.id]: 1 } };
  const taught = summaryLib.buildTasteSummary({ ...base, learned });
  const fbPoint = taught.points.find((p) => p.label === "From your feedback");
  check("feedback is described", fbPoint && /too formal/.test(fbPoint.text) && /warm days/.test(fbPoint.text) && /Busy looks/.test(fbPoint.text) && /green with pink/.test(fbPoint.text) && /Leather Sandals/.test(fbPoint.text), JSON.stringify(fbPoint));
  check("learned feedback leaves the new stage", taught.stage === "learning");
  const tiny = summaryLib.buildTasteSummary({ ...base, learned: { ...NO_LEARNED, formality: -0.1 } });
  check("a tiny nudge is not announced", !tiny.points.some((p) => p.label === "From your feedback"));
  check("the established stage needs real evidence", summaryLib.buildTasteSummary({ ...base, wornDays: 10, heartedCount: 6 }).stage === "established");
}

// 17. Shopping suggestions match who is shopping.
{
  const shop = require(path.join(lib, "shop-fit.ts"));
  check("a dress is women's", shop.cutOfText("Floral Midi Dress") === "women");
  check("a women's title is women's", shop.cutOfText("Women’s Leather Loafer") === "women");
  check("a men's title is men's", shop.cutOfText("Men's Chino") === "men");
  check("a kitten heel is women's", shop.cutOfText("Metallic Kitten-Heel Mule") === "women");
  check("a plain belt has no cut", shop.cutOfText("Slim Leather Belt") === null);
  check("a plain knit has no cut", shop.cutOfText("Burgundy Fine-Gauge Knit") === null);

  // Men's shopper: no women's pieces, men's and neutral pieces are fine.
  check("men's shopper keeps men's pieces", shop.eligibleFor("men", "men", "Chino") === true);
  check("men's shopper keeps neutral pieces", shop.eligibleFor("men", undefined, "Slim Leather Belt") === true);
  check("men's shopper drops a women's catalog piece", shop.eligibleFor("men", "women", "Baroque Pearl Pendant") === false);
  check("men's shopper drops a women's live result by its title", shop.eligibleFor("men", undefined, "Silk Slip Dress") === false);

  // Women's shopper is the mirror image.
  check("women's shopper drops a men's piece", shop.eligibleFor("women", "men", "Chino") === false);
  check("women's shopper keeps women's pieces", shop.eligibleFor("women", "women", "Baroque Pearl Pendant") === true);

  // Everyone sees everything.
  check("everyone sees women's pieces", shop.eligibleFor("everyone", "women", "Baroque Pearl Pendant") === true);
  check("everyone sees men's pieces", shop.eligibleFor("everyone", "men", "Chino") === true);

  // Not chosen yet: no gendered pieces at all, either way.
  check("unset drops women's pieces", shop.eligibleFor("", "women", "Baroque Pearl Pendant") === false);
  check("unset drops men's pieces", shop.eligibleFor("", "men", "Chino") === false);
  check("unset keeps neutral pieces", shop.eligibleFor("", undefined, "Burgundy Fine-Gauge Knit") === true);
  check("a women's title is dropped even without a tag", shop.eligibleFor("men", undefined, "Pleated Midi Skirt") === false);

  check("men's search adds men's", shop.shopQueryTerm("men") === "men's");
  check("women's search adds women's", shop.shopQueryTerm("women") === "women's");
  check("everyone and unset add nothing", shop.shopQueryTerm("everyone") === "" && shop.shopQueryTerm("") === "" && shop.shopQueryTerm(undefined) === "");

  // The fixed catalog: the pieces that are clearly for women carry the tag.
  const catalogSrc = fs.readFileSync(path.join(lib, "suggestions.ts"), "utf8");
  const tagged = (catalogSrc.match(/cut: "women"/g) || []).length;
  check("seven women's catalog pieces are tagged", tagged === 7, `tagged ${tagged}`);
  check("the catalog type allows a cut", /cut\?: Cut;/.test(catalogSrc));
}

// 18. Dressiness of the garments a wedding search shows, and the wedding fallback.
{
  const at = (name, category, extra = {}) => ({ id: `w${name}`, name, category, color: "black", season: "Year-round", image: "", createdAt: 0, ...extra });
  const six = [
    at("Jogger Pants", "Bottoms"), at("Blue Denim Jeans", "Bottoms"), at("Suede Chelsea Boots", "Shoes"),
    at("Chelsea Boots", "Shoes"), at("Button-Down Shirt", "Tops"), at("Sailboat Print Button-Down Shirt", "Tops"),
  ];
  const f = (item) => attrs.deriveAttributes(item).formality;
  check("joggers are loungewear (1)", f(six[0]) === 1, String(f(six[0])));
  check("jeans are casual (2)", f(six[1]) === 2, String(f(six[1])));
  check("Chelsea boots are smart casual (3), suede too", f(six[2]) === 3 && f(six[3]) === 3, `${f(six[2])}, ${f(six[3])}`);
  check("a plain button-down is not formal (2.5)", f(six[4]) === 2.5, String(f(six[4])));
  check("a printed button-down reads more casual (2)", f(six[5]) === 2, String(f(six[5])));
  check("a dress shirt is still formal", f(at("Poplin Dress Shirt", "Tops")) >= 3.5);

  const wedding = occasion.matchOccasion("October wedding", six, { location: "Paris", timeOfYear: "Fall" });
  const names = wedding.results.map((i) => i.name).sort();
  check("wedding keeps only pieces at smart casual or above", names.join("|") === "Chelsea Boots|Suede Chelsea Boots", names.join("|"));
  check("wedding floor is 3", wedding.minFormality === 3);
  check("the label names the place", wedding.intent === "October wedding in Paris", wedding.intent);
  check("fall asks for a layer", wedding.wantsLayer === true);
  check("answer says it is a quick match", /Quick match/.test(wedding.answer), wedding.answer);
  check("answer does not claim certainty", !/^Yes/.test(wedding.answer));
  check("answer names what is missing, in a list", /light on a top, a bottom and a layer/.test(wedding.answer), wedding.answer);

  const dressy = [...six, at("Black Tailored Trousers", "Bottoms", { attributes: attrs.deriveAttributes({ name: "Black Tailored Trousers", category: "Bottoms", season: "Year-round" }) }), at("Ivory Silk Blouse", "Tops", { color: "ivory" }), at("Camel Wool Coat", "Outerwear", { season: "Cold" })];
  const full = occasion.matchOccasion("October wedding", dressy, { location: "Paris", timeOfYear: "Fall" });
  check("a layer in the closet covers fall", full.results.some((i) => i.category === "Outerwear"));
  check("answer does not ask for a layer it has", !/layer/.test(full.answer), full.answer);

  const empty = occasion.matchOccasion("October wedding", [six[0], six[1], six[5]], {});
  check("nothing dressy says so", empty.results.length === 0 && /dressy enough/.test(empty.answer), empty.answer);

  // A piece's own AI rating beats the name guess.
  const aiRated = at("Denim Dress Trousers", "Bottoms", { attributes: { formality: 4, pattern: "solid", warmth: 3, fit: "regular", source: "ai" } });
  check("an AI rating is trusted over the name", occasion.matchOccasion("wedding", [aiRated]).results.length === 1);

  // Other occasions are unchanged: a brunch still uses jeans and joggers.
  const brunch = occasion.matchOccasion("brunch", six);
  check("brunch still uses casual pieces", brunch.minFormality === null && brunch.results.some((i) => /Jeans|Jogger/.test(i.name)));
}

console.log(`${checks - failures}/${checks} checks passed`);
if (failures) process.exit(1);

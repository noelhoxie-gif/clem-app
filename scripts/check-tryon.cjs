// Checks the virtual try-on pilot: `npm run test:tryon`.
// Loads the TypeScript directly and replaces fetch with fakes, so it makes no network calls and
// costs nothing. Nothing here calls Gemini or Supabase.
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
const render = require(path.join(root, "api", "look-render.ts"));
const core = require(path.join(root, "src", "lib", "vesti", "tryon-core.ts"));

let failures = 0;
let checks = 0;
function check(name, ok, detail) {
  checks += 1;
  if (!ok) {
    failures += 1;
    console.error(`FAIL  ${name}${detail ? `\n      ${detail}` : ""}`);
  }
}

async function expectReject(name, fn, status) {
  try {
    await fn();
    check(name, false, "did not throw");
  } catch (err) {
    check(name, err.status === status || (status === undefined && err instanceof Error), `got ${err.status ?? err.message}`);
  }
}

// A real-looking JPEG and PNG header followed by filler bytes, as base64 data URLs.
function image(mime, size) {
  const header = mime === "image/png"
    ? Buffer.from("89504e470d0a1a0a", "hex")
    : Buffer.from([0xff, 0xd8, 0xff, 0xe0]);
  const body = Buffer.alloc(Math.max(0, size - header.length), 7);
  return `data:${mime};base64,${Buffer.concat([header, body]).toString("base64")}`;
}
const JPEG = image("image/jpeg", 2000);
const PIECE = image("image/jpeg", 1500);

(async () => {
// ── Validation ───────────────────────────────────────────────────────────────

{
  const ok = render.parseRenderRequest({
    personImage: JPEG,
    pieces: [{ image: PIECE, label: "  Black   Loafers\n(Shoes)  " }],
  });
  check("a valid request is accepted", ok.pieces.length === 1 && ok.person.mimeType === "image/jpeg");
  check("labels are cleaned of line breaks and extra spaces", ok.pieces[0].label === "Black Loafers (Shoes)", ok.pieces[0].label);
  check("bytes are passed on without their header", !ok.person.data.startsWith("data:"));

  const longLabel = render.cleanLabel("x".repeat(300));
  check("long labels are capped", longLabel.length === 80);
  check("an empty label gets a plain fallback", render.cleanLabel("   ") === "Clothing item");
  check("a non-string label gets a plain fallback", render.cleanLabel(42) === "Clothing item");
}

{
  const piece = { image: PIECE, label: "Top" };
  await expectReject("a missing person photo is rejected", () => render.parseRenderRequest({ pieces: [piece] }), 400);
  await expectReject("a person photo that is not a data URL is rejected", () => render.parseRenderRequest({ personImage: "https://x.example/a.jpg", pieces: [piece] }), 400);
  await expectReject("a request with no pieces is rejected", () => render.parseRenderRequest({ personImage: JPEG, pieces: [] }), 400);
  await expectReject("a request with six pieces is rejected", () => render.parseRenderRequest({ personImage: JPEG, pieces: Array(6).fill(piece) }), 400);
  await expectReject("invalid base64 is rejected", () => render.parseRenderRequest({ personImage: "data:image/jpeg;base64,@@@@", pieces: [piece] }), 400);
  await expectReject("a PNG labelled as JPEG is rejected", () => render.parseRenderRequest({ personImage: `data:image/jpeg;base64,${Buffer.from("89504e470d0a1a0a00", "hex").toString("base64")}`, pieces: [piece] }), 400);
  await expectReject("a file that is not an image is rejected", () => render.parseRenderRequest({ personImage: `data:image/jpeg;base64,${Buffer.from("hello world").toString("base64")}`, pieces: [piece] }), 400);
  await expectReject("a person photo over 1.2MB is rejected", () => render.parseRenderRequest({ personImage: image("image/jpeg", 1_300_000), pieces: [piece] }), 413);
  await expectReject("a piece over 300KB is rejected", () => render.parseRenderRequest({ personImage: JPEG, pieces: [{ image: image("image/jpeg", 310_000), label: "Big" }] }), 413);
  await expectReject("a non-object body is rejected", () => render.parseRenderRequest("nope"), 400);
  check("a piece entry that is not an object is rejected by its missing image", (() => { try { render.parseRenderRequest({ personImage: JPEG, pieces: [null] }); return false; } catch (e) { return e.status === 400; } })());
}

// ── Prompt and request shape ─────────────────────────────────────────────────

{
  const labels = ["Black Loafers (Shoes)", "White Shirt (Tops)", "Navy Trousers (Bottoms)"];
  const prompt = render.buildRenderPrompt(labels);
  const positions = labels.map((l) => prompt.indexOf(l));
  check("every label is in the prompt", positions.every((p) => p >= 0));
  check("labels are listed in order", positions[0] < positions[1] && positions[1] < positions[2]);
  check("the prompt keeps the person's face and body unchanged", /same face, hair, skin tone, body shape/.test(prompt));
  check("the prompt forbids extra accessories", /Do not add any other clothing, jewellery or accessories/.test(prompt));

  const req = render.parseRenderRequest({
    personImage: JPEG,
    pieces: labels.map((label) => ({ image: PIECE, label })),
  });
  const body = render.renderRequestBody(req, prompt, "gemini-3.1-flash-image");
  const parts = body.contents[0].parts;
  check("parts are: prompt, person, then a label and photo per piece", parts.length === 3 + 2 * labels.length, `got ${parts.length}`);
  check("the person photo comes right after its label", parts[2].inline_data !== undefined && parts[1].text === "Person:");
  check("each piece label sits before its photo", parts[3].text === "Piece 1: Black Loafers (Shoes)" && parts[4].inline_data !== undefined);
  check("Gemini 3 is asked for 1K output", body.generationConfig.imageConfig?.imageSize === "1K");
  check("the image model is asked to return images", body.generationConfig.responseModalities.includes("IMAGE"));
  const legacy = render.renderRequestBody(req, prompt, "gemini-2.5-flash-image");
  check("other models do not get the 1K setting", legacy.generationConfig.imageConfig === undefined);
}

// ── Gemini responses ─────────────────────────────────────────────────────────

const KEY = "test-key-not-real";
const sample = () => render.parseRenderRequest({ personImage: JPEG, pieces: [{ image: PIECE, label: "Top" }] });
const fakeFetch = (status, json, text) => async () => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => json,
  text: async () => text ?? JSON.stringify(json),
});

  const okImage = { candidates: [{ content: { parts: [{ inlineData: { mimeType: "image/png", data: "QUJD" } }] } }] };
  const url = await render.callGeminiRender(fakeFetch(200, okImage), KEY, "gemini-3.1-flash-image", sample(), "p");
  check("a returned image becomes a data URL", url === "data:image/png;base64,QUJD", url.slice(0, 40));

  const snake = { candidates: [{ content: { parts: [{ inline_data: { mime_type: "image/jpeg", data: "QUJD" } }] } }] };
  const snakeUrl = await render.callGeminiRender(fakeFetch(200, snake), KEY, "m", sample(), "p");
  check("the snake_case image shape is also read", snakeUrl.startsWith("data:image/jpeg;base64,"));

  const thought = { candidates: [{ content: { parts: [{ thought: true, inlineData: { mimeType: "image/png", data: "AAAA" } }, { inlineData: { mimeType: "image/png", data: "QUJD" } }] } }] };
  const picked = await render.callGeminiRender(fakeFetch(200, thought), KEY, "m", sample(), "p");
  check("thinking images are skipped", picked.endsWith("QUJD"));

  const expectRender = async (name, res, status) => {
    try {
      await render.callGeminiRender(res, KEY, "m", sample(), "p");
      check(name, false, "did not throw");
    } catch (err) {
      check(name, err.status === status, `got ${err.status} ${err.message}`);
      check(`${name}: key is not echoed`, !String(err.message).includes(KEY));
    }
  };
  await expectRender("a 429 from Gemini is passed on as busy", fakeFetch(429, {}, "quota"), 429);
  await expectRender("an upstream error is a 502", fakeFetch(500, {}, `boom ${KEY}`), 502);
  await expectRender("a blocked image is a 422 with a plain message", fakeFetch(200, { promptFeedback: { blockReason: "SAFETY" } }), 422);
  await expectRender("a response with no image and STOP is a 422", fakeFetch(200, { candidates: [{ finishReason: "STOP", content: { parts: [{ text: "no" }] } }] }), 422);
  await expectRender("a response with no image and an odd reason is a 502", fakeFetch(200, { candidates: [{ finishReason: "OTHER", content: { parts: [] } }] }), 502);
  await expectRender("a response that is not JSON is a 502", fakeFetch(200, null), 502);
  await expectRender("a network failure is a 502", async () => { throw new TypeError("offline"); }, 502);

  // ── Auth, rate limit and the full handler (fake fetch for Supabase and Gemini) ──

  check("a bearer token is read", render.bearerToken("Bearer abc.def") === "abc.def");
  check("a missing bearer token is null", render.bearerToken(undefined) === null);

  const USER = "9f1d5c2e-1a2b-4c3d-8e4f-5a6b7c8d9e0f";
  const cfg = { supabaseUrl: "https://example.supabase.co", anonKey: "anon-test" };
  check("the anon key cannot stand in for a user", await render.verifyUser(async () => { throw new Error("should not call"); }, cfg, "anon-test").then(() => false, (e) => e.status === 401));
  check("a valid session resolves to the user id", (await render.verifyUser(fakeFetch(200, { id: USER }), cfg, "tok")) === USER);
  check("a bad session is rejected", await render.verifyUser(fakeFetch(401, {}), cfg, "tok").then(() => false, (e) => e.status === 401));

  const limitUser = "limit-test";
  let allowed = 0;
  for (let i = 0; i < 8; i += 1) if (render.allowRequest(limitUser, 1_000_000)) allowed += 1;
  check("six renders per minute are allowed", allowed === 6, `allowed ${allowed}`);
  check("the window resets after a minute", render.allowRequest(limitUser, 1_000_000 + 60_001));

  // Full handler, with env and fetch faked.
  const realFetch = global.fetch;
  const realEnv = { ...process.env };
  const runHandler = async ({ headers = {}, body, method = "POST", envOverride = {} }) => {
    const res = {
      statusCode: 200,
      payload: undefined,
      headers: {},
      setHeader(n, v) { this.headers[n] = v; },
      status(code) { this.statusCode = code; return { end: () => res, json: (p) => { res.payload = p; return res; } }; },
    };
    Object.assign(process.env, { GEMINI_API_KEY: KEY, SUPABASE_URL: cfg.supabaseUrl, SUPABASE_ANON_KEY: cfg.anonKey }, envOverride);
    global.fetch = async (url, init = {}) => {
      if (String(url).includes("/auth/v1/user")) return fakeFetch(200, { id: USER })();
      if (String(url).includes("generativelanguage")) return fakeFetch(200, okImage)();
      throw new Error(`unexpected fetch ${url}`);
    };
    try {
      await render.default({ method, headers, body }, res);
    } finally {
      global.fetch = realFetch;
      process.env = { ...realEnv };
    }
    return res;
  };

  const auth = { authorization: "Bearer user-token" };
  const good = { personImage: JPEG, pieces: [{ image: PIECE, label: "Top" }] };
  const ok200 = await runHandler({ headers: auth, body: good });
  check("the handler returns the drawn image", ok200.statusCode === 200 && ok200.payload.imageData === "data:image/png;base64,QUJD", JSON.stringify(ok200.payload).slice(0, 80));
  check("CORS allows the app origin", (await runHandler({ headers: { origin: "https://clemcloset.online", ...auth }, body: good })).headers["Access-Control-Allow-Origin"] === "https://clemcloset.online");
  const noAuth = await runHandler({ headers: {}, body: good });
  check("no sign-in is a 401", noAuth.statusCode === 401);
  const wrongMethod = await runHandler({ method: "GET", headers: auth, body: good });
  check("GET is a 405", wrongMethod.statusCode === 405);
  const badBody = await runHandler({ headers: auth, body: { pieces: [] } });
  check("a bad body is a 400", badBody.statusCode === 400, JSON.stringify(badBody.payload));
  const notConfigured = await runHandler({ headers: auth, body: good, envOverride: { GEMINI_API_KEY: "", VITE_GEMINI_API_KEY: "" } });
  check("missing server key is a 500 without details", notConfigured.statusCode === 500 && !JSON.stringify(notConfigured.payload).includes("GEMINI"));

  // ── Client-side helpers ──────────────────────────────────────────────────────

  check("a piece label includes its category", core.pieceLabel({ id: "1", name: "  Leather   Loafers ", category: "Shoes" }) === "Leather Loafers (Shoes)");
  check("a piece without a category is just its name", core.pieceLabel({ id: "1", name: "Scarf" }) === "Scarf");
  check("an unnamed piece gets a fallback", core.pieceLabel({ id: "1", name: "  " }) === "Clothing item");

  const photoA = image("image/jpeg", 40_000);
  const photoB = image("image/jpeg", 40_001);
  check("the same pieces in another order share a key", core.tryOnKey(["b", "a"], photoA) === core.tryOnKey(["a", "b"], photoA));
  check("a different piece makes a different key", core.tryOnKey(["a", "b"], photoA) !== core.tryOnKey(["a", "c"], photoA));
  check("a different photo makes a different key", core.tryOnKey(["a"], photoA) !== core.tryOnKey(["a"], photoB));

  check("no photo blocks the render", core.tryOnGate({ hasPhoto: false, consented: false }) === "no-photo");
  check("a photo without consent blocks the render", core.tryOnGate({ hasPhoto: true, consented: false }) === "no-consent");
  check("a photo with consent is allowed", core.tryOnGate({ hasPhoto: true, consented: true }) === null);
  check("no added pieces keeps the look's own key", core.lookTryKey("a|b", []) === "a|b");
  check("added pieces change the key", core.lookTryKey("a|b", ["s1"]) !== core.lookTryKey("a|b", []));
  check("added pieces are order-free in the key", core.lookTryKey("a|b", ["s2", "s1"]) === core.lookTryKey("a|b", ["s1", "s2"]));
  check("the try-on limit is five pieces", core.TRYON_MAX_PIECES === 5);
  check("the piece limit matches a five-piece look", core.TRYON_PIECE_LIMIT === 5 && render.parseRenderRequest({ personImage: JPEG, pieces: Array(5).fill({ image: PIECE, label: "x" }) }).pieces.length === 5);

  // Suggested pieces applied to a look.
  const P = (id, name, category) => ({ id, name, category });
  const look = { outer: null, top: P("t1", "White Shirt", "Tops"), bottom: P("b1", "Dark Denim Jeans", "Bottoms"), shoes: P("s1", "Leather Loafers", "Shoes"), accessory: null };
  const trousers = P("x1", "Cobalt Pleated Trouser", "Bottoms");
  const belt = P("x2", "Silver Chain Belt", "Accessories");
  const sweater = P("x3", "Burgundy Knit", "Sweaters");
  const dress = P("x4", "Silk Slip Dress", "Dresses");
  const coat = P("x5", "Wool Coat", "Outerwear");

  const swapped = core.applyPairings(look, [trousers]);
  check("trousers replace the trousers in the look", swapped.pieces.map((p) => p.id).join() === "t1,x1,s1" && swapped.changes[0].replaced.id === "b1", swapped.pieces.map((p) => p.name).join(" / "));
  check("a replacement is reported with what it replaced", swapped.changes[0].replaced.name === "Dark Denim Jeans");

  const added = core.applyPairings(look, [belt]);
  check("a belt is added and nothing is replaced", added.pieces.length === 4 && added.changes[0].replaced === undefined, added.pieces.map((p) => p.name).join(" / "));
  check("an added accessory keeps the piece already in the look", added.pieces.some((p) => p.id === "x2") && added.pieces.some((p) => p.id === "b1"));

  const emptySlot = core.applyPairings(look, [coat]);
  check("a piece for an empty slot is simply added", emptySlot.pieces.length === 4 && emptySlot.changes[0].replaced === undefined);

  const knit = core.applyPairings(look, [sweater]);
  check("a sweater takes the top's place", knit.pieces.map((p) => p.id).join() === "x3,b1,s1" && knit.changes[0].replaced.id === "t1");

  const dressed = core.applyPairings(look, [dress]);
  check("a dress takes the top's place and drops the bottom", dressed.pieces.map((p) => p.id).join() === "x4,s1" && dressed.changes[0].dropped.id === "b1");

  const two = core.applyPairings(look, [trousers, belt]);
  check("a belt and trousers together: trousers swap, belt is added", two.pieces.map((p) => p.id).join() === "t1,x1,s1,x2");

  const none = core.applyPairings(look, []);
  check("no suggestions leaves the look as it was", none.pieces.map((p) => p.id).join() === "t1,b1,s1" && none.changes.length === 0);

  check("the original look is not changed", look.bottom.id === "b1" && look.accessory === null);

  console.log(`${checks - failures}/${checks} checks passed`);
  if (failures) process.exit(1);
})().catch((err) => {
  console.error("check-tryon crashed:", err && err.message);
  process.exit(1);
});

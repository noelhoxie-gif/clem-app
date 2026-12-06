// Checks the app usage tracker: `npm run test:events`.
// Uses a fake clock and no network. Nothing here touches Supabase.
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
const tracker = require(path.join(root, "src", "lib", "vesti", "app-events-tracker.ts"));

let failures = 0;
let checks = 0;
function check(name, ok, detail) {
  checks += 1;
  if (!ok) {
    failures += 1;
    console.error(`FAIL  ${name}${detail ? `\n      ${detail}` : ""}`);
  }
}

const T0 = Date.UTC(2026, 11, 6, 17, 0, 0);
const at = (seconds) => new Date(T0 + seconds * 1000).toISOString();

function rig() {
  let clock = T0;
  let id = 0;
  const events = [];
  const t = tracker.createTracker({
    now: () => clock,
    newId: () => `s${++id}`,
    emit: (e) => events.push(e),
    platform: "ios",
  });
  return {
    t,
    events,
    set: (seconds) => {
      clock = T0 + seconds * 1000;
    },
  };
}

// 1. A session from open to background, with an idle stretch in the middle.
{
  const r = rig();
  r.t.begin("user-a");
  check("open is recorded when counting starts", r.events.length === 1 && r.events[0].event === "open");
  check("open carries the user, session and platform", r.events[0].user_id === "user-a" && r.events[0].session_id === "s1" && r.events[0].platform === "ios");
  check("open is timestamped in ISO UTC", r.events[0].occurred_at === at(0));

  r.set(30);
  r.t.activity();
  check("activity while already active adds no event", r.events.length === 1);

  r.set(60);
  r.t.tick();
  check("no idle before two quiet minutes", r.events.length === 1);

  r.set(30 + 120);
  r.t.tick();
  check("idle is recorded once the quiet stretch is long enough", r.events.length === 2 && r.events[1].event === "idle");
  check("idle is dated to the last touch, not to when it was noticed", r.events[1].occurred_at === at(30));

  r.t.tick();
  check("a second tick does not repeat idle", r.events.length === 2);

  r.set(300);
  r.t.activity();
  check("a touch after idle records active", r.events.length === 3 && r.events[2].event === "active");

  r.set(330);
  r.t.background();
  check("background records the end of the session", r.events.length === 4 && r.events[3].event === "background");
  check("counting stops after background", r.t.isCounting() === false);

  r.set(340);
  r.t.activity();
  check("touches while backgrounded record nothing", r.events.length === 4);

  // Active time: 0-30 (open to touch), 300-330 (active to background). Idle time is not counted.
  check("active time counts only the active stretches", tracker.activeMs(r.events) === 60_000, String(tracker.activeMs(r.events)));
}

// 2. Coming back to the front starts a new session.
{
  const r = rig();
  r.t.begin("user-a");
  r.set(20);
  r.t.background();
  r.set(100);
  r.t.begin("user-a");
  check("coming back opens a new session", r.events[r.events.length - 1].event === "open" && r.events[r.events.length - 1].session_id === "s2");
  check("the sessions are kept apart", tracker.activeMs(r.events.filter((e) => e.session_id === "s1")) === 20_000);
}

// 3. Starting twice does not double count.
{
  const r = rig();
  r.t.begin("user-a");
  r.t.begin("user-a");
  check("begin while counting is ignored", r.events.length === 1);
}

// 4. Signing out ends counting and keeps the user who was signed in.
{
  const r = rig();
  r.t.begin("user-a");
  r.set(45);
  r.t.signOut();
  check("sign-out is recorded against the user who was signed in", r.events[1].event === "signout" && r.events[1].user_id === "user-a");
  check("sign-out stops counting", r.t.isCounting() === false);
  r.set(50);
  r.t.activity();
  r.t.tick();
  check("nothing is recorded after sign-out", r.events.length === 2);
  check("active time stops at sign-out", tracker.activeMs(r.events) === 45_000);
}

// 5. Nothing recorded without a session.
{
  const r = rig();
  r.t.activity();
  r.t.tick();
  r.t.background();
  r.t.signOut();
  check("no events without an open session", r.events.length === 0);
}

// 6. A missing background event cannot add hours.
{
  const events = [
    { event: "open", occurred_at: at(0) },
    { event: "open", occurred_at: at(60 * 60 * 6) },
  ];
  check("a gap is capped at 30 minutes", tracker.activeMs(events) === 30 * 60_000, String(tracker.activeMs(events)));
}

// 7. Events arrive out of order when batches are sent later.
{
  const events = [
    { event: "background", occurred_at: at(100) },
    { event: "open", occurred_at: at(0) },
  ];
  check("out-of-order events are put in time order", tracker.activeMs(events) === 100_000);
}

console.log(failures === 0 ? `All ${checks} checks passed.` : `${failures} of ${checks} checks FAILED.`);
process.exit(failures === 0 ? 0 : 1);

// The hosted deployment's ship order (README, "Ship order") says what keeps
// a chapter's address from looping while it moves from forwarding to
// /site/<slug> to serving the page, and the middleware's header says it
// again. These cases hold both to the facts they rest on:
//
//  - the releases before the one that serves the page here (b94cbd9,
//    441566e) forward the chapter's address to /site/<slug>, and browsers
//    keep that forward for max-age seconds without asking again, so the
//    dashboard's redirect back waits that long after that release is LIVE;
//  - with the dashboard's redirect live, rolling this site back to one of
//    them loops for everyone, so the redirect is taken back first.
//
//   node scripts/test-ship-order.cjs
//
// Reads README.md and middleware.ts, and the old releases from git when the
// history is there (a shallow clone checks the text alone).
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const ROOT = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(ROOT, file), "utf8");

/** The releases that forward the chapter's address to /site/<slug>. */
const FORWARDING = ["b94cbd9", "441566e"];
/** Their forward's max-age (FORWARD_CACHE in both), when git can't say. */
const RECORDED_MAX_AGE = 3600;

/** An old release's middleware.ts, or null without the history. */
function oldMiddleware(commit) {
  try {
    return execFileSync("git", ["show", `${commit}:middleware.ts`], { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  } catch {
    return null;
  }
}

/** README's "Ship order", through its "Rolling back" note. */
function shipOrder() {
  const readme = read("README.md");
  const start = readme.indexOf("**Ship order.**");
  assert.ok(start >= 0, 'README has a "Ship order"');
  const end = readme.indexOf("\n## ", start);
  return readme.slice(start, end < 0 ? undefined : end).replace(/\s+/g, " ");
}

const SECONDS = { minute: 60, minutes: 60, hour: 3600, hours: 3600 };
/** "at least an hour" / "at least 2 hours" / "at least 90 minutes", in seconds. */
function waitOf(text) {
  const m = /at least (an?|\d+) (minutes?|hours?) after step 2 is live/.exec(text);
  assert.ok(m, "step 3 waits a stated time after step 2 is live (not after it merges)");
  return (/^\d+$/.test(m[1]) ? Number(m[1]) : 1) * SECONDS[m[2]];
}

const cases = [];
const check = (name, fn) => cases.push({ name, fn });

check("step 3 waits, from step 2 going live, as long as the old forward is kept", () => {
  const text = shipOrder();
  let maxAge = RECORDED_MAX_AGE;
  for (const commit of FORWARDING) {
    const src = oldMiddleware(commit);
    if (src === null) continue;
    const m = /const FORWARD_CACHE = "[^"]*max-age=(\d+)/.exec(src);
    assert.ok(m, `${commit} sets a FORWARD_CACHE`);
    maxAge = Math.max(maxAge, Number(m[1]));
  }
  assert.ok(text.includes(`max-age=${maxAge}`), `README names the old forward's max-age=${maxAge}`);
  assert.ok(waitOf(text) >= maxAge, `the wait covers max-age=${maxAge}`);
});

check("rolling back: step 3 is taken back first, and the releases that would loop are named", () => {
  const text = shipOrder();
  const note = /\*\*Rolling back, once step 3 is live\.\*\*(.*)/.exec(text);
  assert.ok(note, 'README has "Rolling back, once step 3 is live"');
  assert.match(note[1], /Before this site goes back to a release older than step 2 .*take step 3 back/);
  for (const commit of FORWARDING) {
    assert.ok(note[1].includes(`\`${commit}\``), `names ${commit}`);
    const src = oldMiddleware(commit);
    if (src !== null) assert.match(src, /→ \/site\/<slug>/, `${commit} forwards to /site/<slug>`);
  }
  assert.match(note[1], /loops for every visitor/);
  assert.match(note[1], /no-store/, "says why taking step 3 back works at once");
});

check("the middleware's header says the same", () => {
  const header = read("middleware.ts").split("*/")[0].replace(/\s*\*\s*/g, " ");
  assert.match(header, /at least an hour after this is live/);
  assert.match(header, /taken back BEFORE this site goes back to a release older/);
  for (const commit of FORWARDING) assert.ok(header.includes(commit), `names ${commit}`);
});

let failed = 0;
for (const { name, fn } of cases) {
  try {
    fn();
    console.log(`  ok    ${name}`);
  } catch (error) {
    failed++;
    console.log(`  FAIL  ${name}\n        ${String(error?.message ?? error).split("\n")[0]}`);
  }
}
if (failed) {
  console.error(`FAIL: ${failed} of ${cases.length} ship order cases`);
  process.exitCode = 1;
} else {
  console.log(`PASS: ${cases.length} ship order cases (the wait covers the old forward, a rollback takes step 3 back first)`);
}

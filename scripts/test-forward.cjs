// The hosted deployment's routing (middleware.ts): a chapter's address
// forwards to its Chapter Website, a member's still serves the portfolio,
// and anything that goes wrong serves the static page.
//
//   node scripts/test-forward.cjs
//
// middleware.ts is imported as it ships (Node strips its types, so nothing
// to install) with the dashboard replaced by a fetch that answers from the
// tables below. Every case runs even when one fails, so a broken build
// shows everything it broke at once.
const assert = require("node:assert/strict");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const DASHBOARD = "https://dashboard.all-ai-network.org";
const CONTENT = "https://all-ai-network.org";
const CACHE = "public, max-age=3600, s-maxage=300";
const EVENT = "69a49634-e7cb-4d18-9599-c1d8c4c6d16d";

/* What the dashboard knows. "old-club" is an address Test Club used to
   have (the bundle resolves it, and says the current slug); "both" is a
   label a chapter and a member both hold. */
const CHAPTERS = {
  "test-club": { chapter: { slug: "test-club", name: "Test Club" }, config: { hub_name: "Test Club" }, events: [] },
  "old-club": { chapter: { slug: "test-club", name: "Test Club" }, config: { hub_name: "Test Club" }, events: [] },
  both: { chapter: { slug: "both", name: "Both Club" }, config: { hub_name: "Both Club" }, events: [] },
};
const MEMBERS = {
  "test-member": { name: "Test Member", headline: "Builds $& ships", chapter: { name: "Test Club" }, updatedAt: "2026-12-01T00:00:00Z" },
  both: { name: "Other Member", headline: "", chapter: { name: "Both Club" }, updatedAt: "" },
};
const PORTFOLIO_HTML =
  '<!doctype html><html><head><title>Portfolio</title><meta name="description" content="old">' +
  '<meta property="og:title" content="Portfolio — ALL Applied AI Network"></head><body>Portfolio</body></html>';

let calls = [];
/** The default dashboard: answers from the tables, 404 otherwise. */
function dashboard(input) {
  const url = new URL(String(input));
  let m = url.pathname.match(/^\/api\/public\/chapter\/([^/]+)\/bundle$/);
  if (url.origin === DASHBOARD && m) {
    const found = CHAPTERS[decodeURIComponent(m[1])];
    return found ? Response.json(found) : Response.json({ error: "Not found" }, { status: 404 });
  }
  m = url.pathname.match(/^\/api\/public\/member\/([^/]+)$/);
  if (url.origin === DASHBOARD && m) {
    const found = MEMBERS[decodeURIComponent(m[1])];
    return found ? Response.json(found) : Response.json({ error: "Not found" }, { status: 404 });
  }
  if (url.pathname === "/portfolio.html") {
    return new Response(PORTFOLIO_HTML, { headers: { "content-type": "text/html" } });
  }
  return new Response("not found", { status: 404 });
}
function useFetch(handler) {
  calls = [];
  globalThis.fetch = async (input, init) => {
    calls.push(String(input));
    return handler(input, init);
  };
}

let middleware;
let config;
const run = (address) => middleware(new Request(address));

/** A 308 to `location`, kept for an hour and no more. */
async function assertForward(address, location) {
  const res = await run(address);
  assert.ok(res, `${address} should forward, got the static page`);
  assert.equal(res.status, 308, `${address} status`);
  assert.equal(res.headers.get("location"), location, `${address} location`);
  assert.equal(res.headers.get("cache-control"), CACHE, `${address} cache-control`);
}
/** The static page, untouched (the middleware returns nothing). */
async function assertStatic(address) {
  const res = await run(address);
  assert.equal(res, undefined, `${address} should serve the static page`);
}

const cases = [];
const check = (name, fn) => cases.push({ name, fn });

check("a chapter's homepage forwards to its Chapter Website", async () => {
  useFetch(dashboard);
  await assertForward("https://test-club.all-ai-network.org/", `${DASHBOARD}/site/test-club`);
  await assertForward("https://test-club.all-ai-network.org/index.html", `${DASHBOARD}/site/test-club`);
  await assertForward("https://Test-Club.all-ai-network.org:443/", `${DASHBOARD}/site/test-club`);
});

check("an old address goes to the current slug in one hop", async () => {
  useFetch(dashboard);
  await assertForward("https://old-club.all-ai-network.org/", `${DASHBOARD}/site/test-club`);
  await assertForward("https://old-club.all-ai-network.org/join", `${DASHBOARD}/site/test-club#join`);
});

check("an event link forwards to the dashboard's event page", async () => {
  useFetch(dashboard);
  await assertForward(`https://test-club.all-ai-network.org/?event=${EVENT}`, `${DASHBOARD}/e/${EVENT}`);
  await assertForward(`https://test-club.all-ai-network.org/?event=${EVENT.toUpperCase()}`, `${DASHBOARD}/e/${EVENT}`);
  await assertForward(`https://test-club.all-ai-network.org/index.html?event=${EVENT}`, `${DASHBOARD}/e/${EVENT}`);
  await assertForward(`https://old-club.all-ai-network.org/?event=${EVENT}`, `${DASHBOARD}/e/${EVENT}`);
});

check("a malformed event id forwards to the Chapter Website", async () => {
  useFetch(dashboard);
  for (const bad of ["", "../admin", "javascript:alert(1)", "%22%3E", `${EVENT}x`, "not-a-uuid"]) {
    await assertForward(`https://test-club.all-ai-network.org/?event=${bad}`, `${DASHBOARD}/site/test-club`);
  }
});

check("/join forwards to the Chapter Website's Join section", async () => {
  useFetch(dashboard);
  await assertForward("https://test-club.all-ai-network.org/join", `${DASHBOARD}/site/test-club#join`);
  await assertForward("https://test-club.all-ai-network.org/join/", `${DASHBOARD}/site/test-club#join`);
});

check("a shared article forwards to the same article on all-ai-network.org", async () => {
  useFetch(dashboard);
  const article = (p) => `https://test-club.all-ai-network.org/article.html?path=${encodeURIComponent(p)}`;
  await assertForward(
    article("learning/foundations/what-is-ai/what-is-ai.md"),
    `${CONTENT}/article.html?id=foundations%2Fwhat-is-ai`,
  );
  await assertForward(
    article("learning/tooling/ai-workflows/personal-ai-system/personal-ai-system.md"),
    `${CONTENT}/article.html?id=tooling%2Fai-workflows%2Fpersonal-ai-system`,
  );
  // The hub's own links put the path in unencoded.
  await assertForward(
    "https://test-club.all-ai-network.org/article.html?path=learning/foundations/git-basics/git-basics.md",
    `${CONTENT}/article.html?id=foundations%2Fgit-basics`,
  );
  await assertForward(
    article("playbooks/sponsorship/index.md"),
    `${CONTENT}/playbook.html?path=playbooks%2Fsponsorship%2Findex.md`,
  );
  await assertForward(
    article("workshops/build-an-agent/workshop.md"),
    `${CONTENT}/playbook.html?path=workshops%2Fbuild-an-agent%2Fworkshop.md`,
  );
});

check("an article with no sure home forwards to the Chapter Website", async () => {
  useFetch(dashboard);
  const site = `${DASHBOARD}/site/test-club`;
  for (const p of [
    "learning/foundations/what-is-ai/notes.md", // not the node's own file
    "learning/what-is-ai.md",
    "learning/../secrets/secrets.md",
    "playbooks/PLAYBOOK-STYLE.md",
    "playbooks/sponsorship/../../x.md",
    "https://evil.example/x/x.md",
    "//evil.example/learning/x/x.md",
    "Learning/Foundations/What-Is-AI/What-Is-AI.md",
    `learning/${"a/".repeat(200)}a/a.md`,
    "",
  ]) {
    await assertForward(`https://test-club.all-ai-network.org/article.html?path=${encodeURIComponent(p)}`, site);
  }
  await assertForward("https://test-club.all-ai-network.org/article.html", site);
  await assertForward("https://test-club.all-ai-network.org/article.html?local=local%2Frecap.md", site);
});

check("utm_* tags are kept and every other parameter is dropped", async () => {
  useFetch(dashboard);
  await assertForward(
    "https://test-club.all-ai-network.org/?utm_source=discord&preview=1&slug=other-club&fbclid=abc&utm_campaign=fall",
    `${DASHBOARD}/site/test-club?utm_source=discord&utm_campaign=fall`,
  );
  await assertForward(
    `https://test-club.all-ai-network.org/?event=${EVENT}&ref=x&utm_medium=social`,
    `${DASHBOARD}/e/${EVENT}?utm_medium=social`,
  );
  await assertForward(
    "https://test-club.all-ai-network.org/join?utm_source=flyer&code=abc",
    `${DASHBOARD}/site/test-club?utm_source=flyer#join`,
  );
  await assertForward(
    "https://test-club.all-ai-network.org/article.html?path=playbooks%2Fhackathons%2Findex.md&utm_source=x",
    `${CONTENT}/playbook.html?path=playbooks%2Fhackathons%2Findex.md&utm_source=x`,
  );
});

check("a member's homepage still serves the portfolio with its own head", async () => {
  useFetch(dashboard);
  const res = await run("https://test-member.all-ai-network.org/");
  assert.ok(res, "a member's homepage should be rewritten");
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("cache-control"), "public, s-maxage=60, stale-while-revalidate=600");
  assert.ok(calls.includes("https://test-member.all-ai-network.org/portfolio.html"), "reads portfolio.html");
  const html = await res.text();
  assert.match(html, /<title>Test Member — Test Club<\/title>/);
  assert.match(html, /<meta name="description" content="Builds \$&amp; ships">/);
  assert.match(html, /<meta property="og:type" content="profile">/);
  assert.match(html, /<meta property="og:url" content="https:\/\/test-member\.all-ai-network\.org\/">/);
  const card = `${DASHBOARD}/api/public/member-card/test-member?v=${Date.parse("2026-12-01T00:00:00Z")}`;
  assert.ok(html.includes(`<meta property="og:image" content="${card}">`), "the member card");
  assert.doesNotMatch(html, /<title>Portfolio<\/title>|content="old"/);
  assert.equal((html.match(/<\/head>/g) || []).length, 1);
});

check("a member's other paths are untouched and never ask the member endpoint", async () => {
  useFetch(dashboard);
  for (const p of ["/index.html", "/join", "/article.html?path=playbooks%2Fsponsorship%2Findex.md"]) {
    await assertStatic(`https://test-member.all-ai-network.org${p}`);
  }
  assert.equal(calls.filter((c) => c.includes("/api/public/member/")).length, 0);
});

check("a label that is both a chapter and a member forwards as the chapter", async () => {
  useFetch(dashboard);
  await assertForward("https://both.all-ai-network.org/", `${DASHBOARD}/site/both`);
});

check("reserved labels, the bare domain and other hosts pass through without a lookup", async () => {
  useFetch(dashboard);
  for (const address of [
    "https://www.all-ai-network.org/",
    "https://dashboard.all-ai-network.org/",
    "https://api.all-ai-network.org/join",
    "https://sponsors.all-ai-network.org/index.html",
    "https://all-ai-network.org/",
    "https://all-ai-network.org/article.html?path=learning%2Fa%2Fa.md",
    "https://a.test-club.all-ai-network.org/",
    "https://test-club.example.org/",
    "https://chapter.github.io/hub/",
    "http://localhost:5173/",
  ]) await assertStatic(address);
  assert.deepEqual(calls, []);
});

check("only the forwarded pages are matched, and nothing else is ever forwarded", async () => {
  assert.deepEqual(config, { matcher: ["/", "/index.html", "/join", "/join/", "/article.html"] });
  useFetch(dashboard);
  for (const p of ["/assets/index-abc.js", "/portfolio.html", "/all-logo-transparent.png", "/join/abc", "/site/test-club"]) {
    await assertStatic(`https://test-club.all-ai-network.org${p}`);
  }
  assert.deepEqual(calls, []);
});

check("a dashboard that errors or sends nonsense serves the static page", async () => {
  const answers = [
    () => new Response("oops", { status: 500 }),
    () => new Response("<html>not json</html>", { status: 200 }),
    () => Response.json(null),
    () => Response.json({ chapter: {} }),
    () => Response.json({ chapter: { slug: "" } }),
    () => Response.json({ chapter: { slug: "../evil" } }),
    () => Response.json({ chapter: { slug: "evil.example/x" } }),
    () => { throw new TypeError("fetch failed"); },
  ];
  for (const answer of answers) {
    useFetch((input) => (String(input).startsWith(DASHBOARD) ? answer() : dashboard(input)));
    for (const p of ["/", "/index.html", "/join", `/?event=${EVENT}`, "/article.html?path=playbooks%2Fsponsorship%2Findex.md"]) {
      await assertStatic(`https://test-club.all-ai-network.org${p}`);
    }
  }
  // A fetch that throws before it even returns a promise.
  globalThis.fetch = () => { throw new Error("no network"); };
  await assertStatic("https://test-club.all-ai-network.org/");
});

check("a dashboard that never answers serves the static page after the 2 s timeout", async () => {
  useFetch((input, init) => new Promise((_, reject) => {
    init?.signal?.addEventListener("abort", () => reject(init.signal.reason));
  }));
  const started = Date.now();
  await assertStatic("https://test-club.all-ai-network.org/");
  const took = Date.now() - started;
  assert.ok(took >= 1500 && took < 4000, `gave up after ${took} ms`);
});

check("a chapter forwards without waiting on a member lookup that fails", async () => {
  useFetch((input, init) => {
    if (String(input).includes("/api/public/member/")) {
      return new Promise((_, reject) => setTimeout(() => reject(new Error("member lookup failed")), 50));
    }
    return dashboard(input, init);
  });
  await assertForward("https://test-club.all-ai-network.org/", `${DASHBOARD}/site/test-club`);
  await new Promise((resolve) => setTimeout(resolve, 100)); // let the member rejection land
});

check("a member whose chapter lookup fails is still served", async () => {
  useFetch((input, init) => (String(input).includes("/api/public/chapter/")
    ? new Response("oops", { status: 503 }) : dashboard(input, init)));
  const res = await run("https://test-member.all-ai-network.org/");
  assert.ok(res && res.status === 200, "portfolio served");
  assert.match(await res.text(), /<title>Test Member — Test Club<\/title>/);
});

async function main() {
  // A run that stops early must not look like a pass: AbortSignal.timeout's
  // timer doesn't hold the process open, so a hung lookup would otherwise
  // let Node exit 0 halfway through. Fail until proven otherwise, and keep
  // the loop alive until the last case is done.
  process.exitCode = 1;
  const keepAlive = setInterval(() => {}, 1000);
  const unhandled = [];
  process.on("unhandledRejection", (reason) => unhandled.push(reason));
  const mod = await import(pathToFileURL(path.resolve(__dirname, "..", "middleware.ts")).href);
  middleware = mod.default;
  config = mod.config;

  const failed = [];
  for (const { name, fn } of cases) {
    try {
      await fn();
      console.log(`  ok    ${name}`);
    } catch (error) {
      failed.push(name);
      console.log(`  FAIL  ${name}\n        ${String(error?.message ?? error).split("\n")[0]}`);
    }
  }
  if (unhandled.length) {
    failed.push("no unhandled rejections");
    console.log(`  FAIL  no unhandled rejections\n        ${unhandled.map(String).join("; ")}`);
  }
  clearInterval(keepAlive);
  if (failed.length) {
    console.error(`FAIL: ${failed.length} of ${cases.length} forward cases`);
    return;
  }
  process.exitCode = 0;
  console.log(`PASS: ${cases.length} forward cases (chapters forward, members served, failures fail open)`);
}

main().catch((error) => { console.error(error); process.exitCode = 1; });

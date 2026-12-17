// The hosted deployment's routing (middleware.ts): a chapter's address
// shows its Chapter Website, the old hub pages lead to it, a member's
// address still serves the portfolio, and anything that goes wrong serves
// the static page.
//
//   node scripts/test-chapter-host.cjs
//
// middleware.ts is imported as it ships (Node strips its types, so nothing
// to install) with the dashboard replaced by a fetch that answers from the
// tables below. Every case runs even when one fails, so a broken build
// shows everything it broke at once. About 8 s: two cases wait out the
// real deadlines.
const assert = require("node:assert/strict");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const DASHBOARD = "https://dashboard.all-ai-network.org";
const CONTENT = "https://all-ai-network.org";
const CACHE = "public, max-age=3600, s-maxage=300";
const EVENT = "69a49634-e7cb-4d18-9599-c1d8c4c6d16d";
const PAGE_TIMEOUT_MS = 5000;

/* What the dashboard knows. "old-club" is an address Test Club used to
   have (its page redirects to the current slug, and its bundle says the
   current slug); "both" is a label a chapter and a member both hold. */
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

/* The Chapter Website as the dashboard sends it (headers as served live,
   Dec 16), plus the ones that must never reach the visitor. */
const pageHtml = (slug) =>
  `<!doctype html><html><head><link rel="canonical" href="https://${slug}.all-ai-network.org/"></head>` +
  `<body><h1>${slug}</h1><script src="/_next/static/immutable/chunks/a.js"></script></body></html>`;
const PASSED = {
  "cache-control": "private, no-cache, no-store, max-age=0, must-revalidate",
  vary: "rsc, next-router-state-tree, next-router-prefetch, next-router-segment-prefetch",
  link: '</_next/static/immutable/media/a.woff2>; rel=preload; as="font"; crossorigin=""; type="font/woff2"',
  "content-language": "en",
  "x-robots-tag": "noindex",
  "content-security-policy": "frame-ancestors 'self'",
  "x-frame-options": "SAMEORIGIN",
  "x-content-type-options": "nosniff",
  "referrer-policy": "strict-origin-when-cross-origin",
  "permissions-policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
};
const RSC_PASSED = {
  "x-nextjs-deployment-id": "dpl_test",
  "x-nextjs-postponed": "1",
  "x-nextjs-stale-time": "300",
  "x-nextjs-prerender": "1",
  "x-nextjs-rewritten-path": "/site/test-club",
  "x-nextjs-rewritten-query": "a=1",
};
const WITHHELD = {
  "set-cookie": "__session=secret; Path=/; HttpOnly; Secure",
  "x-clerk-auth-status": "signed-out",
  "x-clerk-auth-reason": "session-token-and-uat-missing",
  "x-matched-path": "/site/[slug]",
  "x-middleware-rewrite": "https://evil.example/",
  "x-middleware-next": "1",
  "x-middleware-override-headers": "cookie",
  "strict-transport-security": "max-age=63072000",
  "x-vercel-cache": "MISS",
  "x-vercel-id": "iad1::abc",
  server: "Vercel",
  age: "0",
};

/** What the browser and Next's router send that the dashboard needs. */
const FORWARDED = {
  accept: "text/x-component",
  "accept-language": "en-US,en;q=0.9",
  "user-agent": "Mozilla/5.0 Test",
  rsc: "1",
  "next-router-state-tree": "%5B%22%22%2C%7B%7D%5D",
  "next-router-prefetch": "1",
  "next-router-segment-prefetch": "/_tree",
  "next-url": "/",
};
/** What a visitor's request carries that the dashboard must never see. */
const NEVER_FORWARDED = {
  cookie: "__session=secret; __client_uat=1",
  authorization: "Bearer secret",
  origin: "https://test-club.all-ai-network.org",
  referer: "https://test-club.all-ai-network.org/",
  "x-forwarded-for": "203.0.113.7",
  "x-forwarded-host": "evil.example",
  "x-middleware-subrequest": "middleware",
  "x-vercel-protection-bypass": "secret",
  "x-chapter-host": "evil.example", // a visitor's own value is replaced
  "next-action": "abc",
};

let calls = [];
/** The default dashboard: answers from the tables, 404 otherwise. */
function dashboard(input, init = {}) {
  const url = new URL(String(input));
  const method = init.method ?? "GET";
  let m = url.pathname.match(/^\/site\/([^/]+)$/);
  if (url.origin === DASHBOARD && m) {
    const label = decodeURIComponent(m[1]);
    const found = CHAPTERS[label];
    if (!found) return new Response("<!doctype html><title>Not found</title>", { status: 404, headers: { "content-type": "text/html" } });
    if (found.chapter.slug !== label) {
      // What Next's redirect() in the page answers for an old slug.
      return new Response(null, { status: 307, headers: { location: `/site/${found.chapter.slug}${url.search}` } });
    }
    const rsc = new Headers(init.headers).get("rsc") === "1";
    const headers = {
      ...PASSED,
      ...WITHHELD,
      ...(rsc ? RSC_PASSED : {}),
      "content-type": rsc ? "text/x-component" : "text/html; charset=utf-8",
    };
    const body = method === "HEAD" ? null : rsc ? `0:{"b":"build","q":"${url.search}"}\n` : pageHtml(label);
    return new Response(body, { status: 200, headers });
  }
  m = url.pathname.match(/^\/api\/public\/chapter\/([^/]+)\/bundle$/);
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
    calls.push({ url: String(input), init: init ?? {} });
    return handler(input, init);
  };
}
const urls = () => calls.map((c) => c.url);
const pageCalls = () => calls.filter((c) => c.url.startsWith(`${DASHBOARD}/site/`));
const memberCalls = () => calls.filter((c) => c.url.includes("/api/public/member/"));

let middleware;
let config;
const run = (address, init) => middleware(new Request(address, init));

/** A 308 to `location`, kept for an hour and no more. */
async function assertMoved(address, location, init) {
  const res = await run(address, init);
  assert.ok(res, `${address} should redirect, got the static page`);
  assert.equal(res.status, 308, `${address} status`);
  assert.equal(res.headers.get("location"), location, `${address} location`);
  assert.equal(res.headers.get("cache-control"), CACHE, `${address} cache-control`);
}
/** The static page, untouched (the middleware returns nothing). */
async function assertStatic(address, init) {
  const res = await run(address, init);
  assert.equal(res, undefined, `${address} should serve the static page`);
}
/** The Chapter Website of `slug`, served at this address. */
async function assertPage(address, slug, init) {
  const res = await run(address, init);
  assert.ok(res, `${address} should be the Chapter Website, got the static page`);
  assert.equal(res.status, 200, `${address} status`);
  assert.equal(res.headers.get("content-type"), "text/html; charset=utf-8");
  assert.equal(await res.text(), pageHtml(slug), `${address} body`);
  return res;
}

const cases = [];
const check = (name, fn) => cases.push({ name, fn });

/* ── The chapter's page ─────────────────────────────────────────────── */

check("a chapter's address is its Chapter Website, from one dashboard request", async () => {
  useFetch(dashboard);
  const res = await assertPage("https://test-club.all-ai-network.org/", "test-club");
  assert.deepEqual(urls(), [`${DASHBOARD}/site/test-club`], "only the page is asked for");
  const [{ init }] = calls;
  assert.equal(init.method, "GET");
  assert.equal(init.redirect, "manual", "a redirect is read, never followed");
  for (const [name, value] of Object.entries(PASSED)) {
    assert.equal(res.headers.get(name), value, `${name} reaches the visitor`);
  }
  await assertPage("https://Test-Club.all-ai-network.org:443/", "test-club");
});

check("the page never sends a cookie or the dashboard's own headers back", async () => {
  useFetch(dashboard);
  for (const init of [undefined, { headers: { rsc: "1" } }]) {
    const res = await run("https://test-club.all-ai-network.org/", init);
    assert.ok(res);
    for (const name of Object.keys(WITHHELD)) {
      assert.equal(res.headers.get(name), null, `${name} must not reach the visitor`);
    }
    assert.deepEqual(res.headers.getSetCookie(), []);
    const allowed = new Set([...Object.keys(PASSED), ...Object.keys(RSC_PASSED), "content-type"]);
    for (const [name] of res.headers) assert.ok(allowed.has(name), `unexpected header ${name}`);
  }
});

check("the query rides along to the dashboard (?from=involvement lands on Support Us)", async () => {
  useFetch(dashboard);
  await assertPage("https://test-club.all-ai-network.org/?from=involvement&utm_source=flyer", "test-club");
  assert.deepEqual(urls(), [`${DASHBOARD}/site/test-club?from=involvement&utm_source=flyer`]);
  // A malformed event id isn't an event link: it's the page, query and all.
  useFetch(dashboard);
  await assertPage("https://test-club.all-ai-network.org/?event=not-a-uuid", "test-club");
  assert.deepEqual(urls(), [`${DASHBOARD}/site/test-club?event=not-a-uuid`]);
});

check("?preview stays here: the editor's frame is the dashboard's own, never the chapter's address", async () => {
  useFetch(dashboard);
  await assertPage("https://test-club.all-ai-network.org/?preview=1&from=involvement", "test-club");
  assert.deepEqual(urls(), [`${DASHBOARD}/site/test-club?from=involvement`]);
  for (const [query, asked] of [
    ["?preview=1", ""],
    // An old hub preview link: its other params mean nothing to the page.
    ["?preview=1&slug=test-club&theme=dark&off=events", "?slug=test-club&theme=dark&off=events"],
    ["?from=involvement&preview=1&preview=1", "?from=involvement"],
    ["?preview", ""],
    ["?%70review=1&utm_source=x", "?utm_source=x"], // the same key, spelled out
    ["?preview=1&_rsc=abc12", "?_rsc=abc12"],
  ]) {
    useFetch(dashboard);
    await assertPage(`https://test-club.all-ai-network.org/${query}`, "test-club");
    assert.deepEqual(urls(), [`${DASHBOARD}/site/test-club${asked}`], `${query} asks for`);
  }
  // Other keys aren't ?preview, and pass as they came.
  useFetch(dashboard);
  await assertPage("https://test-club.all-ai-network.org/?previews=1&Preview=1&q=a%20b", "test-club");
  assert.deepEqual(urls(), [`${DASHBOARD}/site/test-club?previews=1&Preview=1&q=a%20b`]);
});

check("the dashboard is told the chapter's host and only what the page needs", async () => {
  useFetch(dashboard);
  await run("https://test-club.all-ai-network.org/?_rsc=abc12", {
    headers: { ...FORWARDED, ...NEVER_FORWARDED },
  });
  assert.equal(pageCalls().length, 1);
  const { url, init } = pageCalls()[0];
  assert.equal(url, `${DASHBOARD}/site/test-club?_rsc=abc12`, "the router's cache-busting ?_rsc rides along");
  const sent = Object.fromEntries(new Headers(init.headers));
  assert.deepEqual(sent, { ...FORWARDED, "x-chapter-host": "test-club.all-ai-network.org" });
});

check("next dev's request ids ride along, so a client navigation finishes against a dev server", async () => {
  // What a page from `next dev` adds to every refetch. Without them the dev
  // server can't send the refetch's debug data to the tab, the refetch never
  // finishes, and router.push() / router.refresh() silently do nothing at the
  // chapter's address (seen Dec 16; a production build ignores both).
  const DEV = { "x-nextjs-request-id": "5f1c0a2b", "x-nextjs-html-request-id": "qkDFkql4KAFIGDvrRgZmq" };
  useFetch(dashboard);
  await run("https://test-club.all-ai-network.org/?r6=soft&_rsc=xdd1UolBnskXZpCC", {
    headers: { ...FORWARDED, ...DEV, cookie: NEVER_FORWARDED.cookie },
  });
  const sent = Object.fromEntries(new Headers(pageCalls()[0].init.headers));
  assert.deepEqual(sent, { ...FORWARDED, ...DEV, "x-chapter-host": "test-club.all-ai-network.org" });
});

check("a refetch by Next's router gets the page's RSC payload and the headers it reads", async () => {
  useFetch(dashboard);
  const res = await run("https://test-club.all-ai-network.org/?_rsc=abc12", { headers: FORWARDED });
  assert.ok(res && res.status === 200);
  assert.equal(res.headers.get("content-type"), "text/x-component");
  for (const [name, value] of Object.entries(RSC_PASSED)) {
    assert.equal(res.headers.get(name), value, `${name} reaches the router`);
  }
  assert.equal(res.headers.get("vary"), PASSED.vary);
  assert.equal(await res.text(), '0:{"b":"build","q":"?_rsc=abc12"}\n');
});

check("HEAD asks the dashboard with HEAD and answers with no body", async () => {
  useFetch(dashboard);
  const res = await run("https://test-club.all-ai-network.org/", { method: "HEAD" });
  assert.ok(res && res.status === 200);
  assert.equal(pageCalls()[0].init.method, "HEAD");
  assert.equal(res.headers.get("content-type"), "text/html; charset=utf-8");
  assert.equal(res.body, null);
});

check("only GET and HEAD are the page: a POST to / is never sent on", async () => {
  useFetch(dashboard);
  await assertStatic("https://test-club.all-ai-network.org/", { method: "POST", body: "x=1" });
  assert.equal(pageCalls().length, 0);
});

check("an old address goes to the current address in one hop, query kept", async () => {
  useFetch(dashboard);
  await assertMoved("https://old-club.all-ai-network.org/", "https://test-club.all-ai-network.org/");
  await assertMoved(
    "https://old-club.all-ai-network.org/?from=involvement&utm_source=x",
    "https://test-club.all-ai-network.org/?from=involvement&utm_source=x",
  );
  // However the dashboard spells the move.
  for (const [status, location] of [
    [308, "/site/test-club"],
    [307, `${DASHBOARD}/site/test-club?from=involvement`],
    [302, "/site/test-club/"],
  ]) {
    useFetch((input, init) => (String(input).startsWith(`${DASHBOARD}/site/`)
      ? new Response(null, { status, headers: { location } }) : dashboard(input, init)));
    await assertMoved("https://old-club.all-ai-network.org/", "https://test-club.all-ai-network.org/");
  }
});

check("a redirect anywhere else is never passed on, so it can't loop", async () => {
  for (const location of [
    "/site/test-club", // the address the visitor is already on
    "https://test-club.all-ai-network.org/", // the dashboard sending them back here
    "https://old-club.all-ai-network.org/",
    "/sign-in?redirect_url=%2Fsite%2Ftest-club",
    "https://evil.example/site/other-club",
    "//evil.example/site/other-club",
    "/site/other-club/extra",
    "/site/..%2Fevil",
    "/site/Evil.Example",
    "/site/%E0%A4%A",
    "",
  ]) {
    useFetch((input, init) => (String(input).startsWith(`${DASHBOARD}/site/`)
      ? new Response(null, { status: 307, headers: location ? { location } : {} }) : dashboard(input, init)));
    await assertStatic("https://test-club.all-ai-network.org/");
  }
});

check("a label the dashboard has no chapter for is asked as a member, after the page", async () => {
  useFetch(dashboard);
  const res = await run("https://test-member.all-ai-network.org/");
  assert.ok(res, "a member's homepage should be rewritten");
  assert.deepEqual(urls(), [
    `${DASHBOARD}/site/test-member`,
    `${DASHBOARD}/api/public/member/test-member`,
    "https://test-member.all-ai-network.org/portfolio.html",
  ]);
  assert.equal(res.status, 200);
});

check("a member's homepage still serves the portfolio with its own head", async () => {
  useFetch(dashboard);
  const res = await run("https://test-member.all-ai-network.org/");
  assert.ok(res, "a member's homepage should be rewritten");
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("content-type"), "text/html; charset=utf-8");
  assert.equal(res.headers.get("cache-control"), "public, s-maxage=60, stale-while-revalidate=600");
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
  assert.equal(memberCalls().length, 0);
  // An event link on a member's address is their portfolio, as before.
  const res = await run(`https://test-member.all-ai-network.org/?event=${EVENT}`);
  assert.ok(res && res.status === 200);
  assert.match(await res.text(), /<title>Test Member — Test Club<\/title>/);
});

check("a label that is both a chapter and a member is the chapter's page", async () => {
  useFetch(dashboard);
  await assertPage("https://both.all-ai-network.org/", "both");
  assert.equal(memberCalls().length, 0, "the member endpoint is never asked");
});

check("a member is still served when the chapter page fails", async () => {
  for (const answer of [
    () => new Response("oops", { status: 500 }),
    () => new Response("busy", { status: 503 }),
    () => { throw new TypeError("fetch failed"); },
  ]) {
    useFetch((input, init) => (String(input).startsWith(`${DASHBOARD}/site/`) ? answer() : dashboard(input, init)));
    const res = await run("https://test-member.all-ai-network.org/");
    assert.ok(res && res.status === 200, "portfolio served");
    assert.match(await res.text(), /<title>Test Member — Test Club<\/title>/);
  }
});

/* ── The old hub pages ──────────────────────────────────────────────── */

check("/join goes to the page's Join section, query kept", async () => {
  useFetch(dashboard);
  await assertMoved("https://test-club.all-ai-network.org/join", "https://test-club.all-ai-network.org/#join");
  await assertMoved("https://test-club.all-ai-network.org/join/", "https://test-club.all-ai-network.org/#join");
  await assertMoved(
    "https://test-club.all-ai-network.org/join?utm_source=flyer",
    "https://test-club.all-ai-network.org/?utm_source=flyer#join",
  );
  await assertMoved("https://old-club.all-ai-network.org/join", "https://test-club.all-ai-network.org/#join");
  assert.equal(pageCalls().length, 0, "a redirect needs the bundle, not the page");
});

check("/index.html goes to /, query kept", async () => {
  useFetch(dashboard);
  await assertMoved("https://test-club.all-ai-network.org/index.html", "https://test-club.all-ai-network.org/");
  await assertMoved(
    "https://test-club.all-ai-network.org/index.html?from=involvement&utm_source=x",
    "https://test-club.all-ai-network.org/?from=involvement&utm_source=x",
  );
  await assertMoved("https://old-club.all-ai-network.org/index.html", "https://test-club.all-ai-network.org/");
  assert.equal(pageCalls().length, 0);
});

check("an event link goes to the dashboard's event page", async () => {
  useFetch(dashboard);
  await assertMoved(`https://test-club.all-ai-network.org/?event=${EVENT}`, `${DASHBOARD}/e/${EVENT}`);
  await assertMoved(`https://test-club.all-ai-network.org/?event=${EVENT.toUpperCase()}`, `${DASHBOARD}/e/${EVENT}`);
  await assertMoved(`https://test-club.all-ai-network.org/index.html?event=${EVENT}`, `${DASHBOARD}/e/${EVENT}`);
  await assertMoved(`https://old-club.all-ai-network.org/?event=${EVENT}`, `${DASHBOARD}/e/${EVENT}`);
  await assertMoved(
    `https://test-club.all-ai-network.org/?event=${EVENT}&ref=x&utm_medium=social`,
    `${DASHBOARD}/e/${EVENT}?utm_medium=social`,
  );
  assert.equal(pageCalls().length, 0);
});

check("a shared article goes to the same article on all-ai-network.org", async () => {
  useFetch(dashboard);
  const article = (p) => `https://test-club.all-ai-network.org/article.html?path=${encodeURIComponent(p)}`;
  await assertMoved(
    article("learning/foundations/what-is-ai/what-is-ai.md"),
    `${CONTENT}/article.html?id=foundations%2Fwhat-is-ai`,
  );
  await assertMoved(
    article("learning/tooling/ai-workflows/personal-ai-system/personal-ai-system.md"),
    `${CONTENT}/article.html?id=tooling%2Fai-workflows%2Fpersonal-ai-system`,
  );
  // The hub's own links put the path in unencoded.
  await assertMoved(
    "https://test-club.all-ai-network.org/article.html?path=learning/foundations/git-basics/git-basics.md",
    `${CONTENT}/article.html?id=foundations%2Fgit-basics`,
  );
  await assertMoved(article("playbooks/sponsorship/index.md"), `${CONTENT}/playbook.html?path=playbooks%2Fsponsorship%2Findex.md`);
  await assertMoved(article("workshops/build-an-agent/workshop.md"), `${CONTENT}/playbook.html?path=workshops%2Fbuild-an-agent%2Fworkshop.md`);
  await assertMoved(
    "https://test-club.all-ai-network.org/article.html?path=playbooks%2Fhackathons%2Findex.md&utm_source=x",
    `${CONTENT}/playbook.html?path=playbooks%2Fhackathons%2Findex.md&utm_source=x`,
  );
});

check("an article with no sure home goes to the chapter's address", async () => {
  useFetch(dashboard);
  const home = "https://test-club.all-ai-network.org/";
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
    await assertMoved(`https://test-club.all-ai-network.org/article.html?path=${encodeURIComponent(p)}`, home);
  }
  await assertMoved("https://test-club.all-ai-network.org/article.html", home);
  await assertMoved("https://test-club.all-ai-network.org/article.html?local=local%2Frecap.md&utm_source=x", `${home}?utm_source=x`);
  await assertMoved("https://old-club.all-ai-network.org/article.html", home);
});

/* ── What is never touched ──────────────────────────────────────────── */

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

check("only the chapter's page and the old hub pages are matched", async () => {
  assert.deepEqual(config, { matcher: ["/", "/index.html", "/join", "/join/", "/article.html"] });
  useFetch(dashboard);
  for (const p of [
    "/assets/index-abc.js", "/portfolio.html", "/all-logo-transparent.png", "/join/abc", "/site/test-club",
    "/_next/static/immutable/chunks/a.js", "/api/public/sponsor/test-club",
  ]) {
    await assertStatic(`https://test-club.all-ai-network.org${p}`);
  }
  assert.deepEqual(calls, []);
});

/* ── Failing open ───────────────────────────────────────────────────── */

check("a chapter page the dashboard can't give serves the static page", async () => {
  for (const answer of [
    () => new Response("oops", { status: 500 }),
    () => new Response("gone", { status: 410 }),
    () => new Response(null, { status: 204 }),
    () => new Response("partial", { status: 206 }),
    () => { throw new TypeError("fetch failed"); },
  ]) {
    useFetch((input, init) => (String(input).startsWith(`${DASHBOARD}/site/`) ? answer() : dashboard(input, init)));
    await assertStatic("https://test-club.all-ai-network.org/");
  }
  // A fetch that throws before it even returns a promise.
  globalThis.fetch = () => { throw new Error("no network"); };
  await assertStatic("https://test-club.all-ai-network.org/");
  await assertStatic("https://test-member.all-ai-network.org/");
});

check("a dashboard that errors or sends nonsense serves the static page for the old hub pages", async () => {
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
    for (const p of ["/index.html", "/join", `/?event=${EVENT}`, "/article.html?path=playbooks%2Fsponsorship%2Findex.md"]) {
      await assertStatic(`https://test-club.all-ai-network.org${p}`);
    }
  }
});

check("the 5 s deadline is for the page to start: one that never does is the static page, one that does streams to the end", async () => {
  useFetch((input, init) => {
    const label = new URL(String(input)).pathname.split("/").pop();
    if (label === "hung-club") {
      return new Promise((_, reject) => {
        init?.signal?.addEventListener("abort", () => reject(init.signal.reason));
      });
    }
    if (label === "slow-club") {
      const encoder = new TextEncoder();
      const body = new ReadableStream({
        start(controller) {
          controller.enqueue(encoder.encode("<p>top</p>"));
          const late = setTimeout(() => {
            controller.enqueue(encoder.encode("<p>bottom</p>"));
            controller.close();
          }, PAGE_TIMEOUT_MS + 300);
          init?.signal?.addEventListener("abort", () => {
            clearTimeout(late);
            controller.error(init.signal.reason);
          });
        },
      });
      return new Response(body, { headers: { "content-type": "text/html; charset=utf-8" } });
    }
    return dashboard(input, init);
  });
  const started = Date.now();
  await Promise.all([
    (async () => {
      await assertStatic("https://hung-club.all-ai-network.org/");
      const took = Date.now() - started;
      assert.ok(took >= PAGE_TIMEOUT_MS - 500 && took < PAGE_TIMEOUT_MS + 2000, `gave up after ${took} ms`);
    })(),
    (async () => {
      const res = await run("https://slow-club.all-ai-network.org/");
      assert.ok(res && res.status === 200, "the page is served");
      assert.equal(await res.text(), "<p>top</p><p>bottom</p>", "the whole page arrives");
    })(),
  ]);
  assert.equal(memberCalls().length, 0, "no second wait on a dashboard that never answered");
});

check("a lookup that never answers serves the static page after the 2 s timeout", async () => {
  useFetch((input, init) => new Promise((_, reject) => {
    init?.signal?.addEventListener("abort", () => reject(init.signal.reason));
  }));
  const started = Date.now();
  await assertStatic("https://test-club.all-ai-network.org/join");
  const took = Date.now() - started;
  assert.ok(took >= 1500 && took < 4000, `gave up after ${took} ms`);
});

check("an event link on a chapter doesn't wait on a member lookup that fails", async () => {
  useFetch((input, init) => {
    if (String(input).includes("/api/public/member/")) {
      return new Promise((_, reject) => setTimeout(() => reject(new Error("member lookup failed")), 50));
    }
    return dashboard(input, init);
  });
  await assertMoved(`https://test-club.all-ai-network.org/?event=${EVENT}`, `${DASHBOARD}/e/${EVENT}`);
  await new Promise((resolve) => setTimeout(resolve, 100)); // let the member rejection land
});

async function main() {
  // A run that stops early must not look like a pass: a timer the mocks
  // set doesn't hold the process open, so a hung lookup would otherwise
  // let Node exit 0 halfway through. Fail until proven otherwise, and keep
  // the loop alive until the last case is done.
  process.exitCode = 1;
  const keepAlive = setInterval(() => {}, 1000);
  const unhandled = [];
  process.on("unhandledRejection", (reason) => unhandled.push(reason));
  // MIDDLEWARE= runs these cases against another copy (an older one, to
  // see which of them it fails).
  const file = process.env.MIDDLEWARE || path.resolve(__dirname, "..", "middleware.ts");
  const mod = await import(pathToFileURL(file).href);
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
    console.error(`FAIL: ${failed.length} of ${cases.length} chapter host cases`);
    return;
  }
  process.exitCode = 0;
  console.log(`PASS: ${cases.length} chapter host cases (chapter pages served, old pages lead to them, members served, failures fail open)`);
}

main().catch((error) => { console.error(error); process.exitCode = 1; });

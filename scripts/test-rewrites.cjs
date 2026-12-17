// The hosted deployment's proxies (vercel.json): the Chapter Website's own
// files and public calls reach the dashboard from a chapter's address, and
// nothing this site serves (the hub's pages, a member's portfolio and its
// assets) is ever shadowed by one.
//
//   node scripts/test-rewrites.cjs
//
// Reads vercel.json, vite.config.ts and the folders a build copies, so it
// needs no install and no build. After a build it walks dist/ too.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");
const DASHBOARD = "https://dashboard.all-ai-network.org";

/* The agreed prefixes (the Chapter Website contract, Dec 16): the page's
   own build files, and the public endpoints its forms post to. Nothing
   else is proxied; every other link on the page names the dashboard in
   full. */
const AGREED = [
  { source: "/_next/:path*", destination: `${DASHBOARD}/_next/:path*` },
  { source: "/api/public/:path*", destination: `${DASHBOARD}/api/public/:path*` },
];

const vercel = JSON.parse(fs.readFileSync(path.join(ROOT, "vercel.json"), "utf8"));

/** A vercel.json source as a RegExp over the pathname. Only the two forms
 *  used here are understood (a literal path, or one ending in /:name*), so a
 *  new pattern fails this test until someone has looked at it. */
function sourceRegex(source) {
  const m = /^((?:\/[A-Za-z0-9._-]+)*)(\/:[a-z]+\*)?$/.exec(source);
  assert.ok(m && (m[1] || m[2]), `vercel.json source ${source} is a pattern this test doesn't know`);
  const literal = m[1].replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`^${literal}${m[2] ? "(?:/.*)?" : ""}$`);
}
const rewrites = () => (vercel.rewrites ?? []).map((r) => ({ ...r, re: sourceRegex(r.source) }));
const rewritten = (pathname) => rewrites().filter((r) => r.re.test(pathname)).map((r) => r.source);

/** Every file under `dir`, as the path it is served at under `at`. */
function walk(dir, at) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? walk(path.join(dir, entry.name), `${at}${entry.name}/`)
      : [`${at}${entry.name}`],
  );
}

/** What this deployment serves on its own, on every host it answers. */
function served() {
  const vite = fs.readFileSync(path.join(ROOT, "vite.config.ts"), "utf8");
  const input = /input:\s*\{([\s\S]*?)\}/.exec(vite);
  assert.ok(input, "vite.config.ts names its pages in rollupOptions.input");
  const pages = [...input[1].matchAll(/resolve\(__dirname,\s*['"]([^'"]+\.html)['"]\)/g)].map((m) => `/${m[1]}`);
  assert.ok(pages.includes("/index.html") && pages.includes("/portfolio.html"), `pages found: ${pages}`);
  assert.doesNotMatch(vite, /assetsDir|publicDir|base:\s*['"](?!\.\/)/, "the build still puts its files where this test looks");
  return [
    ...pages,
    // Vite's own output for those pages (build.assetsDir, by default).
    "/assets/index-AbC123.js", "/assets/portfolio-AbC123.css", "/assets/article-AbC123.js",
    // public/ is copied to the root as it is; local/ by copyLocalContent.
    ...walk(path.join(ROOT, "public"), "/"),
    ...walk(path.join(ROOT, "local"), "/local/"),
    // Whatever a build actually wrote, when there is one.
    ...walk(path.join(ROOT, "dist"), "/"),
    // The middleware's paths (it runs first, but a rewrite there would be
    // a second answer for the same address).
    "/", "/index.html", "/join", "/join/", "/article.html",
    // A member portfolio's own requests, and the favicon a browser asks
    // any page for: none of these may ever come from the dashboard.
    "/portfolio.html", "/explore/build-night.jpg", "/portfolio/stamp-mask.png",
    "/fixtures/portfolio/full.json", "/fixtures/portfolio/img/fx-logo.png",
    "/integrations.json", "/all-logo-transparent.png", "/favicon.ico",
  ];
}

const cases = [];
const check = (name, fn) => cases.push({ name, fn });

check("vercel.json only proxies, and only the agreed prefixes, to the same path on the dashboard", () => {
  const allowedKeys = new Set(["$schema", "rewrites", "headers"]);
  for (const key of Object.keys(vercel)) {
    assert.ok(allowedKeys.has(key), `vercel.json sets ${key}, which changes how this site's own paths are served`);
  }
  assert.deepEqual(vercel.rewrites, AGREED);
});

check("no rewrite shadows a file the hub or a member portfolio serves", () => {
  const files = served();
  assert.ok(files.length > 20, `walked only ${files.length} paths`);
  const shadowed = files.filter((p) => rewritten(p).length).map((p) => `${p} (${rewritten(p)})`);
  assert.deepEqual(shadowed, []);
});

check("the Chapter Website's own requests on a chapter's address are proxied", () => {
  for (const p of [
    "/_next/static/immutable/chunks/turbopack-3h_ctkfaeun7f.js",
    "/_next/static/immutable/chunks/3n53_vt7dzp4j.css",
    "/_next/static/immutable/media/237858b39a32779d-s.p.1ii7211jqpzi_.woff2",
    "/_next/static/chunks/app/site/%5Bslug%5D/page-abc.js",
    "/api/public/sponsor/roar", // the contact form
    "/api/public/sponsor-tier", // the tier buttons
  ]) {
    assert.equal(rewritten(p).length, 1, `${p} should reach the dashboard`);
  }
});

check("everything else the page links stays off the proxy (the page names the dashboard in full)", () => {
  for (const p of [
    "/site/roar", "/e/69a49634-e7cb-4d18-9599-c1d8c4c6d16d", "/donate/roar", "/leaderboard/roar",
    "/chapter-site/clips/speaker-hall.mp4", "/icon.svg", "/apple-icon.png", "/sign-in", "/join/abc",
    "/api/rsvp/x", "/api/settings", "/api/publicx/y", "/_nextx/y", "/_vercel/insights/script.js",
  ]) {
    assert.deepEqual(rewritten(p), [], `${p} must not be proxied`);
  }
});

check("rewrite caching: on for the dashboard's immutable build files, off for its API", () => {
  const headers = vercel.headers ?? [];
  assert.deepEqual(
    headers.map((h) => [h.source, h.headers]),
    [
      ["/_next/static/:path*", [{ key: "x-vercel-enable-rewrite-caching", value: "1" }]],
      ["/api/public/:path*", [{ key: "x-vercel-enable-rewrite-caching", value: "0" }]],
    ],
  );
  for (const h of headers) {
    const re = sourceRegex(h.source);
    assert.ok(rewrites().some((r) => r.re.test(h.source.replace(/\/:[a-z]+\*$/, "/x"))), `${h.source} is a proxied path`);
    assert.ok(!served().some((p) => re.test(p)), `${h.source} touches no file of this site`);
  }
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
  console.error(`FAIL: ${failed} of ${cases.length} rewrite cases`);
  process.exitCode = 1;
} else {
  console.log(`PASS: ${cases.length} rewrite cases (the agreed proxies only, nothing of this site shadowed)`);
}

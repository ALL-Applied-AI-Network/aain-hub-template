/**
 * Routing for the HOSTED deployment: the one build that serves every
 * `{label}.all-ai-network.org` address.
 *
 * A chapter's address IS its Chapter Website. The page is built by the
 * dashboard (https://dashboard.all-ai-network.org/site/<slug>), and this
 * address shows it and keeps it in the browser bar (Ben, Dec 16: the link
 * should feel like the chapter owns it, not a sub-page of the dashboard):
 *
 *   GET/HEAD /                     → the Chapter Website, fetched here and
 *                                    returned as this address's own page
 *                                    (query kept, less ?preview, which is
 *                                    the dashboard editor's own)
 *   /?event=<uuid>                 → /e/<uuid>, the dashboard's event page
 *   /index.html                    → /, query kept
 *   /join                          → /#join
 *   /article.html?path=<file>      → that article on all-ai-network.org, or
 *                                    the chapter address when there's no
 *                                    sure match
 *
 * The page's own files and the public calls it makes (/_next/*, and
 * /api/public/* for the contact form and tier buttons) are proxied to the
 * dashboard by vercel.json, not here. Its every other link already names
 * the dashboard in full.
 *
 * The dashboard is asked for the page with `x-chapter-host: <this host>`,
 * which is how it knows to render it rather than send the visitor here
 * (the same page on the dashboard's own host sends visitors to this
 * address). Only the headers the page and Next's client router need are
 * passed on, both ways: never a visitor's cookies or authorization, never
 * a set-cookie back.
 *
 * An old address of a renamed chapter goes straight to the current one, in
 * one hop. The browser keeps a link's #hash across a redirect, and the
 * Chapter Website maps the old hub hashes (#events, #sponsor, #learn ...) to
 * its own sections, so the hash is never handled here.
 *
 * Ship order (README, "Ship order"): the dashboard release that renders
 * /site/<slug> for `x-chapter-host` and links everything in full goes first,
 * then this, then, at least an hour after this is live, the dashboard's
 * redirect of /site/<slug> to this address. The releases before this one
 * forward this address to /site/<slug>, and browsers keep that forward for
 * an hour, so the redirect shipped any sooner would loop for them. Once the
 * redirect is live, it is taken back BEFORE this site goes back to a release
 * older than the one that first served the page here (b94cbd9 and 441566e
 * forward to /site/<slug>): with the redirect live, that loops for everyone.
 *
 * Member portfolios are still SERVED here: `{member-slug}.all-ai-network.org`
 * is answered by this same deployment, from /portfolio.html instead of
 * /index.html, with the member's own title, description and card written
 * into the head for unfurl bots (Discord, Slack, iMessage, LinkedIn) that
 * never run the page's JS. The two slug namespaces are one DNS label space,
 * so a label is tried as a chapter first and as a member only when the
 * dashboard has no chapter by that name: a chapter always wins a collision
 * (mint-time exclusion on the dashboard side is meant to keep collisions
 * from ever happening; this is the belt to that suspender).
 *
 * Everything here FAILS OPEN: any miss, error or timeout serves the
 * untouched static page, which is what a fork on its own domain gets too
 * (no subdomain, no slug, no forward, no rewrite).
 */

/* Only the chapter's page and the old hub pages that now lead to it. Every
   other path (scripts, styles, images, portfolio.html, and the /_next and
   /api/public proxies in vercel.json) is matched by nothing and never waits
   on a lookup. A literal, because the platform reads it without running
   this file; PATHS below repeats it so a host that ignores the matcher (a
   local dev server) still can't touch a script or a stylesheet. */
export const config = { matcher: ["/", "/index.html", "/join", "/join/", "/article.html"] };
const PATHS = new Set(["/", "/index.html", "/join", "/join/", "/article.html"]);

const HUB_DOMAIN = "all-ai-network.org";
const DASHBOARD_ORIGIN = "https://dashboard.all-ai-network.org";
/** aain-content's public site: the shared articles, playbooks and workshops. */
const CONTENT_ORIGIN = "https://all-ai-network.org";
const NETWORK_NAME = "ALL Applied AI Network";

/* Mirrors canonicalSlug() in src/main.ts, minus the baked-hub_id fallback:
   the hosted build has no hub_id, and a fork's own domain must pass through
   untouched rather than borrow somebody's slug. */
const RESERVED_LABELS = new Set([
  "www", "api", "app", "dashboard", "sponsors", "sponsor",
  "admin", "mail", "docs", "status", "cdn", "assets",
]);

function hostnameSlug(host: string): string {
  const h = host.toLowerCase().split(":")[0];
  if (!h.endsWith(`.${HUB_DOMAIN}`)) return "";
  const label = h.slice(0, h.length - HUB_DOMAIN.length - 1);
  if (!label || label.includes(".") || RESERVED_LABELS.has(label)) return "";
  return label;
}

/** A chapter's address, the one every link to its Chapter Website uses. */
function chapterAddress(slug: string): URL {
  return new URL(`https://${slug}.${HUB_DOMAIN}/`);
}

function esc(v: unknown): string {
  return String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/* Every replacement below uses a FUNCTION, never a string. String replacements
   expand $& and $1 in the REPLACEMENT, and esc() emits "&amp;" — so a member
   whose headline contained "$&" could splice arbitrary matched HTML into
   their own head. Same class of bug already fixed in vite.config.ts. */
const STRIP = [
  /<title>[\s\S]*?<\/title>/i,
  /<meta\s+name="description"[^>]*>/gi,
  /<meta\s+property="og:[^"]*"[^>]*>/gi,
  /<meta\s+name="twitter:[^"]*"[^>]*>/gi,
];

/** Hand the request to the static site untouched. Returning nothing is the
 *  cheapest possible fallback — no extra fetch, and nothing that can throw —
 *  which matters because ANY error thrown here is a 500 on a chapter's or a
 *  member's address. This middleware must never be the reason a site is
 *  down. */
const passThrough = undefined;

/** The member and chapter lookups (small JSON): the whole answer, body
 *  included, within 2 s. */
const LOOKUP_TIMEOUT_MS = 2000;

/** The Chapter Website itself: how long to wait for the dashboard to START
 *  answering. A rendered page takes longer than a lookup (0.5 to 1.8 s live,
 *  Dec 16, a cold start more), and a wait that gives up too soon shows the
 *  old hub page to a visitor the dashboard was about to serve. Once the
 *  headers are in, the body streams through with no deadline: an abort
 *  there would cut the page off halfway down. */
const PAGE_TIMEOUT_MS = 5000;

/** Fetch one of our own static pages and swap its head (the member branch). */
async function rewriteHead(
  origin: string,
  page: "/portfolio.html",
  head: string,
  cacheControl: string,
): Promise<Response | undefined> {
  // Only now is the origin HTML actually needed. Fetching it up front meant a
  // blip on that request threw a 500 even for the paths that never used it.
  let res: Response;
  try {
    res = await fetch(new URL(page, origin), {
      headers: { accept: "text/html" },
    });
  } catch {
    return passThrough;
  }
  if (!res.ok) return passThrough;

  let html: string;
  try {
    html = await res.text();
  } catch {
    return passThrough;
  }
  for (const re of STRIP) html = html.replace(re, () => "");
  html = html.replace(/<\/head>/i, () => `    ${head}\n  </head>`);

  return new Response(html, {
    status: 200,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": cacheControl,
    },
  });
}

/* ── Chapters: the page ────────────────────────────────────────────── */

/** What the dashboard is told about the visitor. The browser's own say on
 *  what it accepts and who it is (an unfurl bot gets its metadata up front),
 *  and the headers Next's client router sends when it refetches the page.
 *  Nothing else: above all no cookie and no authorization, which belong to
 *  this address and not to the dashboard.
 *
 *  The two x-nextjs-*request-id headers matter only to `next dev`, which
 *  sends a refetch's debug data to the tab over its hot reload socket by
 *  them: without them the refetch never finishes, and router.refresh() and
 *  router.push() silently do nothing here (seen Dec 16 against next dev;
 *  a production build commits either way). Only a page from next dev sends
 *  them, and a production build ignores them (next 16.4: read under
 *  __NEXT_DEV_SERVER only, and hidden from the app's headers()). */
const PAGE_REQUEST_HEADERS = [
  "accept",
  "accept-language",
  "user-agent",
  "rsc",
  "next-router-state-tree",
  "next-router-prefetch",
  "next-router-segment-prefetch",
  "next-url",
  "x-nextjs-request-id",
  "x-nextjs-html-request-id",
];

/** What the visitor gets back with the page. The body's own description,
 *  caching and preload hints; the headers Next's client router reads on a
 *  refetch (next 16.4: fetch-server-response and the segment cache read
 *  content-type, vary, x-nextjs-deployment-id, -postponed, -stale-time,
 *  -prerender, -rewritten-path and -rewritten-query; the x-action-* ones
 *  only answer a server action, which this page never posts here); and the
 *  page's own security headers. Never set-cookie, never the dashboard's
 *  platform or auth headers (x-clerk-*, x-matched-path, x-vercel-*), and
 *  never x-middleware-*, which the platform would read as instructions.
 *  content-encoding and content-length are left out because fetch has
 *  already decoded the body. */
const PAGE_RESPONSE_HEADERS = [
  "content-type",
  "cache-control",
  "vary",
  "content-language",
  "link",
  "x-robots-tag",
  "x-nextjs-deployment-id",
  "x-nextjs-postponed",
  "x-nextjs-stale-time",
  "x-nextjs-prerender",
  "x-nextjs-rewritten-path",
  "x-nextjs-rewritten-query",
  "content-security-policy",
  "x-frame-options",
  "x-content-type-options",
  "referrer-policy",
  "permissions-policy",
];

/** What a chapter slug can be (aain-content's CHAPTER_SLUG_RE). Anything
 *  else from the dashboard is not trusted into a Location header. */
const CHAPTER_SLUG = /^[a-z0-9][a-z0-9-]{0,79}$/;

/** The dashboard's answer for the page: its response once the headers are
 *  in, or why there isn't one. Never rejects. */
type PageAnswer = Response | "timeout" | "error";

/** The query the dashboard is asked with: the visitor's, less ?preview.
 *  On the dashboard, ?preview=1 is Website ▸ Customize's frame (edit pills,
 *  a contact form that doesn't send), and that frame shows the dashboard's
 *  own /site/<slug>, never this address. Here it can only come from an old
 *  hub preview link (?preview=1&slug=...&theme=...) or a made-up one, and
 *  either gets the Chapter Website everyone sees. With no ?preview the
 *  query goes as it came, byte for byte (the router's ?_rsc included). */
function pageSearch(url: URL): string {
  if (!url.searchParams.has("preview")) return url.search;
  const kept = new URLSearchParams(url.searchParams);
  kept.delete("preview");
  const search = kept.toString();
  return search ? `?${search}` : "";
}

async function askForPage(req: Request, url: URL, label: string): Promise<PageAnswer> {
  const headers = new Headers();
  for (const name of PAGE_REQUEST_HEADERS) {
    const value = req.headers.get(name);
    if (value !== null) headers.set(name, value);
  }
  headers.set("x-chapter-host", url.host);

  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, PAGE_TIMEOUT_MS);
  try {
    return await fetch(`${DASHBOARD_ORIGIN}/site/${encodeURIComponent(label)}${pageSearch(url)}`, {
      method: req.method === "HEAD" ? "HEAD" : "GET",
      headers,
      redirect: "manual",
      signal: controller.signal,
    });
  } catch {
    return timedOut ? "timeout" : "error";
  } finally {
    // The deadline is for the dashboard to start answering. Past this
    // point the body streams to the visitor untimed.
    clearTimeout(timer);
  }
}

/** The page, as this address's own response. */
function servePage(req: Request, res: Response): Response {
  const headers = new Headers();
  for (const name of PAGE_RESPONSE_HEADERS) {
    const value = res.headers.get(name);
    if (value !== null) headers.set(name, value);
  }
  return new Response(req.method === "HEAD" ? null : res.body, {
    status: res.status,
    headers,
  });
}

/** Where a renamed chapter's page lives now: the slug the dashboard's
 *  redirect to /site/<canonical> names, or null for any other redirect. The
 *  label itself is refused too, so a redirect can never point a visitor
 *  back at the address they're on. */
function renamedTo(res: Response, label: string): string | null {
  const location = res.headers.get("location");
  if (!location) return null;
  let to: URL;
  try {
    to = new URL(location, DASHBOARD_ORIGIN);
  } catch {
    return null;
  }
  if (to.origin !== DASHBOARD_ORIGIN) return null;
  const m = /^\/site\/([^/]+)\/?$/.exec(to.pathname);
  if (!m) return null;
  let slug: string;
  try {
    slug = decodeURIComponent(m[1]).toLowerCase();
  } catch {
    return null;
  }
  return CHAPTER_SLUG.test(slug) && slug !== label ? slug : null;
}

/** Let go of a body nobody will read, so it doesn't hold the connection. */
function discard(res: Response): void {
  res.body?.cancel().catch(() => {});
}

/**
 * GET/HEAD "/" on a label: the Chapter Website when the label is a
 * chapter's, the member's portfolio when it is a member's. One dashboard
 * request for a chapter's page view: the page itself answers 404 for a
 * label that isn't a chapter, and only then is the member endpoint asked.
 */
async function homePage(req: Request, url: URL, label: string): Promise<Response | undefined> {
  const answer = await askForPage(req, url, label);
  // A dashboard that never started answering won't answer the member
  // lookup either: serve the static page now rather than wait twice.
  if (answer === "timeout") return passThrough;
  if (answer !== "error") {
    if (answer.status === 200) return servePage(req, answer);
    discard(answer);
    if (answer.status >= 300 && answer.status < 400) {
      const slug = renamedTo(answer, label);
      if (slug) return movedTo(chapterAddress(slug), url.search);
    }
  }
  // 404, the usual way of saying "not a chapter". Anything else (a 5xx, a
  // redirect we don't follow, a failed request) is no page to show either,
  // and a member's portfolio must not go down with the chapter page's
  // renderer, so the member endpoint is asked all the same. For a chapter
  // that answers 404 and the static page is served, as it always was.
  const profile = await lookup(`/api/public/member/${encodeURIComponent(label)}`);
  return profile ? await memberHead(url, label, profile) : passThrough;
}

/* ── Chapters: the old hub pages ───────────────────────────────────── */

/**
 * A permanent move, but one a browser keeps for an hour rather than for
 * good. A 308 with no cache-control is cached with no end date, so a mistake
 * in where it points could never be taken back for anyone who had already
 * followed it. With max-age=3600, rolling this deployment back reaches every
 * visitor within the hour; s-maxage=300 holds shared caches to five minutes.
 */
const FORWARD_CACHE = "public, max-age=3600, s-maxage=300";

function movedTo(to: URL, search = ""): Response {
  if (search) to.search = search;
  return new Response(null, {
    status: 308,
    headers: { location: to.href, "cache-control": FORWARD_CACHE },
  });
}

const EVENT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The event a hub link named (?event=<uuid>), or "" for none or a
 *  malformed one. */
function eventOf(url: URL): string {
  const event = url.searchParams.get("event")?.trim().toLowerCase() ?? "";
  return EVENT_ID.test(event) ? event : "";
}

/**
 * Where an article the hub showed lives on all-ai-network.org, or null.
 *
 * The hub's article.html?path= names a Markdown file in aain-content (it
 * fetched `${content_url}/${path}`), and that repo's own site has a page for
 * each kind of file:
 *
 *   learning/<id>/<leaf>.md     → /article.html?id=<id>, where <leaf> is the
 *                                 id's last part: a learning node's folder IS
 *                                 its id and its one Markdown file is named
 *                                 after the folder (all 34 nodes, Dec 2026)
 *   playbooks/<name>/<file>.md  → /playbook.html?path=<the same path>; that
 *   workshops/<name>/<file>.md    page takes the hub's own path as it is
 *
 * Anything else (a fork's ?local= file, a path that doesn't fit) has no sure
 * home there and goes to the Chapter Website instead.
 */
function articleTarget(search: URLSearchParams): URL | null {
  const path = search.get("path") ?? "";
  if (path.length > 300) return null;
  const learning = /^learning\/((?:[a-z0-9-]+\/)*([a-z0-9-]+))\/\2\.md$/.exec(path);
  if (learning) return new URL(`${CONTENT_ORIGIN}/article.html?id=${encodeURIComponent(learning[1])}`);
  if (/^(?:playbooks|workshops)\/[a-z0-9-]+\/[a-z0-9-]+\.md$/.test(path)) {
    return new URL(`${CONTENT_ORIGIN}/playbook.html?path=${encodeURIComponent(path)}`);
  }
  return null;
}

/** Campaign tags are harmless and someone is counting them, so they follow
 *  a link that leaves for another site. Everything else (?path, ?event,
 *  ?preview, click ids) belonged to the old page. */
function withUtm(to: URL, from: URL): URL {
  for (const [key, value] of from.searchParams) {
    if (/^utm_/i.test(key)) to.searchParams.append(key, value);
  }
  return to;
}

/** Where an old hub page of the chapter `slug` (the canonical one) goes, or
 *  null when the request is for the chapter's page itself and isn't a
 *  redirect at all (a POST to "/"). */
function oldPageTarget(url: URL, slug: string): Response | null {
  const home = chapterAddress(slug);
  switch (url.pathname) {
    case "/join":
    case "/join/":
      home.hash = "join";
      return movedTo(home, url.search);
    case "/article.html":
      return movedTo(withUtm(articleTarget(url.searchParams) ?? home, url));
    default: {
      // "/" and "/index.html". An event link is the event's own page, in
      // one hop; a malformed id is just the chapter's page.
      const event = eventOf(url);
      if (event) return movedTo(withUtm(new URL(`/e/${event}`, DASHBOARD_ORIGIN), url));
      if (url.pathname === "/index.html") return movedTo(home, url.search);
      return null;
    }
  }
}

/** The chapter branch of an old hub page. The bundle's chapter.slug is the
 *  CURRENT slug even when the label is one the chapter used to have, so a
 *  renamed chapter's old address lands in one hop. */
async function chapterRedirect(url: URL, res: Response): Promise<Response | undefined> {
  let slug: string;
  try {
    const data = await res.json();
    slug = String(data?.chapter?.slug ?? "").trim().toLowerCase();
  } catch {
    return passThrough; // a malformed bundle must not take the site down
  }
  if (!CHAPTER_SLUG.test(slug)) return passThrough;
  return oldPageTarget(url, slug) ?? passThrough;
}

/* ── Members ───────────────────────────────────────────────────────── */

/** The member branch — /portfolio.html with the member's name, one-line
 *  description and the dashboard-rendered 1200x630 card. The head mirrors
 *  what src/portfolio.ts sets client-side, for the bots that never run it. */
async function memberHead(
  url: URL,
  slug: string,
  res: Response,
): Promise<Response | undefined> {
  let name = "", headline = "", chapterName = "", updatedAt = "";
  try {
    const data = await res.json();
    name = String(data?.name ?? "").trim();
    headline = String(data?.headline ?? "").trim();
    chapterName = String(data?.chapter?.name ?? "").trim();
    updatedAt = String(data?.updatedAt ?? "").trim();
  } catch {
    return passThrough; // a malformed bundle must not take the page down
  }

  if (!name) return passThrough;

  // Same wording as the /p/ sheet's describe(): true, short, never a placeholder.
  const description =
    headline ||
    (chapterName ? `Member of ${chapterName}` : `Member of the ${NETWORK_NAME}`);
  const title = `${name} — ${chapterName || "Portfolio"}`;
  const pageUrl = `https://${url.host}/`;

  /* Unfurl caches key on the image URL, so a republish that changes the
     card would otherwise show the old one for as long as LinkedIn or Slack
     felt like keeping it. The bundle's updatedAt is the version. */
  const version = Date.parse(updatedAt);
  const image =
    `${DASHBOARD_ORIGIN}/api/public/member-card/${encodeURIComponent(slug)}` +
    (Number.isFinite(version) ? `?v=${version}` : "");

  const head = [
    `<title>${esc(title)}</title>`,
    `<meta name="description" content="${esc(description)}">`,
    `<meta property="og:type" content="profile">`,
    `<meta property="og:site_name" content="${esc(NETWORK_NAME)}">`,
    `<meta property="og:title" content="${esc(title)}">`,
    `<meta property="og:description" content="${esc(description)}">`,
    `<meta property="og:url" content="${esc(pageUrl)}">`,
    `<meta property="og:image" content="${esc(image)}">`,
    `<meta property="og:image:width" content="1200">`,
    `<meta property="og:image:height" content="630">`,
    `<meta name="twitter:card" content="summary_large_image">`,
    `<meta name="twitter:title" content="${esc(title)}">`,
    `<meta name="twitter:description" content="${esc(description)}">`,
    `<meta name="twitter:image" content="${esc(image)}">`,
    `<link rel="canonical" href="${esc(pageUrl)}">`,
  ].join("\n    ");

  // Shorter than the chapter's 300 s so an Unpublish bites within a minute.
  return rewriteHead(
    url.origin,
    "/portfolio.html",
    head,
    "public, s-maxage=60, stale-while-revalidate=600",
  );
}

/** One dashboard lookup that never rejects: the response when the
 *  dashboard answered 2xx in time, otherwise null. */
function lookup(path: string): Promise<Response | null> {
  return fetch(`${DASHBOARD_ORIGIN}${path}`, {
    signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS),
  }).then(
    (res) => (res.ok ? res : null),
    () => null,
  );
}

export default async function middleware(
  req: Request,
): Promise<Response | undefined> {
  try {
    const url = new URL(req.url);
    const label = hostnameSlug(url.host);

    if (!label || !PATHS.has(url.pathname)) return passThrough;

    // The chapter's page. `return await`, so anything a branch throws lands
    // in the catch below, not in a 500.
    const home = url.pathname === "/";
    if (home && !eventOf(url) && (req.method === "GET" || req.method === "HEAD")) {
      return await homePage(req, url, label);
    }

    // An old hub page, or an event link: a redirect for a chapter, so only
    // the bundle is needed to say whose label this is. A member's portfolio
    // is served at "/" only, so that is the one path that also asks the
    // member endpoint, fired together so a member doesn't pay for the
    // chapter miss. Chapter wins a collision: the member lookup is left to
    // finish on its own, body unread.
    const enc = encodeURIComponent(label);
    const chapter = lookup(`/api/public/chapter/${enc}/bundle`);
    const member = home ? lookup(`/api/public/member/${enc}`) : null;

    const bundle = await chapter;
    if (bundle) return await chapterRedirect(url, bundle);

    const profile = member && (await member);
    if (profile) return await memberHead(url, label, profile);
    return passThrough; // neither knows the label: the static page as today
  } catch {
    return passThrough; // unreachable dashboard must not take the site down
  }
}

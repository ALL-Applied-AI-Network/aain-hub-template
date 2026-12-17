/**
 * Routing for the HOSTED deployment: the one build that serves every
 * `{label}.all-ai-network.org` address.
 *
 * Chapters are FORWARDED. Every chapter now has a Chapter Website on the
 * dashboard, https://dashboard.all-ai-network.org/site/<slug> (Ben, Dec 16:
 * forward the old hosted chapter sites to it), so a chapter's address here
 * is a door to that page rather than a page of its own. Chapters on their
 * own site still have this address too, and it forwards the same way:
 *
 *   /  and  /index.html            → /site/<slug>
 *   /?event=<uuid>                 → /e/<uuid>, the dashboard's event page
 *   /join                          → /site/<slug>#join
 *   /article.html?path=<file>      → that article on all-ai-network.org, or
 *                                    /site/<slug> when there's no sure match
 *
 * An old address of a renamed chapter goes straight to the current slug, in
 * one hop. The browser keeps an old link's #hash across a redirect, and the
 * Chapter Website maps the hub's hashes (#events, #sponsor, #learn ...) to
 * its own sections, so the hash is never handled here. utm_* tags ride
 * along; every other query parameter is dropped.
 *
 * Ship this only with or after the dashboard release that expects it
 * (aain-api, Dec 16). The one before it probed this address for the hub
 * template, so behind a forward it reports every hosted chapter's site as
 * not running and refuses to switch a chapter back to it; and its Chapter
 * Website doesn't yet know #team, #members, #merch and the other hub
 * hashes. README, "Ship it after the dashboard".
 *
 * Member portfolios are still SERVED here: `{member-slug}.all-ai-network.org`
 * is answered by this same deployment, from /portfolio.html instead of
 * /index.html, with the member's own title, description and card written
 * into the head for unfurl bots (Discord, Slack, iMessage, LinkedIn) that
 * never run the page's JS. The two slug namespaces are one DNS label space,
 * so a label is resolved against BOTH the chapter bundle and the member
 * endpoint at once, and a chapter always wins a collision (mint-time
 * exclusion on the dashboard side is meant to keep collisions from ever
 * happening; this is the belt to that suspender).
 *
 * Everything here FAILS OPEN: any miss, error or timeout serves the
 * untouched static page, which is what a fork on its own domain gets too
 * (no subdomain, no slug, no forward, no rewrite).
 */

/* Only the pages a chapter is forwarded from, and the homepage a member is
   served on. Everything else (scripts, styles, images, portfolio.html) is
   matched by nothing and never waits on a lookup. A literal, because the
   platform reads it without running this file; PATHS below repeats it so a
   host that ignores the matcher (a local dev server) still can't forward a
   script or a stylesheet. */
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
 *  member's address. This middleware exists to forward a link and improve a
 *  meta tag; it must never be the reason a site is down. */
const passThrough = undefined;

/** Both lookups share one wall-clock budget: they are fired together, each
 *  with its own 2 s abort, so the slowest possible middleware pass is still
 *  ~2 s, not 4 — a member page must not pay for the chapter miss first. */
const LOOKUP_TIMEOUT_MS = 2000;

/** Fetch one of our own static pages and swap its head (the member branch;
 *  chapters are forwarded, not rewritten). */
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

/* ── Chapters: the forward ─────────────────────────────────────────── */

/**
 * A permanent move, but one a browser keeps for an hour rather than for
 * good. A 308 with no cache-control is cached with no end date, so a mistake
 * in where it points could never be taken back for anyone who had already
 * followed it. With max-age=3600, rolling this deployment back reaches every
 * visitor within the hour; s-maxage=300 holds shared caches to five minutes.
 */
const FORWARD_CACHE = "public, max-age=3600, s-maxage=300";

const EVENT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** What a chapter slug can be (aain-content's CHAPTER_SLUG_RE). Anything
 *  else in a bundle is not trusted into a Location header. */
const CHAPTER_SLUG = /^[a-z0-9][a-z0-9-]{0,79}$/;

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
function articleTarget(search: URLSearchParams): string | null {
  const path = search.get("path") ?? "";
  if (path.length > 300) return null;
  const learning = /^learning\/((?:[a-z0-9-]+\/)*([a-z0-9-]+))\/\2\.md$/.exec(path);
  if (learning) return `${CONTENT_ORIGIN}/article.html?id=${encodeURIComponent(learning[1])}`;
  if (/^(?:playbooks|workshops)\/[a-z0-9-]+\/[a-z0-9-]+\.md$/.test(path)) {
    return `${CONTENT_ORIGIN}/playbook.html?path=${encodeURIComponent(path)}`;
  }
  return null;
}

/** Where a chapter's old address goes now. `slug` is the canonical one. */
function forwardTarget(url: URL, slug: string): URL {
  const site = new URL(`/site/${encodeURIComponent(slug)}`, DASHBOARD_ORIGIN);
  let to = site;
  if (url.pathname === "/join" || url.pathname === "/join/") {
    to.hash = "join";
  } else if (url.pathname === "/article.html") {
    to = new URL(articleTarget(url.searchParams) ?? site.href);
  } else {
    // "/" and "/index.html". An event link is the event's own page; a
    // malformed id is just the chapter's.
    const event = url.searchParams.get("event")?.trim().toLowerCase() ?? "";
    if (EVENT_ID.test(event)) to = new URL(`/e/${event}`, DASHBOARD_ORIGIN);
  }
  // Campaign tags are harmless and someone is counting them. Everything
  // else (?preview, ?slug, ?event, ?path, click ids) belongs to the old page.
  for (const [key, value] of url.searchParams) {
    if (/^utm_/i.test(key)) to.searchParams.append(key, value);
  }
  return to;
}

/** The chapter branch: a 308 to wherever this address went. The bundle's
 *  chapter.slug is the CURRENT slug even when the label is one the chapter
 *  used to have, so a renamed chapter's old address lands in one hop. */
async function chapterForward(url: URL, res: Response): Promise<Response | undefined> {
  let slug: string;
  try {
    const data = await res.json();
    slug = String(data?.chapter?.slug ?? "").trim().toLowerCase();
  } catch {
    return passThrough; // a malformed bundle must not take the site down
  }
  if (!CHAPTER_SLUG.test(slug)) return passThrough;
  return new Response(null, {
    status: 308,
    headers: {
      location: forwardTarget(url, slug).href,
      "cache-control": FORWARD_CACHE,
    },
  });
}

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
    const slug = hostnameSlug(url.host);

    if (!slug || !PATHS.has(url.pathname)) return passThrough;

    const enc = encodeURIComponent(slug);
    // A member's portfolio is served at "/" only, so that is the one path
    // that asks the member endpoint; the others only forward chapters.
    // Fired together, so a member page doesn't pay for the chapter miss.
    const home = url.pathname === "/";
    const chapter = lookup(`/api/public/chapter/${enc}/bundle`);
    const member = home ? lookup(`/api/public/member/${enc}`) : null;

    // Chapter wins a collision: a club's address is never displaced by a
    // member who happened to mint the same label. The member lookup is
    // left to finish on its own, body unread. `return await`, so anything
    // either branch throws lands in the catch below, not in a 500.
    const bundle = await chapter;
    if (bundle) return await chapterForward(url, bundle);

    const profile = member && (await member);
    if (profile) return await memberHead(url, slug, profile);
    return passThrough; // neither knows the label: the static page as today
  } catch {
    return passThrough; // unreachable dashboard must not take the site down
  }
}

<p align="center">
  <a href="https://all-ai-network.org">
    <img src="public/all-logo-transparent.png" alt="ALL Applied AI Network" width="140" />
  </a>
</p>

<h1 align="center">ALL Applied AI Network — Hub Template</h1>

<p align="center">
  <strong>Fork this repo. Edit one file. Your chapter website is live.</strong>
</p>

<p align="center">
  <a href="https://all-applied-ai-network.github.io/aain-hub-template/">Demo</a> ·
  <a href="#quick-start">Quick Start</a> ·
  <a href="#customization">Customization</a> ·
  <a href="https://github.com/ALL-Applied-AI-Network/aain-content">Content Library</a>
</p>

<p align="center">
  <a href="https://github.com/ALL-Applied-AI-Network/aain-hub-template/actions/workflows/pages.yml"><img src="https://img.shields.io/github/actions/workflow/status/ALL-Applied-AI-Network/aain-hub-template/pages.yml?label=pages%20deploy&style=flat-square" alt="Deploy" /></a>
  <a href="LICENSE.md"><img src="https://img.shields.io/badge/license-MIT-green?style=flat-square" alt="License" /></a>
</p>

---

This is the website template for chapters in the **ALL Applied AI Network**. It gives every university AI club a professional website that automatically pulls curriculum, workshops, and playbooks from the [shared content library](https://github.com/ALL-Applied-AI-Network/aain-content).

**[See the live demo &rarr;](https://all-applied-ai-network.github.io/aain-hub-template/)**

## Quick Start

### Option 1: Start a new chapter website

1. Click **[Use this template](https://github.com/ALL-Applied-AI-Network/aain-hub-template/generate)** (green button, top right)
2. Name your repo (e.g., `msoe-ai-club`)
3. Edit **`hub.config.json`** with your chapter details (see [Customization](#customization) for all options)
4. Enable GitHub Pages in your repo settings (Settings > Pages > Source: GitHub Actions)
5. Push — your site deploys automatically

Your site is now live at `https://{your-username}.github.io/{repo-name}/`.

### Option 2: Custom subdomain (e.g., `msoe.all-ai-network.org`)

Want your site at a subdomain on the ALL network domain? After completing the steps above:

1. Contact the ALL network team to request a subdomain
2. We add a DNS record pointing `{your-hub}.all-ai-network.org` to your GitHub Pages site
3. Add your subdomain to your repo's Pages settings (Settings > Pages > Custom domain)

That's it — GitHub handles HTTPS automatically.

### Option 3: Hook into an existing website

If your chapter already has a website and you just want the content, fetch directly from the content library:

```typescript
const CONTENT = 'https://all-ai-network.org';

// Get the full learning tree (nodes, edges, prerequisites)
const tree = await fetch(`${CONTENT}/tree.json`).then(r => r.json());

// Get a content manifest (all playbooks, workshops, learning nodes)
const manifest = await fetch(`${CONTENT}/manifest.json`).then(r => r.json());

// Fetch a specific article as markdown
const article = await fetch(`${CONTENT}/learning/foundations/what-is-ai/what-is-ai.md`).then(r => r.text());
```

The content library is a static JSON + Markdown API — no authentication, no SDK, no dependencies. Fetch and render however you want.

## What you get

- **Learning tree** — Shared curriculum rendered inline on your site. Starts at absolute zero, builds to shipping AI products.
- **Workshops** — Hands-on session content with facilitator guides. Ready to run at your next meeting.
- **Playbooks** — Operational guides for running a hub: getting started, sponsors, hackathons, speaker series, research groups.
- **Events** — List your club's upcoming events, meetings, and hackathons right in the config.
- **Officers** — Showcase your leadership team with names, roles, and optional photos.
- **Custom about** — Write your club's story in the config — no HTML editing required.
- **Auto-deploy** — Push to `main` and GitHub Pages deploys. No CI config needed.
- **Theming** — Set two colors in the config and the entire site adapts.
- **Inline content** — Articles render on your site, not on a separate domain. Students stay on your hub.

Content updates happen upstream in [`aain-content`](https://github.com/ALL-Applied-AI-Network/aain-content). Your hub fetches it at runtime — when the network adds a new learning node or workshop, every hub gets it automatically.

## Dashboard integrations

Every hub can pull live data from the ALL Applied AI Network dashboard — events, leaderboard, chapter stats, badges, merch, projects, socials, and the learning tree. The canonical list lives in **[`public/integrations.json`](./public/integrations.json)**, which describes every supported endpoint with code snippets, response shapes, and agent prompts.

**No API key required.** Everything above is reachable through one public, CORS-open endpoint:

```
GET https://dashboard.all-ai-network.org/api/public/chapter/{hub_id}/bundle
```

That matters because this template is a static Vite build served from GitHub Pages. There is no server, and every `VITE_*` environment variable is inlined into the JavaScript shipped to visitors — so a key placed there would be public. The authenticated `/api/v1/*` endpoints exist for chapter sites that genuinely run code on a server; a static hub should never use them. Each module in `integrations.json` names its keyless route under `publicSource`.

This file is the single source of truth:
- The **hub template** itself uses these definitions to render live widgets.
- The **dashboard** (`dashboard.all-ai-network.org/website`) fetches this file and surfaces the same snippets to every hub.

To add a new integration, edit `integrations.json` here. Both surfaces update on the next deploy.

## Dashboard-controlled config (theme, logo, sections)

**Anything your eboard might want to change without opening this repo is controlled from the dashboard's Website → Customize tab, not `hub.config.json`.** The hub-template fetches this config at every page load from a public, no-auth endpoint:

```
GET https://dashboard.all-ai-network.org/api/public/config/{hub_id}
```

where `{hub_id}` matches `hub_id` in `hub.config.json` (also your chapter slug on the dashboard). Response:

```json
{
  "config": {
    "theme":    { "primary": "#4f8fea", "accent": "#a855f7" },
    "logo_url": "https://.../logo.png" | null,
    "sections": { "hero": true, "events": true, "leaderboard": true, ... },
    "updated_at": "2026-04-19T19:14:02.000Z"
  }
}
```

[`src/main.ts`](src/main.ts) applies the response on load:
- **Theme** → sets `--color-primary`, `--color-accent`, `--color-primary-rgb` on `:root` so the whole site recolors without a rebuild.
- **Logo** → swaps the `#nav-logo-img` element in for the text acronym when `logo_url` is non-null.
- **Sections** → any section toggled off is **removed from the DOM entirely** (not just hidden) along with its nav link, so layouts don't end up with visual gaps.

**Fallback behavior:** if the fetch fails (dashboard unreachable, CORS hiccup, no chapter row yet), the page falls back to the bundled `hub.config.json` — the site always renders.

**For AI agents maintaining a forked hub site:** don't duplicate these values into `hub.config.json` — they're the dashboard's responsibility. The local config is the offline / first-deploy fallback only. If you need to add a new section that should be togglable from the dashboard, add its key to `KNOWN_SECTIONS` in `aain-api/src/lib/hub-config.ts` and to the `SECTION_MAP` in `src/main.ts::applyRemoteSections`.

### Preview mode

The template accepts `?preview=1` query params so the dashboard's Customize tab can iframe it and show the eboard a live preview of their in-progress edits before they save. In preview mode we skip the remote fetch and apply overrides from the URL instead.

| Param | Purpose |
| --- | --- |
| `preview=1` | Required. Enables preview mode. |
| `primary` | Primary color (URL-encoded hex). |
| `accent` | Accent color (URL-encoded hex). |
| `logo` | Full URL to a custom logo. Empty string = explicitly clear; missing = use default. |
| `off` | Comma-separated list of disabled section keys, e.g. `events,merch`. |

Example:

```
https://all-applied-ai-network.github.io/aain-hub-template/?preview=1&primary=%234f8fea&accent=%23a855f7&off=events,merch
```

When adding new URL-driven overrides, handle them in [`applyPreviewFromParams`](src/main.ts) and document them here so the dashboard's preview builder stays in sync.

## Customization

Everything is driven by `hub.config.json`. Here's the full config with all options:

```json
{
  "hub_name": "MSOE AI Club",
  "hub_acronym": "MAIC",
  "hub_id": "msoe-ai-club",
  "university": "Milwaukee School of Engineering",
  "description": "Building the next generation of applied AI engineers.",
  "about": "Your club's story goes here. This text appears in the About section.\n\nUse \\n for paragraph breaks. No HTML needed.",
  "theme": {
    "primary_color": "#B1003E",
    "accent_color": "#06b6d4"
  },
  "links": {
    "discord": "https://discord.gg/your-server",
    "github": "https://github.com/your-org",
    "instagram": "",
    "linkedin": "",
    "email": "ai-club@msoe.edu"
  },
  "officers": [
    { "name": "Alex Johnson", "role": "President", "image": "" },
    { "name": "Sam Rivera", "role": "VP of Engineering", "image": "" }
  ],
  "events": [
    {
      "title": "Weekly Meeting",
      "date": "Every Thursday",
      "time": "7:00 PM",
      "location": "Room 201, Engineering Hall",
      "description": "Hands-on workshop and project time."
    }
  ],
  "features": {
    "learning_tree": true,
    "playbooks": true,
    "workshops": true
  },
  "content": {
    "exclude_paths": ["advanced/research-papers"],
    "custom_order": ["learning/foundations/what-is-ai/what-is-ai.md", "learning/foundations/python-setup/python-setup.md"],
    "local_content": [
      {
        "title": "Fall 2025 Innovation Labs Recap",
        "description": "Project highlights from our first Innovation Labs event.",
        "path": "local/innovation-labs-fall-2025.md",
        "type": "local",
        "section": "learning",
        "thumbnail": ""
      }
    ]
  },
  "content_url": "https://all-ai-network.org"
}
```

### Branding

| Field | What it does |
|---|---|
| `hub_name` | Full name — used in hero, page title, nav |
| `hub_acronym` | Short name — gradient wordmark in the nav bar |
| `description` | One-liner shown below the title in the hero |
| `about` | Your club's story (About section). Use `\n` for paragraph breaks. |

### Theming

Set `primary_color` and `accent_color`. These drive the hero gradient, nav wordmark, buttons, card hover effects, and accents across the entire site. Choose your university's brand colors.

### Events

Add upcoming events as an array. Each event shows a date card, title, location, and description. Remove the array or leave it empty to hide the Events section entirely.

Published dashboard events also have a shareable student page at `/?event={event-id}`. Event cards open that page with the chapter's navigation intact. It embeds the ALL event page, so the description, materials, phase schedule, RSVPs and project workspace stay in sync with the dashboard. The query route also works on GitHub Pages forks under a repository path, without a custom server or rewrite rule.

The embedded page validates that the chapter hosts or co-hosts the event. It resizes through messages checked against the ALL dashboard origin, the iframe window and the event ID. Dashboard actions open outside the iframe. Chapters using their own custom website can share the standalone flyer at `https://dashboard.all-ai-network.org/e/{event-id}` instead.

### Officers

Add your leadership team. Each officer gets an avatar (initials if no image provided), name, and role. They render on the **About** page, alongside your club's own About text — not beside the leaderboard, which is a score members earn and an eboard is not competing for. Remove the array and, if you also have no About text, the About tab disappears with it.

### Features

Toggle content sections on or off:

```json
"features": {
  "learning_tree": true,
  "playbooks": true,
  "workshops": false
}
```

Disabled sections and their nav links are hidden entirely.

### Content Customization

The `content` block lets you curate what your hub shows — exclude content that's not relevant to your chapter, set a custom learning order, and add your own local articles.

#### Exclude content

Remove specific paths from the shared content library. Useful for hiding advanced topics your club hasn't reached yet, or content that doesn't fit your focus:

```json
"exclude_paths": ["advanced/research-papers", "learning/specialized/robotics"]
```

Paths match exactly or as prefixes — `"advanced"` excludes everything under the `advanced/` folder.

#### Custom ordering

Control the order content appears on your site instead of the default alphabetical sort:

```json
"custom_order": [
  "learning/foundations/what-is-ai/what-is-ai.md",
  "learning/foundations/python-setup/python-setup.md"
]
```

Items listed here appear first, in the order specified. Everything else follows alphabetically after.

#### Local content

Add your own markdown articles — event recaps, project write-ups, sponsor spotlights, announcements — that live in your hub repo, not the shared content library:

```json
"local_content": [
  {
    "title": "Fall 2025 Innovation Labs Recap",
    "description": "Project highlights and outcomes from our first Innovation Labs event.",
    "path": "local/innovation-labs-fall-2025.md",
    "type": "local",
    "section": "learning",
    "thumbnail": ""
  }
]
```

| Field | What it does |
|---|---|
| `title` | Card title on the home page |
| `description` | Card description text |
| `path` | Path to your `.md` file relative to the repo root (must be in `local/`) |
| `section` | Where the card appears: `"learning"`, `"workshops"`, or `"playbooks"` |
| `thumbnail` | Optional image path (relative to repo root) |

Local content cards are tagged with a **Chapter** badge so students can distinguish hub-specific content from the shared curriculum. Drop your `.md` files in the `local/` folder and reference them in the config.

### Social links

Fill in what you have, leave the rest empty. Only links with URLs appear on the site.

## The hosted deployment (`{slug}.all-ai-network.org`)

ALL runs one copy of this template on Vercel for the whole `*.all-ai-network.org` wildcard. It has no `hub_id`: [`middleware.ts`](middleware.ts) reads the label from the hostname and asks the dashboard whether it is a chapter or a member.

**A chapter's address is its Chapter Website.** The dashboard builds every chapter's Chapter Website, and `https://{slug}.all-ai-network.org/` shows it, with that address staying in the browser bar. The middleware asks the dashboard for `https://dashboard.all-ai-network.org/site/{slug}` (query included, less `?preview`, which is the dashboard editor's own), telling it the chapter's host in `x-chapter-host`, and answers with the page. Only the headers the page and Next's client router need are passed on, both ways: a visitor's cookies and authorization never reach the dashboard, and the dashboard's `set-cookie` never reaches the visitor.

The page's own files and the public calls it makes go to the dashboard through two proxies in [`vercel.json`](vercel.json), so they work on the chapter's address too:

| Path | Goes to | What asks for it |
|---|---|---|
| `/_next/*` | the same path on the dashboard | the page's scripts, styles and fonts |
| `/api/public/*` | the same path on the dashboard | the contact form and the tier buttons |

Everything else the page links (donating, joining, event pages, signing in, member pages, pictures) names `https://dashboard.all-ai-network.org` in full. This site serves nothing under either path, and `node scripts/test-rewrites.cjs` fails if a proxy would ever shadow one of its files or anything a member portfolio loads. The CDN keeps the dashboard's build files, which never change (`x-vercel-enable-rewrite-caching: 1`), and never keeps its API answers (`0`), which only the dashboard can purge.

The old hub pages lead to the page:

| Old address | Goes to (308) |
|---|---|
| `/?event={event-id}` | `https://dashboard.all-ai-network.org/e/{event-id}`, the event's page (a malformed id is just the chapter's page) |
| `/index.html` | `/`, query kept |
| `/join` | `/#join`, query kept |
| `/article.html?path=learning/{id}/{name}.md` | `https://all-ai-network.org/article.html?id={id}` |
| `/article.html?path=playbooks/...` or `workshops/...` | `https://all-ai-network.org/playbook.html?path=...` |
| any other `/article.html` | `/` |

An old address of a renamed chapter goes straight to the current one, `https://{current-slug}.all-ai-network.org/`, in one hop. The browser keeps a link's `#hash` (`#events`, `#sponsor`, `#learn`...) and the page lands on the section it became. A link that leaves for another site keeps its `utm_*` tags and drops the rest of the query. Every redirect is a 308 that browsers keep for an hour (`max-age=3600`), so rolling the deployment back reaches everyone within the hour.

**Member portfolios are still served here.** `{member-slug}.all-ai-network.org` gets `portfolio.html`, with the member's name, headline and card written into the page head for link previews. The dashboard is asked for a chapter page first, and the member endpoint only when it has no chapter by that name, so a chapter wins if a label is both and a chapter's page costs one request.

**It fails open.** If the dashboard hasn't started sending the page within 5 seconds (2 for the lookups behind the redirects and the portfolio), is down, or answers with something unexpected, the static page is served as it is. A redirect from the dashboard to anywhere but another chapter's `/site/{slug}` is never passed on, so this address can't loop. A fork on its own domain never reaches any of this.

**Ship order.** Three releases, in this order. Each leaves every page working:

1. The dashboard (aain-api) release that renders `/site/{slug}` for a request with `x-chapter-host`, names the dashboard in full in every link on the page, gives the chapter's address as its canonical, and accepts the chapter's host on the page's public POSTs. Until this deployment ships, chapter addresses keep forwarding to `/site/{slug}`, which still works.
2. This. To check once it's live: `https://{slug}.all-ai-network.org/` shows the Chapter Website and keeps that address in the bar, its source has `<link rel="canonical" href="https://{slug}.all-ai-network.org/">`, the contact form sends, `/join` opens the Join section, and a member's address still shows the portfolio.
3. The dashboard's redirect of `/site/{slug}` to `https://{slug}.all-ai-network.org/`, **at least an hour after step 2 is live** (deployed and serving, not just merged). The two releases before step 2 (`b94cbd9`, `441566e`) forward the chapter's address to `/site/{slug}` with `max-age=3600`, and a browser that followed that forward goes straight to `/site/{slug}` for the next hour without asking this site again. Shipped any sooner, step 3 sends that browser back to the address, its kept forward sends it to `/site/{slug}` again, and it loops (`ERR_TOO_MANY_REDIRECTS`) until the hour is up.

Shipped before step 1, this still shows the page, but links the old dashboard release writes as paths on its own host (the video, the leaderboard, the donation page) miss, and its canonical names the dashboard.

**Rolling back, once step 3 is live.** Before this site goes back to a release older than step 2 (the commit headed "Chapter address: the Chapter Website shows at {slug}.all-ai-network.org"), take step 3 back. The two releases just before step 2 (`b94cbd9`, `441566e`) forward the chapter's address to `/site/{slug}`, and with step 3 live that loops for every visitor, not only the ones holding a forward; older ones leave nobody a way to the Chapter Website. Taking step 3 back works at once: the dashboard's redirect is sent `no-store`, so no browser keeps it. To bring step 3 back afterwards, ship step 2 again and wait the hour again.

## Development

```bash
npm install
npm run dev       # Local dev server with hot reload
npm run build     # Production build to dist/
npm run preview   # Preview production build
node scripts/test-chapter-host.cjs   # The hosted deployment's routing (no install needed)
node scripts/test-rewrites.cjs       # Its vercel.json proxies shadow nothing of this site
node scripts/test-ship-order.cjs     # Its ship order and rollback note match the releases they name
```

## Project Structure

```
hub.config.json          Your chapter identity, theme, content curation, and feature flags
index.html               Home page
article.html             Inline content viewer (learning articles, workshops, playbooks)
middleware.ts            The hosted deployment only: serves each chapter's Chapter Website at its address, and member portfolios
vercel.json              Vercel only: proxies the Chapter Website's files and public calls to the dashboard
local/                   Your chapter's own markdown content (event recaps, projects, etc.)
src/
├── main.ts              Home page: config, content fetching, filtering, rendering
├── article.ts           Article page: markdown rendering with custom directives
└── styles/
    ├── hub.css          Home page styles (themed by config)
    └── article.css      Article content styles (callouts, code blocks, tabs, etc.)
.github/
└── workflows/
    └── pages.yml        GitHub Pages auto-deploy on push to main
```

## Tech Stack

| Layer | Technology |
|---|---|
| Build | Vite |
| Language | TypeScript |
| Markdown | marked + DOMPurify (with custom directive support) |
| Styling | Vanilla CSS (no framework dependencies) |
| Content | Fetched at runtime from [`aain-content`](https://github.com/ALL-Applied-AI-Network/aain-content) GitHub Pages |
| Deployment | GitHub Pages (via GitHub Actions); ALL's hosted copy runs on Vercel |

---

<p align="center">
  Part of the <a href="https://github.com/ALL-Applied-AI-Network">ALL Applied AI Network</a> — open-source curriculum, free forever.
</p>

<p align="center">
  <sub>&copy; 2026 ALL Applied AI Network LLC. All rights reserved.</sub><br />
  <sub>ALL Applied AI Network&trade; and the ALL logo are trademarks of ALL Applied AI Network LLC.</sub>
</p>

# FreePornOceans — multi-source video aggregators

A Next.js aggregator in the style of FreePorn.GG / FreshPorno. It hosts
**nothing**: catalogues and metadata are scraped live from the source
sites (with a short in-memory cache), thumbnails load from the sources'
own CDNs, and videos play through the sources' official embeds or —
for SOURCE 01 (FreshPorno), SOURCE 04 (xHamster) and SOURCE 05
(WatchPorn.to) — FreepClone's own
built-in players (see Playback). No database, no API keys.

## Sources

> **⚠️ Source display names — read this first (renamed 2026-12-09).**
> On the website itself, visitors only ever see the sources as
> **SOURCE 01, SOURCE 02, SOURCE 03, SOURCE 04 and SOURCE 05** — in the header
> nav, page titles, section headings, the badge on every video card,
> search tabs, and the watch-page source chip. The real site names
> below are **maintainer-only** information, kept in this README (and
> in the internal source keys and URLs in `src/lib/kvs.ts`) so the
> old ↔ new mapping is never confused:
>
> | Display name (what visitors see) | Old name (real site) | Internal key |
> | -------------------------------- | -------------------- | ------------ |
> | **SOURCE 01** | FreshPorno  | `fresh`    |
> | **SOURCE 02** | FreePorn.GG | `gg`       |
> | **SOURCE 03** | XVIDAPI     | `xvid`     |
> | **SOURCE 04** | xHamster    | `xhamster` |
> | **SOURCE 05** | WatchPorn.to | `watchporn` |
>
> Only the display names changed. Internal keys, routes (`/gg`,
> `/fresh`, `/xvid`, `/xhamster`, `/watchporn`) and the real source URLs are
> unchanged — the scrapers depend on them.

| Key       | Display name | Real site   | URL |
| --------- | ------------ | ----------- | --- |
| `fresh`   | SOURCE 01    | FreshPorno  | https://freshporno.org |
| `gg`      | SOURCE 02    | FreePorn.GG | https://www.freeporn.gg — one source covers the same catalogue and video IDs on all three mirrors: https://www.freepornvideos.xxx and https://fullporn.to |
| `xvid`    | SOURCE 03    | XVIDAPI     | https://xvidapi.com — ~6.6M videos via its open data API; 64 categories, 14 languages |
| `xhamster`| SOURCE 04    | xHamster    | https://xhamster.com — listings, search and 387 categories scraped from its server-rendered pages |
| `watchporn`| SOURCE 05   | WatchPorn.to | https://watchporn.to — ~153k videos; listings, search and categories scraped from its server-rendered KVS pages |

## Playback

- **SOURCE 02 (FreePorn.GG)** — one player: *Player 1 · Own Player*
  (built 2026-12-10, same type as Source 01) — ad-free, no logo,
  quality selector inside the player only (top-right ⚙, also in
  fullscreen; 480p / 720p / 2160p where available, default 480p),
  streamed through `/api/gg-stream`. Both embed players were removed
  completely on 2026-12-10; there is no Player 2 on Source 02.
- **SOURCE 01 (FreshPorno)** — two players, switchable with pills on
  the watch page: *Player 1 · Own Player* (default, rebuilt
  2026-12-10) and *Player 2 · SOURCE 01* (the official KVS embed).
  The embed carries a start ad and a pause ad that no setting can
  remove, and cleaning it breaks playback, so Player 1 plays the
  video file in FreepClone's own player instead — no ads, no logo —
  with the same in-player quality selector only (top-right ⚙;
  480p / 720p / 1080p where available, default 480p so it starts
  fast on mobile data). The file is streamed
  through `/api/fresh-stream` (see below), so first play can take a
  few seconds to buffer.
- **SOURCE 03 (XVIDAPI)** — the upload18.net embed.
- **SOURCE 04 (xHamster)** — FreepClone's own player (hls.js): xHamster's embeds
  never actually play, so the watch page plays the direct HLS stream
  printed on the video page instead, with quality pills (144p–1080p,
  default 480p).
- **SOURCE 05 (WatchPorn.to)** — one player: *Player 1 · Own Player*
  (built 2026-12-13) — ad-free, no logo, in-player quality selector
  (720p / 1080p where available), streamed through `/api/wp-stream`.
  Their embed's pre-roll and pause ads are bypassed entirely; there
  is no Player 2 embed on Source 05.

## Ad blocking

Embed iframes on watch pages are sandboxed (no popups, no top
navigation). That is the whole embed-side system: the former
`/api/player` cleaning proxy existed only for SOURCE 02's deleted
Player 1 and was removed with it on 2026-12-10.

| Player | Ad blocking |
| ------ | ----------- |
| Player 1 · Own Player (SOURCE 02) | **Full** — own player, no ads at all; file streamed via `/api/gg-stream` |
| Player 1 · Own Player (SOURCE 01) | **Full** — own player, no ads at all (start/pause ads gone); file streamed via `/api/fresh-stream` |
| Player 2 · SOURCE 01 (FreshPorno embed) | Popups only — loads direct, sandboxed; its start and pause ads remain |
| SOURCE 03 — XVIDAPI (upload18) | None — the player detects sandboxing and refuses to play, so it loads direct with no sandbox |
| SOURCE 04 (xHamster) | Not needed — own player, no ads |
| Player 1 · Own Player (SOURCE 05) | **Full** — own player, no ads at all; file streamed via `/api/wp-stream` |

### On/off switch

The sandbox is controlled by one environment variable:

```
PLAYER_ADBLOCK_ON_OFF
```

- unset, `on`, `true`, `1` → **ON** (default)
- `off`, `false`, `0`, `no` → **OFF**: every embed loads directly
  with no sandbox, exactly as before the feature existed

Set it in the hosting dashboard (Cloudflare Pages → Settings →
Environment variables, or Netlify → Site settings → Environment
variables) and redeploy for the change to take effect. Note the
switch only controls the sandbox above — SOURCE 01's Own Player is
ad-free either way, so setting it `on` never removed the FreshPorno
embed's start/pause ads; Player 1 exists for that.

### Site ads — JavEnglish type (2026-12-11)

Watch pages carry the JavEnglish ad stack foundation: every
placement is marked with a visible placeholder box (no real ads)
until its Netlify environment variable tag is set, then the tag
renders instead. Hide markers with
`NEXT_PUBLIC_AD_PLACEHOLDERS=off`. No ads inside the own player.

| Slot | Env var |
|---|---|
| Top banner above player | `NEXT_PUBLIC_AD_BANNER_HTML` |
| Native strip above player | `NEXT_PUBLIC_AD_NATIVE_ABOVE_HTML` |
| Native strip below player | `NEXT_PUBLIC_AD_NATIVE_BELOW_HTML` |
| Sticky floating (closable) | `NEXT_PUBLIC_AD_STICKY_HTML` |
| Popunder script (optional) | `NEXT_PUBLIC_AD_POPUNDER_HTML` |
| VAST outstream gate | `NEXT_PUBLIC_AD_VAST_URL` |
| Gate cooldown hours (default 3) | `NEXT_PUBLIC_AD_VAST_COOLDOWN_HOURS` |

Paste each network's tag for this domain (HilltopAds/ExoClick zone
created for freepclone-vaoh.netlify.app), then redeploy. The
outstream gate shows the VAST ad in the player spot with Visit/Skip
(skip after 5s) and a **▶ Server 1** button below; tapping Server 1,
Skip, or the ad ending/failing swaps in the real player in the same
spot. Frequency-capped by the `vast_last_shown` cookie; no fill or
cooldown active = real player directly, video never blocked.

### SOURCE 01 own-player stream (`/api/fresh-stream`)

FreshPorno's bare `get_file` URLs answer 404 outside its official
player (referer/fetch-destination check), even to a server fetch
carrying the page's cookies. The video page's **Download links**
(`…/<id>_720p.mp4/?download=…`) do answer server fetches, so
`/api/fresh-stream?id=<video-id>&q=<height>` fetches the video page,
picks the requested quality's download link, and streams the file
back relaying `Range` both ways (seeking works; plain non-range
requests are converted to `bytes=0-` upstream, which the download
redirect requires). The last working page session is cached
in-isolate for 5 minutes. All SOURCE 01 viewing bandwidth passes
through this route.

### SOURCE 02 own-player stream (`/api/gg-stream`)

Same design for FreePorn.GG: `/api/gg-stream?id=<video-id>&q=<height>`
fetches the GG video page, picks this video's own file for the
requested quality (…_480m.mp4 / …_720m.mp4 / …_2160m.mp4; the 720p
Download link is a second candidate), and streams it back relaying
`Range` (seeking works), retrying the page+file cycle when the
IP-signed link rejects a mismatched Cloudflare egress pairing. The
last working session is cached in-isolate for 5 minutes. All
SOURCE 02 viewing bandwidth passes through this route — note 2160p
files are ~1 GB+, so 480p stays the default.

## Features

- Home page with the latest videos from every source
- Per-source browse pages with Latest / Most Popular / Top Rated
  pills and pagination
- Channels & Networks chip rows on the SOURCE 02 (FreePorn.GG) and
  SOURCE 01 (FreshPorno) pages (GG: 20 channels, 14 networks; Fresh:
  373 channels, 2 networks), with their own listing pages
- Categories for every source; SOURCE 04 (xHamster) category pages add
  Trending / Latest / Most Popular / Top Rated sort pills
- SOURCE 03 (XVIDAPI) language browsing (14 languages)
- Search across all sources with per-source tabs; SOURCE 02 (FreePorn.GG) search
  automatically falls back to the freepornvideos.xxx mirror when the
  main site returns nothing
- Age gate and a DMCA page

## Routes

- `/` — latest from all sources
- `/gg`, `/fresh`, `/xvid`, `/xhamster`, `/pb` — browse one source
- `/watch/<source>/<slug>` — player + metadata + related videos
- `/search?q=...` — all sources, per-source tabs
- `/categories`, `/category/<source>/<slug>`
- `/channel/<source>/<slug>`, `/network/<source>/<slug>`
- `/language/xvid/<code>`
- `/api/fresh-stream?id=<video-id>&q=<height>` — SOURCE 01 own-player
  stream proxy (480 / 720 / 1080)
- `/api/gg-stream?id=<video-id>&q=<height>` — SOURCE 02 own-player
  stream proxy (480 / 720 / 2160)
- `/dmca` — removal requests

## Run

```bash
npm install
npm run build
npm start        # or: npm run dev
```

No environment variables or database are required. Optional:
`NEXT_PUBLIC_SITE_NAME`, `NEXT_PUBLIC_SITE_URL`,
`PLAYER_ADBLOCK_ON_OFF` (see above).

## Deploy

Live on **Cloudflare Pages**: https://freepclone.pages.dev
(build `npm run pages:build`, output `.vercel/output/static`,
`nodejs_compat` — see `CLOUDFLARE.md`). Pushing to `main` redeploys.

Netlify also works: build command `npm run build`, publish `.next`,
Node 20 — see `netlify.toml`.

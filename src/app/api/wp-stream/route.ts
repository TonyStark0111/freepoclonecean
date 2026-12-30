// Own-player stream proxy for SOURCE 05 (WatchPorn.to), built
// 2026-12-13 at the user's order. Their embed carries a pre-roll
// and pause ad; the watch page itself lists this video's own files
// (720p default, 1080p alt) as IP-token-locked get_file links.
// Pairing test on Cloudflare Pages (2026-12-13, /api/wp-test):
// page fetch + file fetch inside one invocation answered 206
// video/mp4 first attempt on 5/5 videos and 5/5 repeats, deep-seek
// 206 — while the same fetch from a rotating-IP server 403'd 8/8.
// Same design as /api/gg-stream: fetch page with cookies, pick the
// requested quality, relay Range both ways, retry the whole cycle
// on signature rejection, cache the last working session in-isolate.
//
// 2026-12-30 hardening after Source 05 failed at every quality:
// - alternate fresh sessions between the video page and embed page,
//   so a changed/blocked page shape does not kill both qualities;
// - parse escaped and relative get_file URLs, not only plain
//   absolute URLs;
// - accept MP4s served as application/octet-stream (and normalise
//   them to video/mp4 for the browser), while still rejecting the
//   gif poster / HTML challenge responses;
// - if the requested quality's file is rejected, try the other
//   quality from the same session before giving up;
// - keep cookies set on redirect hops, and time out stuck upstream
//   requests instead of hanging until the browser gives up.

export const runtime = "edge";
export const dynamic = "force-dynamic";

const UA =
  "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36";
const MAX_ATTEMPTS = 8;
const PAGE_TIMEOUT_MS = 10_000;
const FILE_HEADER_TIMEOUT_MS = 15_000;
const MAX_REDIRECTS = 5;

interface Candidate {
  height: number;
  url: string;
}

interface Session {
  candidates: Candidate[];
  cookie: string;
  pageUrl: string;
}

const goodCache = new Map<string, { at: number; session: Session }>();
const CACHE_MS = 5 * 60_000;

function decodeUrl(u: string): string {
  return u
    .replace(/\\u0026/gi, "&")
    .replace(/&amp;/g, "&")
    .replace(/\\\//g, "/")
    .replace(/[),.;]+$/, "");
}

function normalizeHtml(html: string): string {
  return html
    .replace(/\\u0026/gi, "&")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/\\\//g, "/");
}

function parseCandidates(html: string, id: string, pageUrl: string): Candidate[] {
  // Only this video's own files count — the page also carries
  // get_file links for related videos' previews. Filenames carry a
  // "p" suffix (…_720p.mp4, …_1080p.mp4); accept "m" too. The bare
  // /<id>.mp4 is a gif poster, so it is deliberately excluded.
  const ownFile = new RegExp(`/${id}_(\\d+)[mp]\\.mp4(?:[/?&#]|$)`);
  const urlRe =
    /(?:https?:)?\/\/[^\s"'<>\\]+?get_file\/[^\s"'<>\\]+|\/[^\s"'<>\\]*?get_file\/[^\s"'<>\\]+/g;
  const seen = new Set<string>();
  const out: Candidate[] = [];
  const normalized = normalizeHtml(html);
  let m: RegExpExecArray | null;
  while ((m = urlRe.exec(normalized)) !== null) {
    let url: string;
    try {
      url = new URL(decodeUrl(m[0]), pageUrl).toString();
    } catch {
      continue;
    }
    const own = ownFile.exec(url);
    if (!own || seen.has(url)) continue;
    seen.add(url);
    out.push({ height: Number(own[1] || 720), url });
  }
  // Player links first within each quality.
  return out.sort(
    (a, b) =>
      a.height - b.height ||
      Number(a.url.includes("download=")) - Number(b.url.includes("download=")),
  );
}

function mergeCookies(existing: string, res: Response): string {
  const jar = new Map<string, string>();
  for (const part of existing.split(";")) {
    const eq = part.indexOf("=");
    if (eq > 0) jar.set(part.slice(0, eq).trim(), part.slice(eq + 1).trim());
  }
  const anyHeaders = res.headers as Headers & {
    getSetCookie?: () => string[];
  };
  const raw =
    typeof anyHeaders.getSetCookie === "function"
      ? anyHeaders.getSetCookie()
      : [res.headers.get("set-cookie") || ""];
  for (const cookie of raw) {
    const first = cookie.split(";")[0].trim();
    const eq = first.indexOf("=");
    if (eq > 0 && first.slice(eq + 1).trim()) {
      jar.set(first.slice(0, eq).trim(), first.slice(eq + 1).trim());
    }
  }
  return Array.from(jar.entries())
    .map(([name, value]) => `${name}=${value}`)
    .join("; ");
}

async function cancelBody(res: Response): Promise<void> {
  try {
    await res.body?.cancel();
  } catch {
    /* already closed */
  }
}

async function fetchSession(
  id: string,
  slug: string,
  kind: "video" | "embed",
): Promise<Session | null> {
  let url =
    kind === "embed"
      ? `https://watchporn.to/embed/${id}`
      : `https://watchporn.to/video/${id}/${slug}/`;
  let cookie = "";

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), PAGE_TIMEOUT_MS);
    try {
      const headers: Record<string, string> = {
        "User-Agent": UA,
        Accept: "text/html,application/xhtml+xml",
        "Accept-Language": "en-US,en;q=0.9",
        Referer:
          kind === "embed"
            ? `https://watchporn.to/video/${id}/${slug}/`
            : "https://watchporn.to/",
      };
      if (cookie) headers.Cookie = cookie;
      const res = await fetch(url, {
        headers,
        redirect: "manual",
        signal: controller.signal,
      });
      cookie = mergeCookies(cookie, res);
      const location = res.headers.get("location");
      if (
        location &&
        [301, 302, 303, 307, 308].includes(res.status) &&
        hop < MAX_REDIRECTS
      ) {
        await cancelBody(res);
        url = new URL(location, url).toString();
        continue;
      }
      if (!res.ok) {
        await cancelBody(res);
        return null;
      }
      const html = await res.text();
      const candidates = parseCandidates(html, id, url);
      if (!candidates.length) return null;
      return { candidates, cookie, pageUrl: url };
    } finally {
      clearTimeout(timer);
    }
  }
  return null;
}

function candidatesToTry(candidates: Candidate[], q: number): Candidate[] {
  if (!candidates.length) return [];
  const heights = Array.from(new Set(candidates.map((c) => c.height))).sort(
    (a, b) => a - b,
  );
  const preferredHeight =
    heights.find((h) => h === q) ||
    [...heights].reverse().find((h) => h < q) ||
    heights[0];
  const preferred = candidates
    .filter((c) => c.height === preferredHeight)
    .slice(0, 2);
  // One fallback file from another quality: if the requested file is
  // missing/rejected but the other quality works, play that instead
  // of showing the player's error warning.
  const fallback = candidates.find((c) => c.height !== preferredHeight);
  return fallback ? [...preferred, fallback] : preferred;
}

async function streamFile(
  req: Request,
  session: Session,
  candidate: Candidate,
  rangeOverride?: string,
): Promise<Response> {
  let url = candidate.url;
  let cookie = session.cookie;
  let referer = session.pageUrl;

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const headers: Record<string, string> = {
      "User-Agent": UA,
      Referer: referer,
      Accept: "video/mp4,video/*,*/*",
      "Accept-Encoding": "identity",
      // Always range upstream: ranged requests answer 206 reliably
      // through the get_file redirect (live-verified on Source 01).
      Range: rangeOverride || req.headers.get("range") || "bytes=0-",
    };
    if (cookie) headers.Cookie = cookie;

    const controller = new AbortController();
    const timer = setTimeout(
      () => controller.abort(),
      FILE_HEADER_TIMEOUT_MS,
    );
    let res: Response;
    try {
      res = await fetch(url, {
        headers,
        redirect: "manual",
        signal: controller.signal,
      });
    } finally {
      // Headers are in (or the request failed): never let the timer
      // abort a video body that is already streaming to the user.
      clearTimeout(timer);
    }
    cookie = mergeCookies(cookie, res);
    const location = res.headers.get("location");
    if (
      location &&
      [301, 302, 303, 307, 308].includes(res.status) &&
      hop < MAX_REDIRECTS
    ) {
      await cancelBody(res);
      referer = url;
      url = new URL(location, url).toString();
      continue;
    }
    return res;
  }
  return new Response("Too many redirects", { status: 502 });
}

function isPlayableVideo(res: Response): boolean {
  if (!(res.ok || res.status === 206)) return false;
  if (res.status === 206 && !res.headers.get("content-range")) return false;
  const length = Number(res.headers.get("content-length") || "");
  if (length === 0) return false;
  const contentType = (res.headers.get("content-type") || "")
    .toLowerCase()
    .split(";")[0]
    .trim();
  return (
    !contentType ||
    contentType.startsWith("video/") ||
    contentType === "application/mp4" ||
    contentType === "application/octet-stream" ||
    contentType === "binary/octet-stream"
  );
}

async function handle(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const id = url.searchParams.get("id") || "";
  const slug = url.searchParams.get("slug") || "";
  const requestedQ = Number(url.searchParams.get("q") || 720);
  const q =
    Number.isFinite(requestedQ) && requestedQ > 0
      ? Math.min(requestedQ, 4320)
      : 720;
  if (!/^\d+$/.test(id) || !/^[a-z0-9-]+$/.test(slug))
    return new Response("Bad id", { status: 400 });

  let lastStatus = 0;
  let lastError = "";
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    let session: Session | null = null;
    if (attempt === 1) {
      const hit = goodCache.get(id);
      if (hit && Date.now() - hit.at < CACHE_MS) session = hit.session;
    }
    if (!session) {
      try {
        // Alternate the session source. The video page is the normal
        // route; the embed page is the fallback if its file links or
        // cookies stop pairing with the file host.
        session = await fetchSession(
          id,
          slug,
          attempt % 2 === 1 ? "video" : "embed",
        );
      } catch (e) {
        lastError = e instanceof Error ? e.message : String(e);
        continue;
      }
    }
    if (!session) continue;

    for (const candidate of candidatesToTry(session.candidates, q)) {
      let upstream: Response;
      try {
        upstream = await streamFile(req, session, candidate);
        // A stale/invalid browser range should not kill playback:
        // retry this file once from the start.
        if (upstream.status === 416 && req.headers.get("range")) {
          await cancelBody(upstream);
          upstream = await streamFile(req, session, candidate, "bytes=0-");
        }
      } catch (e) {
        lastError = e instanceof Error ? e.message : String(e);
        continue;
      }
      lastStatus = upstream.status;
      if (isPlayableVideo(upstream)) {
        goodCache.set(id, { at: Date.now(), session });
        const upstreamType = (upstream.headers.get("content-type") || "")
          .toLowerCase()
          .split(";")[0]
          .trim();
        const out = new Headers();
        out.set(
          "Content-Type",
          upstreamType.startsWith("video/") ? upstreamType : "video/mp4",
        );
        for (const h of ["content-length", "content-range", "accept-ranges"]) {
          const v = upstream.headers.get(h);
          if (v) out.set(h, v);
        }
        if (!out.has("accept-ranges")) out.set("Accept-Ranges", "bytes");
        out.set("Cache-Control", "no-store");
        out.set("X-Stream-Attempts", String(attempt));
        out.set("X-Stream-Quality", String(candidate.height));
        if (req.method === "HEAD") {
          await cancelBody(upstream);
          return new Response(null, { status: upstream.status, headers: out });
        }
        return new Response(upstream.body, {
          status: upstream.status,
          headers: out,
        });
      }
      await cancelBody(upstream);
    }
    // Signature rejected (egress mismatch): drop any cached session
    // and re-roll with a fresh page/embed fetch.
    goodCache.delete(id);
  }
  return new Response(
    `Upstream ${lastStatus || "unreachable"}${lastError ? `: ${lastError}` : ""}`,
    {
      status: 502,
      headers: {
        "Cache-Control": "no-store",
        "X-Stream-Attempts": String(MAX_ATTEMPTS),
      },
    },
  );
}

export async function GET(req: Request): Promise<Response> {
  try {
    return await handle(req);
  } catch {
    return new Response("Stream unavailable", { status: 502 });
  }
}

export async function HEAD(req: Request): Promise<Response> {
  try {
    return await handle(req);
  } catch {
    return new Response("Stream unavailable", { status: 502 });
  }
}

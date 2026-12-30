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
//
// Seek fix (same day, after playback started but tapping the
// timeline brought the error back): a seek is a Range request for a
// byte offset in the exact file the browser started with. So this
// route now (a) remembers which file actually played and tries that
// same quality/link type first on later range requests, instead of
// silently switching files mid-video, and (b) always answers a seek
// with a 206 whose Content-Range starts at the requested byte —
// slicing the upstream body when the file host ignores the range,
// returns from byte 0, or answers 416 and has to be re-fetched.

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

interface GoodCandidate {
  requestedQ: number;
  height: number;
  download: boolean;
  url: string;
  total?: number;
}

const goodCache = new Map<string, { at: number; session: Session }>();
const lastGood = new Map<string, { at: number; good: GoodCandidate }>();
const CACHE_MS = 5 * 60_000;
const GOOD_MS = 30 * 60_000;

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

function candidatesToTry(
  candidates: Candidate[],
  q: number,
  good?: GoodCandidate,
): Candidate[] {
  if (!candidates.length) return [];
  const heights = Array.from(new Set(candidates.map((c) => c.height))).sort(
    (a, b) => a - b,
  );
  const preferredHeight =
    heights.find((h) => h === q) ||
    [...heights].reverse().find((h) => h < q) ||
    heights[0];

  // Seek consistency: if this quality already started playing from a
  // particular file (say the 1080p fallback, or a Download link),
  // later range requests must keep using that same file. Switching
  // files mid-video changes the total byte length the browser is
  // seeking within, which is exactly what made timeline taps fail.
  if (good && good.requestedQ === q) {
    const score = (c: Candidate) =>
      c.url === good.url
        ? 0
        : c.height === good.height &&
            c.url.includes("download=") === good.download
          ? 1
          : c.height === good.height
            ? 2
            : c.height === preferredHeight
              ? 3
              : 4;
    return [...candidates].sort((a, b) => score(a) - score(b)).slice(0, 3);
  }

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

type RequestedRange =
  | { kind: "from"; start: number; end: number | null }
  | { kind: "suffix"; suffix: number };

function parseRange(header: string | null): RequestedRange {
  const m = header?.trim().match(/^bytes=(\d*)-(\d*)$/);
  if (!m || (m[1] === "" && m[2] === "")) {
    return { kind: "from", start: 0, end: null };
  }
  if (m[1] === "") return { kind: "suffix", suffix: Number(m[2]) };
  return {
    kind: "from",
    start: Number(m[1]),
    end: m[2] === "" ? null : Number(m[2]),
  };
}

function sliceBody(
  body: ReadableStream<Uint8Array>,
  skip: number,
  limit: number,
): ReadableStream<Uint8Array> {
  const reader = body.getReader();
  let remainingSkip = skip;
  let remaining = limit;
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      while (remaining > 0) {
        const { done, value } = await reader.read();
        if (done) {
          controller.close();
          return;
        }
        let chunk = value;
        if (remainingSkip > 0) {
          if (chunk.byteLength <= remainingSkip) {
            remainingSkip -= chunk.byteLength;
            continue;
          }
          chunk = chunk.subarray(remainingSkip);
          remainingSkip = 0;
        }
        if (chunk.byteLength > remaining) {
          chunk = chunk.subarray(0, remaining);
        }
        remaining -= chunk.byteLength;
        controller.enqueue(chunk);
        if (remaining === 0) {
          try {
            await reader.cancel();
          } catch {
            /* already closed */
          }
          controller.close();
        }
        return;
      }
      controller.close();
    },
    async cancel() {
      try {
        await reader.cancel();
      } catch {
        /* already closed */
      }
    },
  });
}

interface Normalized {
  status: number;
  body: ReadableStream<Uint8Array> | null;
  contentRange?: string;
  contentLength?: number;
  total?: number;
}

// Turn whatever the file host answered into the exact range the
// browser asked for. Returns null when this candidate cannot serve
// that range (gap before the requested byte, wrong file, unknown
// length on a seek) so the caller tries the next candidate/session
// instead of handing the player a mismatched 206 it will reject.
function normalizeUpstream(
  upstream: Response,
  requested: RequestedRange,
): Normalized | null {
  let upstreamStart: number;
  let upstreamEnd: number | null;
  let total: number | undefined;
  const contentLength = Number(upstream.headers.get("content-length") || "");

  if (upstream.status === 206) {
    const m = (upstream.headers.get("content-range") || "").match(
      /^bytes (\d+)-(\d+)\/(\d+|\*)$/,
    );
    if (!m) return null;
    upstreamStart = Number(m[1]);
    upstreamEnd = Number(m[2]);
    total = m[3] === "*" ? undefined : Number(m[3]);
  } else if (upstream.status === 200) {
    upstreamStart = 0;
    upstreamEnd = contentLength > 0 ? contentLength - 1 : null;
    total = contentLength > 0 ? contentLength : undefined;
  } else {
    return null;
  }

  let start: number;
  let end: number | null;
  if (requested.kind === "suffix") {
    if (!total) return null;
    start = Math.max(total - requested.suffix, 0);
    end = total - 1;
  } else {
    start = requested.start;
    end = requested.end;
    if (end === null) end = total ? total - 1 : upstreamEnd;
    if (total) end = Math.min(end ?? total - 1, total - 1);
    if (upstreamEnd !== null) end = Math.min(end ?? upstreamEnd, upstreamEnd);
  }

  // Requested byte is past this file's end: wrong file for this
  // seek (the browser seeks within the length it started with).
  if (total && start >= total) return null;
  if (upstreamStart > start) return null;
  if (upstreamEnd !== null && upstreamEnd < start) return null;

  if (end === null) {
    // Unknown length: only a from-the-start response is safe.
    if (start !== 0 || upstreamStart !== 0) return null;
    return { status: 200, body: upstream.body, total };
  }
  if (end < start) return null;

  const skip = start - upstreamStart;
  const limit = end - start + 1;
  const upstreamLength =
    upstreamEnd !== null ? upstreamEnd - upstreamStart + 1 : contentLength;
  const body =
    upstream.body && (skip > 0 || (upstreamLength > 0 && limit < upstreamLength))
      ? sliceBody(upstream.body, skip, limit)
      : upstream.body;
  return {
    status: 206,
    body,
    contentRange: `bytes ${start}-${end}/${total ?? "*"}`,
    contentLength: limit,
    total,
  };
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
  const requestedRange = parseRange(req.headers.get("range"));
  const goodHit = lastGood.get(id);
  const good =
    goodHit && Date.now() - goodHit.at < GOOD_MS ? goodHit.good : undefined;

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

    for (const candidate of candidatesToTry(session.candidates, q, good)) {
      let upstream: Response;
      try {
        upstream = await streamFile(req, session, candidate);
        // Some file hosts reject a seek range with 416 even though
        // the byte exists. Re-fetch from byte 0 and slice to the
        // requested offset below — never answer a seek with a range
        // starting at 0, which the player rejects.
        if (upstream.status === 416 && requestedRange.kind === "from") {
          await cancelBody(upstream);
          upstream = await streamFile(req, session, candidate, "bytes=0-");
        }
      } catch (e) {
        lastError = e instanceof Error ? e.message : String(e);
        continue;
      }
      lastStatus = upstream.status;
      const normalized = isPlayableVideo(upstream)
        ? normalizeUpstream(upstream, requestedRange)
        : null;
      if (normalized) {
        goodCache.set(id, { at: Date.now(), session });
        lastGood.set(id, {
          at: Date.now(),
          good: {
            requestedQ: q,
            height: candidate.height,
            download: candidate.url.includes("download="),
            url: candidate.url,
            total: normalized.total,
          },
        });
        const upstreamType = (upstream.headers.get("content-type") || "")
          .toLowerCase()
          .split(";")[0]
          .trim();
        const out = new Headers();
        out.set(
          "Content-Type",
          upstreamType.startsWith("video/") ? upstreamType : "video/mp4",
        );
        if (normalized.contentRange) {
          out.set("Content-Range", normalized.contentRange);
        }
        if (normalized.contentLength !== undefined) {
          out.set("Content-Length", String(normalized.contentLength));
        } else {
          const v = upstream.headers.get("content-length");
          if (v) out.set("Content-Length", v);
        }
        out.set("Accept-Ranges", "bytes");
        out.set("Cache-Control", "no-store");
        out.set("X-Stream-Attempts", String(attempt));
        out.set("X-Stream-Quality", String(candidate.height));
        if (req.method === "HEAD") {
          try {
            await normalized.body?.cancel();
          } catch {
            /* already closed */
          }
          return new Response(null, { status: normalized.status, headers: out });
        }
        return new Response(normalized.body, {
          status: normalized.status,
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

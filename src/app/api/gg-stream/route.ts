// Own-player stream proxy for SOURCE 02 (FreePorn.GG), built
// 2026-12-10 at the user's order: Source 02 gets the same ad-free
// own player as Source 01, with quality pills, replacing its embed.
//
// How it works: the GG video page lists this video's own files per
// quality (<source label="480p"> …_480m.mp4, 720p …_720m.mp4, 2160p
// …_2160m.mp4, plus a 720p Download link). Those get_file links are
// signed for the network that fetched the page, so the browser can
// never use them directly. This route does both steps itself: fetch
// the video page (session cookies included), pick the requested
// quality, fetch that file with the same cookies/referer, and stream
// it back relaying Range both ways so seeking works.
//
// Cloudflare subrequests do not guarantee one egress IP, so the page
// fetch and file fetch can leave from different addresses and the
// signature check can fail. Like /api/fresh-stream, the route retries
// the whole page+file cycle several times (each cycle re-rolls the
// egress pairing) and caches the last working session in-isolate so
// follow-up range requests try the known-good pairing first. For a
// quality with both a player link and a Download link, both are tried
// within each cycle.

export const runtime = "edge";
export const dynamic = "force-dynamic";

const UA =
  "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36";
const MAX_ATTEMPTS = 8;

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
  return u.replace(/&amp;/g, "&").replace(/\\\//g, "/");
}

function parseCandidates(html: string, id: string): Candidate[] {
  // Only this video's own files count — the page also carries
  // get_file links for related videos' previews. GG filenames carry
  // an "m" suffix (…_720m.mp4); accept "p" too in case that changes.
  const ownFile = new RegExp(`/${id}(?:_(\\d+)[mp])?\\.mp4/(?:\\?|$)`);
  const urlRe = /https?:\/\/[^\s"'\\]+get_file\/[^\s"'\\]+?\.mp4\/?(?:\?[^\s"'\\]*)?/g;
  const seen = new Set<string>();
  const out: Candidate[] = [];
  let m: RegExpExecArray | null;
  while ((m = urlRe.exec(html)) !== null) {
    const url = decodeUrl(m[0]);
    const own = ownFile.exec(url);
    if (!own || seen.has(url)) continue;
    seen.add(url);
    out.push({ height: Number(own[1] || 480), url });
  }
  // Player links first within each quality, Download link as the
  // second candidate (live test 2026-12-10: 480p player link streamed
  // 206 from Cloudflare on attempt 1).
  return out.sort(
    (a, b) =>
      a.height - b.height ||
      Number(a.url.includes("download=")) - Number(b.url.includes("download=")),
  );
}

function cookieHeader(res: Response): string {
  const anyHeaders = res.headers as Headers & {
    getSetCookie?: () => string[];
  };
  const raw =
    typeof anyHeaders.getSetCookie === "function"
      ? anyHeaders.getSetCookie()
      : [res.headers.get("set-cookie") || ""];
  return raw
    .map((c) => c.split(";")[0].trim())
    .filter(Boolean)
    .join("; ");
}

async function fetchSession(id: string): Promise<Session | null> {
  const res = await fetch(`https://www.freeporn.gg/videos/${id}/x/`, {
    headers: { "User-Agent": UA, Accept: "text/html,application/xhtml+xml" },
    redirect: "follow",
  });
  if (!res.ok) return null;
  const html = await res.text();
  const candidates = parseCandidates(html, id);
  if (!candidates.length) return null;
  return { candidates, cookie: cookieHeader(res), pageUrl: res.url };
}

function pickAll(candidates: Candidate[], q: number): Candidate[] {
  if (!candidates.length) return [];
  const heights = Array.from(new Set(candidates.map((c) => c.height))).sort(
    (a, b) => a - b,
  );
  const height =
    heights.find((h) => h === q) ||
    [...heights].reverse().find((h) => h < q) ||
    heights[0];
  return candidates.filter((c) => c.height === height);
}

async function streamFile(
  req: Request,
  session: Session,
  candidate: Candidate,
): Promise<Response> {
  const headers: Record<string, string> = {
    "User-Agent": UA,
    Referer: session.pageUrl,
    Accept: "video/mp4,video/*,*/*",
    "Accept-Encoding": "identity",
  };
  if (session.cookie) headers.Cookie = session.cookie;
  // Always range upstream: ranged requests answer 206 reliably
  // through the get_file redirect (live-verified on Source 01).
  headers.Range = req.headers.get("range") || "bytes=0-";
  return fetch(candidate.url, { headers, redirect: "follow" });
}

async function handle(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const id = url.searchParams.get("id") || "";
  const q = Number(url.searchParams.get("q") || 480);
  if (!/^\d+$/.test(id)) return new Response("Bad id", { status: 400 });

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
        session = await fetchSession(id);
      } catch (e) {
        lastError = e instanceof Error ? e.message : String(e);
        continue;
      }
    }
    if (!session) continue;
    for (const candidate of pickAll(session.candidates, q)) {
      let upstream: Response;
      try {
        upstream = await streamFile(req, session, candidate);
      } catch (e) {
        lastError = e instanceof Error ? e.message : String(e);
        continue;
      }
      lastStatus = upstream.status;
      if (upstream.ok || upstream.status === 206) {
        goodCache.set(id, { at: Date.now(), session });
        const out = new Headers();
        out.set("Content-Type", upstream.headers.get("content-type") || "video/mp4");
        for (const h of ["content-length", "content-range", "accept-ranges"]) {
          const v = upstream.headers.get(h);
          if (v) out.set(h, v);
        }
        if (!out.has("accept-ranges")) out.set("Accept-Ranges", "bytes");
        out.set("Cache-Control", "no-store");
        out.set("X-Stream-Attempts", String(attempt));
        return new Response(req.method === "HEAD" ? null : upstream.body, {
          status: upstream.status,
          headers: out,
        });
      }
      try {
        await upstream.body?.cancel();
      } catch {
        /* already closed */
      }
    }
    // Signature rejected (egress mismatch): drop any cached session
    // and re-roll with a fresh page fetch.
    goodCache.delete(id);
  }
  return new Response(
    `Upstream ${lastStatus || "unreachable"}${lastError ? `: ${lastError}` : ""}`,
    { status: 502 },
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

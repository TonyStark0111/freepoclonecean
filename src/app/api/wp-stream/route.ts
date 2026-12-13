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
  // get_file links for related videos' previews. Filenames carry a
  // "p" suffix (…_720p.mp4, …_1080p.mp4); accept "m" too.
  const ownFile = new RegExp(`/${id}_(\\d+)[mp]\\.mp4/(?:\\?|$)`);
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
  // Player links first within each quality.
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

async function fetchSession(id: string, slug: string): Promise<Session | null> {
  const res = await fetch(`https://watchporn.to/video/${id}/${slug}/`, {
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
  const slug = url.searchParams.get("slug") || "";
  const q = Number(url.searchParams.get("q") || 720);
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
        session = await fetchSession(id, slug);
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
      const ct = upstream.headers.get("content-type") || "";
      if ((upstream.ok || upstream.status === 206) && ct.includes("video")) {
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

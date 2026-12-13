// TEMPORARY test route (2026-12-13): can WatchPorn.to work as a
// Source-01-type own player? Their get_file links are IP-token-locked
// (403 8/8 from a rotating-IP server). This route runs the same
// page+file cycle Source 01/02 use, inside Cloudflare Pages, and
// reports per-attempt status. Remove after the test verdict.
//   /api/wp-test?id=98929           -> JSON attempt report
//   /api/wp-test?id=98929&play=1    -> relay video if a pairing works

export const runtime = "edge";
export const dynamic = "force-dynamic";

const UA =
  "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36";

function cookieHeader(res: Response): string {
  const raw =
    typeof (res.headers as any).getSetCookie === "function"
      ? (res.headers as any).getSetCookie()
      : [res.headers.get("set-cookie") || ""];
  return raw
    .map((c: string) => c.split(";")[0])
    .filter(Boolean)
    .join("; ");
}

async function attempt(id: string, range: string) {
  const embedUrl = `https://watchporn.to/embed/${id}`;
  const page = await fetch(embedUrl, {
    headers: { "User-Agent": UA, Referer: "https://freepornocean.pages.dev/" },
    redirect: "follow",
  });
  const html = await page.text();
  const m =
    html.match(/video_url\s*[:=]\s*'([^']+)'/) ||
    html.match(/video_url\s*[:=]\s*"([^"]+)"/);
  if (!m) {
    return { embedStatus: page.status, found: false as const };
  }
  const fileUrl = m[1].replace(/&amp;/g, "&").replace(/\\\//g, "/");
  const file = await fetch(fileUrl, {
    headers: {
      "User-Agent": UA,
      Referer: embedUrl,
      Cookie: cookieHeader(page),
      Range: range,
    },
    redirect: "follow",
  });
  return { embedStatus: page.status, found: true as const, file };
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const id = (url.searchParams.get("id") || "98929").replace(/\D/g, "");
  const play = url.searchParams.get("play") === "1";
  const range = req.headers.get("range") || "bytes=0-1048575";
  const max = play ? 8 : Math.min(12, Number(url.searchParams.get("attempts") || 8));
  const report: any[] = [];

  for (let i = 0; i < max; i++) {
    try {
      const r = await attempt(id, play ? range : "bytes=0-1023");
      if (!r.found) {
        report.push({ attempt: i + 1, embedStatus: r.embedStatus, fileUrlFound: false });
        continue;
      }
      const ct = r.file.headers.get("content-type") || "";
      const ok = (r.file.status === 200 || r.file.status === 206) && ct.includes("video");
      let bytes = 0;
      if (ok && play) {
        const headers = new Headers();
        headers.set("Content-Type", ct);
        const cr = r.file.headers.get("content-range");
        if (cr) headers.set("Content-Range", cr);
        const cl = r.file.headers.get("content-length");
        if (cl) headers.set("Content-Length", cl);
        headers.set("Accept-Ranges", "bytes");
        return new Response(r.file.body, { status: r.file.status, headers });
      }
      if (ok) {
        const buf = await r.file.arrayBuffer();
        bytes = buf.byteLength;
      } else {
        await r.file.body?.cancel().catch(() => {});
      }
      report.push({
        attempt: i + 1,
        embedStatus: r.embedStatus,
        fileStatus: r.file.status,
        contentType: ct,
        bytes,
        ok,
      });
      if (ok && !play) break;
    } catch (e: any) {
      report.push({ attempt: i + 1, error: String(e?.message || e) });
    }
  }

  return Response.json(
    { id, successes: report.filter((r) => r.ok).length, attempts: report },
    { headers: { "Cache-Control": "no-store" } }
  );
}

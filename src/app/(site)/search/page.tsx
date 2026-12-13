import type { Metadata } from "next";
import Link from "next/link";
import { isSourceId, searchVideos, SOURCES } from "@/lib/kvs";
import VideoGrid from "@/components/VideoGrid";
import Pager from "@/components/Pager";

export const dynamic = "force-dynamic";
export const runtime = "edge";
export const metadata: Metadata = { title: "Search" };

export default async function SearchPage({
  searchParams,
}: {
  searchParams: { q?: string; src?: string; page?: string };
}) {
  const q = (searchParams.q || "").trim();
  const src = searchParams.src && isSourceId(searchParams.src) ? searchParams.src : undefined;
  const page = Math.max(1, Number(searchParams.page) || 1);
  if (!q) {
    return (
      <>
        <h1 className="page-title">Search</h1>
        <p className="empty">Type something in the search box above.</p>
      </>
    );
  }
  const enc = encodeURIComponent(q);
  const tabs = (
    <div className="pill-row">
      <Link href={`/search?q=${enc}`} className={`pill${!src ? " active" : ""}`}>All Sources</Link>
      <Link href={`/search?q=${enc}&src=fresh`} className={`pill${src === "fresh" ? " active" : ""}`}>{SOURCES.fresh.name}</Link>
      <Link href={`/search?q=${enc}&src=gg`} className={`pill${src === "gg" ? " active" : ""}`}>{SOURCES.gg.name}</Link>
      <Link href={`/search?q=${enc}&src=xvid`} className={`pill${src === "xvid" ? " active" : ""}`}>{SOURCES.xvid.name}</Link>
      <Link href={`/search?q=${enc}&src=xhamster`} className={`pill${src === "xhamster" ? " active" : ""}`}>{SOURCES.xhamster.name}</Link>
      <Link href={`/search?q=${enc}&src=watchporn`} className={`pill${src === "watchporn" ? " active" : ""}`}>{SOURCES.watchporn.name}</Link>
    </div>
  );
  if (src) {
    const res = await searchVideos(src, q, page);
    return (
      <>
        <h1 className="page-title">Search: {q}</h1>
        {tabs}
        {res.videos.length ? (
          <VideoGrid videos={res.videos} />
        ) : (
          <p className="empty">No results on {SOURCES[src].name} for “{q}”.</p>
        )}
        <Pager page={page} hasNext={res.hasNext} basePath={`/search?q=${enc}&src=${src}`} />
      </>
    );
  }
  const [gg, fresh, xvid, xhamster, watchporn] = await Promise.all([searchVideos("gg", q, 1), searchVideos("fresh", q, 1), searchVideos("xvid", q, 1), searchVideos("xhamster", q, 1), searchVideos("watchporn", q, 1)]);
  return (
    <>
      <h1 className="page-title">Search: {q}</h1>
      {tabs}
      <div className="section-head">
        <h2 className="section-title">{SOURCES.fresh.name}</h2>
        {fresh.videos.length ? <Link className="more-link" href={`/search?q=${enc}&src=fresh`}>See all »</Link> : null}
      </div>
      {fresh.videos.length ? <VideoGrid videos={fresh.videos.slice(0, 24)} /> : <p className="empty">No results.</p>}
      <div className="section-head">
        <h2 className="section-title">{SOURCES.gg.name}</h2>
        {gg.videos.length ? <Link className="more-link" href={`/search?q=${enc}&src=gg`}>See all »</Link> : null}
      </div>
      {gg.videos.length ? <VideoGrid videos={gg.videos.slice(0, 24)} /> : <p className="empty">No results.</p>}
      <div className="section-head">
        <h2 className="section-title">{SOURCES.xvid.name}</h2>
        {xvid.videos.length ? <Link className="more-link" href={`/search?q=${enc}&src=xvid`}>See all »</Link> : null}
      </div>
      {xvid.videos.length ? <VideoGrid videos={xvid.videos.slice(0, 24)} /> : <p className="empty">No results.</p>}
      <div className="section-head">
        <h2 className="section-title">{SOURCES.xhamster.name}</h2>
        {xhamster.videos.length ? <Link className="more-link" href={`/search?q=${enc}&src=xhamster`}>See all »</Link> : null}
      </div>
      {xhamster.videos.length ? <VideoGrid videos={xhamster.videos.slice(0, 24)} /> : <p className="empty">No results.</p>}
      <div className="section-head">
        <h2 className="section-title">{SOURCES.watchporn.name}</h2>
        {watchporn.videos.length ? <Link className="more-link" href={`/search?q=${enc}&src=watchporn`}>See all »</Link> : null}
      </div>
      {watchporn.videos.length ? <VideoGrid videos={watchporn.videos.slice(0, 24)} /> : <p className="empty">No results.</p>}
    </>
  );
}

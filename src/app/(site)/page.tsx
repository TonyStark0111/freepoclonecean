import type { Metadata } from "next";
import Link from "next/link";
import { listVideos, SOURCES } from "@/lib/kvs";
import { SITE_NAME } from "@/lib/types";
import VideoGrid from "@/components/VideoGrid";

export const dynamic = "force-dynamic";
export const runtime = "edge";

export const metadata: Metadata = {
  title: "Latest Free Porn Videos",
  description: `Latest free porn videos in HD from SOURCE 01, SOURCE 02, SOURCE 03, SOURCE 04 and SOURCE 05, aggregated live on ${SITE_NAME}.`,
};

export default async function HomePage() {
  const [gg, fresh, xvid, xhamster, watchporn] = await Promise.all([
    listVideos("gg", "latest", 1),
    listVideos("fresh", "latest", 1),
    listVideos("xvid", "latest", 1),
    listVideos("xhamster", "latest", 1),
    listVideos("watchporn", "latest", 1),
  ]);
  return (
    <>
      <h1 className="page-title">Latest Videos</h1>
      <div className="section-head">
        <h2 className="section-title">New on {SOURCES.fresh.name}</h2>
        <Link className="more-link" href="/fresh">See more »</Link>
      </div>
      {fresh.videos.length ? (
        <VideoGrid videos={fresh.videos.slice(0, 24)} />
      ) : (
        <p className="empty">{SOURCES.fresh.name} is unreachable right now.</p>
      )}
      <div className="section-head">
        <h2 className="section-title">New on {SOURCES.gg.name}</h2>
        <Link className="more-link" href="/gg">See more »</Link>
      </div>
      {gg.videos.length ? (
        <VideoGrid videos={gg.videos.slice(0, 24)} />
      ) : (
        <p className="empty">{SOURCES.gg.name} is unreachable right now.</p>
      )}
      <div className="section-head">
        <h2 className="section-title">New on {SOURCES.xvid.name}</h2>
        <Link className="more-link" href="/xvid">See more »</Link>
      </div>
      {xvid.videos.length ? (
        <VideoGrid videos={xvid.videos.slice(0, 24)} />
      ) : (
        <p className="empty">{SOURCES.xvid.name} is unreachable right now.</p>
      )}
      <div className="section-head">
        <h2 className="section-title">New on {SOURCES.xhamster.name}</h2>
        <Link className="more-link" href="/xhamster">See more »</Link>
      </div>
      {xhamster.videos.length ? (
        <VideoGrid videos={xhamster.videos.slice(0, 24)} />
      ) : (
        <p className="empty">{SOURCES.xhamster.name} is unreachable right now.</p>
      )}
      <div className="section-head">
        <h2 className="section-title">New on {SOURCES.watchporn.name}</h2>
        <Link className="more-link" href="/watchporn">See more »</Link>
      </div>
      {watchporn.videos.length ? (
        <VideoGrid videos={watchporn.videos.slice(0, 24)} />
      ) : (
        <p className="empty">{SOURCES.watchporn.name} is unreachable right now.</p>
      )}
    </>
  );
}

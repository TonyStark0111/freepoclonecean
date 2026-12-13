import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Link from "next/link";
import {
  SOURCES,
  SORTS,
  isSortId,
  getChannels,
  listChannel,
  WP_CHANNEL_SORTS,
  isWpChannelSort,
  listWatchpornChannel,
} from "@/lib/kvs";
import type { SourceId } from "@/lib/types";
import VideoGrid from "@/components/VideoGrid";
import Pager from "@/components/Pager";

export const dynamic = "force-dynamic";
export const runtime = "edge";

function isSource(x: string): x is SourceId {
  return x === "gg" || x === "fresh" || x === "watchporn";
}

function prettify(slug: string): string {
  return slug.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

export async function generateMetadata({
  params,
}: {
  params: { source: string; slug: string };
}): Promise<Metadata> {
  return { title: `${prettify(params.slug)} — Channel` };
}

export default async function ChannelPage({
  params,
  searchParams,
}: {
  params: { source: string; slug: string };
  searchParams: { page?: string; sort?: string };
}) {
  if (!isSource(params.source)) notFound();
  const source = params.source;
  const page = Math.max(1, Number(searchParams.page) || 1);
  const sort = isSortId(searchParams.sort) ? searchParams.sort : "latest";
  const wpSort = isWpChannelSort(searchParams.sort) ? searchParams.sort : "latest";
  const [res, channels] = await Promise.all([
    source === "watchporn"
      ? listWatchpornChannel(params.slug, page, wpSort)
      : listChannel(source, params.slug, page, sort),
    page === 1 ? getChannels(source) : Promise.resolve([]),
  ]);
  const name = channels.find((c) => c.slug === params.slug)?.name || prettify(params.slug);
  return (
    <>
      <h1 className="page-title">{name}</h1>
      <p className="page-sub">{source === "watchporn" ? "Studio" : "Channel"} on {SOURCES[source].name}</p>
      {source === "watchporn" ? (
        <div className="pill-row">
          {WP_CHANNEL_SORTS.map((s) => (
            <Link
              key={s.id}
              href={`/channel/${source}/${params.slug}?sort=${s.id}`}
              className={`pill${s.id === wpSort ? " active" : ""}`}
            >
              {s.label}
            </Link>
          ))}
        </div>
      ) : source === "gg" ? (
        <div className="pill-row">
          {SORTS.map((s) => (
            <Link
              key={s.id}
              href={`/channel/${source}/${params.slug}?sort=${s.id}`}
              className={`pill${s.id === sort ? " active" : ""}`}
            >
              {s.label}
            </Link>
          ))}
        </div>
      ) : null}
      {res.videos.length ? (
        <VideoGrid videos={res.videos} />
      ) : (
        <p className="empty">No videos found for this channel right now.</p>
      )}
      <Pager
        page={page}
        hasNext={res.hasNext}
        basePath={`/channel/${source}/${params.slug}?sort=${source === "watchporn" ? wpSort : sort}`}
      />
    </>
  );
}

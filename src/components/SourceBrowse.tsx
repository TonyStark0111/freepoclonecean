import Link from "next/link";
import { listVideos, SORTS, isSortId, SOURCES, getChannels, getNetworks, getCategories, XVID_LANGUAGES } from "@/lib/kvs";
import type { SourceId } from "@/lib/types";
import VideoGrid from "./VideoGrid";
import Pager from "./Pager";

async function ProviderSections({ source }: { source: SourceId }) {
  const [channels, networks] = await Promise.all([getChannels(source), getNetworks(source)]);
  return (
    <>
      {channels.length ? (
        <section className="prov-section">
          <h2 className="prov-title">Channels</h2>
          <div className="chip-row">
            {channels.map((c) => (
              <Link key={c.slug} href={`/channel/${source}/${c.slug}`} className="chip-link">
                {c.name}
                {c.count ? <span className="chip-count">{c.count}</span> : null}
              </Link>
            ))}
          </div>
        </section>
      ) : null}
      {networks.length ? (
        <section className="prov-section">
          <h2 className="prov-title">Networks</h2>
          <div className="chip-row">
            {networks.map((n) => (
              <Link key={n.slug} href={`/network/${source}/${n.slug}`} className="chip-link">
                {n.name}
              </Link>
            ))}
          </div>
        </section>
      ) : null}
    </>
  );
}

async function XvidSections() {
  const cats = await getCategories("xvid");
  return (
    <>
      {cats.length ? (
        <section className="prov-section">
          <h2 className="prov-title">Categories</h2>
          <div className="chip-row">
            {cats.map((c) => (
              <Link key={c.slug} href={`/category/xvid/${c.slug}`} className="chip-link">
                {c.name}
              </Link>
            ))}
          </div>
        </section>
      ) : null}
      <section className="prov-section">
        <h2 className="prov-title">Languages</h2>
        <div className="chip-row">
          {XVID_LANGUAGES.map((l) => (
            <Link key={l.code} href={`/language/xvid/${l.code}`} className="chip-link">
              {l.name}
            </Link>
          ))}
        </div>
      </section>
    </>
  );
}

async function CategorySections({ source }: { source: SourceId }) {
  const cats = await getCategories(source);
  return (
    <>
      {cats.length ? (
        <section className="prov-section">
          <h2 className="prov-title">Categories</h2>
          <div className="chip-row">
            {cats.map((c) => (
              <Link key={c.slug} href={`/category/${source}/${c.slug}`} className="chip-link">
                {c.name}
              </Link>
            ))}
          </div>
        </section>
      ) : null}
    </>
  );
}

export default async function SourceBrowse({
  source,
  searchParams,
}: {
  source: SourceId;
  searchParams: { sort?: string; page?: string };
}) {
  const sort = isSortId(searchParams.sort) ? searchParams.sort : "latest";
  const page = Math.max(1, Number(searchParams.page) || 1);
  const def = SOURCES[source];
  const res = await listVideos(source, sort, page);
  return (
    <>
      <h1 className="page-title">{def.name}</h1>
      {source === "xvid" ? (
        <XvidSections />
      ) : source === "xhamster" ? (
        <CategorySections source={source} />
      ) : source === "watchporn" ? (
        <>
          <ProviderSections source={source} />
          <CategorySections source={source} />
        </>
      ) : (
        <ProviderSections source={source} />
      )}
      {source !== "xvid" ? (
      <div className="pill-row">
        {SORTS.map((s) => (
          <Link
            key={s.id}
            href={`/${source}?sort=${s.id}`}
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
        <p className="empty">This source is unreachable right now — try again in a moment.</p>
      )}
      <Pager page={page} hasNext={res.hasNext} basePath={`/${source}?sort=${sort}`} />
    </>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getVideo, isSourceId, SOURCES } from "@/lib/kvs";
import { adBlockEnabled } from "@/lib/adblock";
import VideoGrid from "@/components/VideoGrid";
import HlsPlayer from "@/components/HlsPlayer";
import OwnPlayer from "@/components/OwnPlayer";
import AdSlot from "@/components/AdSlot";
import OutstreamGate from "@/components/OutstreamGate";
import {
  AD_BANNER_HTML,
  AD_NATIVE_ABOVE_HTML,
  AD_NATIVE_BELOW_HTML,
  AD_POPUNDER_HTML,
  AD_STICKY_HTML,
} from "@/lib/ads";

export const dynamic = "force-dynamic";
export const runtime = "edge";

export async function generateMetadata({
  params,
}: {
  params: { source: string; slug: string };
}): Promise<Metadata> {
  if (!isSourceId(params.source)) return { title: "Video" };
  const v = await getVideo(params.source, decodeURIComponent(params.slug));
  return { title: v ? v.title : "Video", description: v?.description };
}

export default async function WatchPage({
  params,
  searchParams,
}: {
  params: { source: string; slug: string };
  searchParams: { player?: string };
}) {
  if (!isSourceId(params.source)) notFound();
  const v = await getVideo(params.source, decodeURIComponent(params.slug));
  if (!v) notFound();
  const def = SOURCES[v.source];
  // SOURCE 01 and SOURCE 02 play through FreepClone's own ad-free
  // player with quality pills (2026-12-10). Source 01 keeps its
  // official embed as Player 2 (?player=2); Source 02's embed player
  // was removed completely at the user's order the same day, so the
  // own player is its only player. Source 05 gained the same
  // Player 2 embed fallback on 2026-12-30 at the user's order,
  // because its own-player stream pairing is intermittent; Player 1
  // stays the default and Player 2 carries the source's own ads.
  const hasOwnPlayer =
    (v.source === "fresh" || v.source === "gg" || v.source === "watchporn") &&
    Boolean(v.streams?.length);
  const useOwnPlayer =
    hasOwnPlayer &&
    (v.source === "gg" || searchParams.player !== "2");
  const playerSrc = v.embedUrl;
  // Embeds load direct, sandboxed against popups. upload18 (XVIDAPI)
  // must NOT be sandboxed: its player detects the sandbox and refuses
  // to play. PLAYER_ADBLOCK_ON_OFF=off removes the sandbox from every
  // embed (pre-feature behaviour).
  const adBlock = adBlockEnabled();
  const noSandbox = !adBlock || /upload18\.net/.test(playerSrc);
  return (
    <>
      {/* JavEnglish-type ad stack (2026-12-11): banner + native above
          the player, native below, sticky floating, optional
          popunder script, outstream gate before the real player.
          No ads inside the own player. Empty env tag = hidden. */}
      <AdSlot html={AD_BANNER_HTML} className="ad-banner" label="Top Banner 路 728脳90 / responsive 路 above player" />
      <AdSlot html={AD_NATIVE_ABOVE_HTML} className="ad-native" label="Native Strip 路 above player" />
      {hasOwnPlayer ? (
        <div className="pill-row player-switch">
          <Link
            href={`/watch/${v.source}/${params.slug}?player=1`}
            className={`pill${useOwnPlayer ? " active" : ""}`}
          >
            Player 1 路 Own Player
          </Link>
          {v.source === "fresh" || v.source === "watchporn" ? (
            <Link
              href={`/watch/${v.source}/${params.slug}?player=2`}
              className={`pill${useOwnPlayer ? "" : " active"}`}
            >
              Player 2 路 {def.name}
            </Link>
          ) : null}
        </div>
      ) : null}
      <OutstreamGate>
      {useOwnPlayer && v.streams ? (
        <OwnPlayer
          streams={v.streams}
          poster={v.thumb}
          title={v.title}
          embedHref={
            v.source === "fresh" || v.source === "watchporn"
              ? `/watch/${v.source}/${params.slug}?player=2`
              : undefined
          }
          embedLabel={`Player 2 路 ${def.name}`}
          autoEmbedFallback={v.source === "watchporn"}
        />
      ) : v.source === "xhamster" && v.streams?.length ? (
        <HlsPlayer streams={v.streams} poster={v.thumb} title={v.title} />
      ) : (
        <div className="player-block">
          <div className="player-stage">
            <iframe
              className="player-iframe"
              src={playerSrc}
              title={v.title}
              allowFullScreen
              scrolling="no"
              referrerPolicy="origin"
              sandbox={noSandbox ? undefined : "allow-scripts allow-same-origin allow-presentation"}
            />
          </div>
        </div>
      )}
      </OutstreamGate>
      <AdSlot html={AD_NATIVE_BELOW_HTML} className="ad-native" label="Native Strip 路 below player" />
      <AdSlot html={AD_STICKY_HTML} className="ad-sticky" label="Sticky Floating 路 bottom-right" closable />
      <AdSlot html={AD_POPUNDER_HTML} className="ad-popunder" />
      <h1 className="video-title">{v.title}</h1>
      <div className="chips">
        <span className="chip">{def.name}</span>
        {v.duration ? <span className="chip">{v.duration}</span> : null}
        {v.views ? <span className="chip">{v.views} views</span> : null}
      </div>
      <div className="info-block">
        {v.sites.length ? (
          <p className="info-row">
            <span className="info-label">Channel:</span>
            {v.sites.map((site, i) => (
              <span key={site.slug}>
                {i > 0 ? ", " : ""}
                <Link href={`/channel/${v.source}/${site.slug}`}>{site.name}</Link>
              </span>
            ))}
          </p>
        ) : null}
        {v.models.length ? (
          <p className="info-row">
            <span className="info-label">Models:</span>
            {v.models.map((m, i) => (
              <span key={m.slug}>
                {i > 0 ? ", " : ""}
                <Link href={`/search?q=${encodeURIComponent(m.name)}&src=${v.source}`}>{m.name}</Link>
              </span>
            ))}
          </p>
        ) : null}
        {v.categories.length ? (
          <p className="info-row">
            <span className="info-label">Categories:</span>
            {v.categories.map((c, i) => (
              <span key={c.slug}>
                {i > 0 ? ", " : ""}
                <Link href={`/category/${v.source}/${c.slug}`}>{c.name}</Link>
              </span>
            ))}
          </p>
        ) : null}
        {v.tags.length ? (
          <p className="info-row">
            <span className="info-label">Tags:</span>
            {v.tags.map((t, i) => (
              <span key={t.slug}>
                {i > 0 ? ", " : ""}
                <Link href={`/search?q=${encodeURIComponent(t.name)}&src=${v.source}`}>{t.name}</Link>
              </span>
            ))}
          </p>
        ) : null}
        {v.description ? <p className="description">{v.description}</p> : null}
      </div>
      {v.related.length ? (
        <>
          <h2 className="section-title">Related Videos</h2>
          <VideoGrid videos={v.related} />
        </>
      ) : null}
    </>
  );
}

"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { StreamOption } from "@/lib/types";

/**
 * FreepClone's own MP4 player for SOURCE 01 (FreshPorno) and
 * SOURCE 02 (FreePorn.GG), built 2026-12-10 at the user's order: the
 * official embeds carry in-player ads that cannot be removed, so the
 * video file is streamed through /api/fresh-stream or /api/gg-stream
 * and played here instead — no ads, no logo. Quality is changed
 * from the selector inside the player only (top-right, works in
 * fullscreen via the player's own fullscreen button); the outside
 * quality pills were removed 2026-12-11 at the user's order.
 * embedHref is the Player 2 embed
 * fallback where one exists (Source 01 and Source 05); Source 02
 * has no embed. autoEmbedFallback (Source 05 only) opens Player 2
 * automatically when Player 1 cannot load at all, after its
 * automatic reload also fails.
 */
export default function OwnPlayer({
  streams,
  poster,
  title,
  embedHref,
  embedLabel,
  autoEmbedFallback,
}: {
  streams: StreamOption[];
  poster?: string;
  title: string;
  embedHref?: string;
  embedLabel?: string;
  autoEmbedFallback?: boolean;
}) {
  const router = useRouter();
  const defaultIdx = (() => {
    // 480p first: the stream proxies through our server, so the
    // smaller file starts much faster on mobile data. 720p/1080p
    // stay one tap away on the quality pills.
    const i480 = streams.findIndex((s) => s.label === "480p");
    return i480 >= 0 ? i480 : 0;
  })();
  const [sel, setSel] = useState(defaultIdx);
  const [failed, setFailed] = useState(false);
  const [openingFallback, setOpeningFallback] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [retryNonce, setRetryNonce] = useState(0);
  const videoRef = useRef<HTMLVideoElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const resumeRef = useRef<{ at: number; play: boolean } | null>(null);
  const lastTimeRef = useRef(0);
  const lastSeekRetryAtRef = useRef(0);
  const initialRetryRef = useRef(0);
  const retryTimerRef = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (retryTimerRef.current !== null) {
        window.clearTimeout(retryTimerRef.current);
      }
    },
    [],
  );
  const baseSrc = streams[sel].url;
  const src = retryNonce
    ? `${baseSrc}${baseSrc.includes("?") ? "&" : "?"}retry=${retryNonce}`
    : baseSrc;

  function switchQuality(i: number) {
    setMenuOpen(false);
    if (i === sel) return;
    const video = videoRef.current;
    if (video && video.currentTime > 0) {
      resumeRef.current = { at: video.currentTime, play: !video.paused && !video.ended };
    }
    lastSeekRetryAtRef.current = 0;
    initialRetryRef.current = 0;
    if (retryTimerRef.current !== null) {
      window.clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
    setRetryNonce(0);
    setFailed(false);
    setOpeningFallback(false);
    setSel(i);
  }

  function onVideoError() {
    // A seek can fail on one range request even though the video was
    // playing fine. Reload the stream once and resume at the seek
    // target instead of leaving the error warning on screen.
    const video = videoRef.current;
    const wasPlaying =
      lastTimeRef.current > 1 || (video !== null && video.readyState >= 2);
    if (wasPlaying && Date.now() - lastSeekRetryAtRef.current > 30_000) {
      lastSeekRetryAtRef.current = Date.now();
      resumeRef.current = { at: lastTimeRef.current, play: true };
      setFailed(false);
      setRetryNonce((n) => n + 1);
      return;
    }
    // Initial load can also fail intermittently when the stream
    // route's upstream pairing misses every cycle. Reloading the
    // page often works, so do that reload automatically once,
    // after a short pause, before showing the warning.
    if (!wasPlaying && initialRetryRef.current < 1) {
      initialRetryRef.current += 1;
      setFailed(false);
      retryTimerRef.current = window.setTimeout(() => {
        retryTimerRef.current = null;
        setRetryNonce((n) => n + 1);
      }, 2000);
      return;
    }
    setFailed(true);
    // Source 05 fallback: Player 1 could not load even after the
    // automatic reload, so open the Player 2 embed instead of
    // leaving a dead player. Seek failures do not auto-switch,
    // because the embed would restart from the beginning.
    if (autoEmbedFallback && embedHref && !wasPlaying) {
      setOpeningFallback(true);
      retryTimerRef.current = window.setTimeout(() => {
        retryTimerRef.current = null;
        router.replace(embedHref);
      }, 1200);
    }
  }

  function onLoadedMetadata() {
    const video = videoRef.current;
    const resume = resumeRef.current;
    if (!video || !resume) return;
    resumeRef.current = null;
    try {
      video.currentTime = resume.at;
    } catch {
      /* not seekable yet */
    }
    if (resume.play) video.play().catch(() => {});
  }

  function toggleFullscreen() {
    // Fullscreen the stage (not just the <video>) so the in-player
    // quality selector stays visible in fullscreen. iPhone Safari
    // has no element fullscreen, so fall back to the video's own.
    const stage = stageRef.current;
    const video = videoRef.current as
      | (HTMLVideoElement & { webkitEnterFullscreen?: () => void })
      | null;
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    } else if (stage?.requestFullscreen) {
      stage.requestFullscreen().catch(() => video?.webkitEnterFullscreen?.());
    } else {
      video?.webkitEnterFullscreen?.();
    }
  }

  return (
    <>
      <div className="player-block">
        <div className="player-stage" ref={stageRef}>
          <video
            key={src}
            ref={videoRef}
            className="player-video"
            controls
            controlsList="nofullscreen"
            playsInline
            preload="metadata"
            poster={poster}
            title={title}
            src={src}
            onLoadedMetadata={onLoadedMetadata}
            onTimeUpdate={(e) => {
              lastTimeRef.current = e.currentTarget.currentTime;
            }}
            onSeeking={(e) => {
              lastTimeRef.current = e.currentTarget.currentTime;
              setFailed(false);
            }}
            onSeeked={() => setFailed(false)}
            onCanPlay={() => setFailed(false)}
            onPlaying={() => setFailed(false)}
            onError={onVideoError}
          />
          {menuOpen ? (
            <button
              type="button"
              className="quality-backdrop"
              aria-label="Close quality menu"
              onClick={() => setMenuOpen(false)}
            />
          ) : null}
          <div className="player-tools">
            <button
              type="button"
              className="quality-btn"
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((open) => !open)}
            >
              <svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor" aria-hidden="true">
                <path d="M19.14 12.94c.04-.3.06-.61.06-.94 0-.32-.02-.64-.07-.94l2.03-1.58c.18-.14.23-.41.12-.61l-1.92-3.32c-.12-.22-.37-.29-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54c-.04-.24-.24-.41-.48-.41h-3.84c-.24 0-.43.17-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96c-.22-.08-.47 0-.59.22L2.74 8.87c-.12.21-.08.47.12.61l2.03 1.58c-.05.3-.09.63-.09.94s.02.64.07.94l-2.03 1.58c-.18.14-.23.41-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32c.12-.22.07-.47-.12-.61l-2.01-1.58zM12 15.6c-1.98 0-3.6-1.62-3.6-3.6s1.62-3.6 3.6-3.6 3.6 1.62 3.6 3.6-1.62 3.6-3.6 3.6z" />
              </svg>
              {streams[sel].label}
            </button>
            <button
              type="button"
              className="quality-btn fullscreen-btn"
              aria-label="Fullscreen"
              onClick={toggleFullscreen}
            >
              <svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor" aria-hidden="true">
                <path d="M7 14H5v5h5v-2H7v-3zm-2-4h2V7h3V5H5v5zm12 7h-3v2h5v-5h-2v3zM14 5v2h3v3h2V5h-5z" />
              </svg>
            </button>
            {menuOpen ? (
              <div className="quality-menu" role="menu" aria-label="Quality">
                <div className="quality-menu-title">Quality</div>
                {streams.map((s, i) => (
                  <button
                    key={s.label}
                    type="button"
                    role="menuitemradio"
                    aria-checked={i === sel}
                    className={`quality-option${i === sel ? " active" : ""}`}
                    onClick={() => switchQuality(i)}
                  >
                    <span className="quality-check">{i === sel ? "✓" : ""}</span>
                    {s.label}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        </div>
      </div>
      {failed ? (
        <p className="empty">
          {openingFallback ? (
            <>Player 1 could not load the video. Opening {embedLabel || "Player 2"}…</>
          ) : (
            <>
              This player could not load the video.{" "}
              {embedHref ? (
                <Link href={embedHref}>Try {embedLabel || "Player 2"}</Link>
              ) : (
                "Try another quality or reload the page."
              )}
            </>
          )}
        </p>
      ) : null}
    </>
  );
}

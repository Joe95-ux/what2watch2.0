"use client";

import { useEffect, useId, useRef, useState, useCallback } from "react";
import { cn } from "@/lib/utils";

const STORAGE_KEY = "what2watch-gallery-autoplay";

/** How long each photo stays on screen while autoplay is on. */
export const GALLERY_AUTOPLAY_MS = 5000;

const YOUTUBE_PLAYING = 1;
const YOUTUBE_ENDED = 0;

type YouTubePlayer = {
  loadVideoById: (videoId: string) => void;
  playVideo: () => void;
  destroy: () => void;
};

type YouTubePlayerOptions = {
  videoId?: string;
  width?: string;
  height?: string;
  playerVars?: Record<string, string | number>;
  events?: {
    onReady?: (event: { target: YouTubePlayer }) => void;
    onStateChange?: (event: { data: number; target: YouTubePlayer }) => void;
  };
};

declare global {
  interface Window {
    YT?: {
      Player: new (element: HTMLElement, options: YouTubePlayerOptions) => YouTubePlayer;
    };
    onYouTubeIframeAPIReady?: () => void;
  }
}

function readAutoplay() {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

function writeAutoplay(enabled: boolean) {
  try {
    window.localStorage.setItem(STORAGE_KEY, enabled ? "1" : "0");
  } catch {
    // Storage can be blocked; the switch still works for this visit.
  }
}

export function useGalleryAutoplay(isOpen: boolean) {
  const [enabled, setEnabled] = useState(false);
  const synced = useRef(false);

  if (!isOpen) {
    synced.current = false;
  } else if (!synced.current) {
    synced.current = true;
    const stored = readAutoplay();
    if (stored !== enabled) setEnabled(stored);
  }

  const setAutoplay = useCallback((value: boolean) => {
    setEnabled(value);
    writeAutoplay(value);
  }, []);

  return [enabled, setAutoplay] as const;
}

export function AutoplayToggle({
  checked,
  onCheckedChange,
  className,
}: {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  className?: string;
}) {
  const labelId = useId();

  return (
    <div className={cn("flex shrink-0 items-center gap-2", className)}>
      <span id={labelId} className="text-xs font-medium whitespace-nowrap text-white/80">
        Autoplay
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-labelledby={labelId}
        onPointerDown={(event) => event.stopPropagation()}
        onClick={(event) => {
          event.stopPropagation();
          onCheckedChange(!checked);
        }}
        className={cn(
          "relative h-[31px] w-[51px] shrink-0 cursor-pointer rounded-full p-[2px] transition-colors duration-200 ease-out focus-visible:ring-2 focus-visible:ring-white/80 focus-visible:ring-offset-2 focus-visible:ring-offset-black focus-visible:outline-none",
          checked ? "bg-[#34C759]" : "bg-white/30"
        )}
      >
        <span
          aria-hidden
          className={cn(
            "block size-[27px] rounded-full bg-white shadow-[0_3px_8px_rgba(0,0,0,0.35),0_1px_1px_rgba(0,0,0,0.2)] transition-transform duration-200 ease-out",
            checked ? "translate-x-[20px]" : "translate-x-0"
          )}
        />
      </button>
    </div>
  );
}

function buildGalleryEmbedUrl(videoKey: string, muted: boolean) {
  const params = new URLSearchParams({
    autoplay: "1",
    mute: muted ? "1" : "0",
    controls: "1",
    rel: "0",
    modestbranding: "1",
    playsinline: "1",
  });
  return `https://www.youtube.com/embed/${videoKey}?${params.toString()}`;
}

let youtubeApiPromise: Promise<void> | null = null;

function loadYouTubeIframeApi() {
  if (typeof window === "undefined") return Promise.resolve();
  if (window.YT?.Player) return Promise.resolve();
  if (youtubeApiPromise) return youtubeApiPromise;

  youtubeApiPromise = new Promise<void>((resolve) => {
    const previous = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      previous?.();
      resolve();
    };

    const existing = document.querySelector<HTMLScriptElement>(
      "script[src='https://www.youtube.com/iframe_api']"
    );
    if (existing) return;

    const script = document.createElement("script");
    script.src = "https://www.youtube.com/iframe_api";
    script.async = true;
    script.onerror = () => {
      youtubeApiPromise = null;
      resolve();
    };
    document.head.appendChild(script);
  });

  return youtubeApiPromise;
}

function mountFallbackIframe(container: HTMLElement, videoKey: string, muted: boolean) {
  const iframe = document.createElement("iframe");
  iframe.src = buildGalleryEmbedUrl(videoKey, muted);
  iframe.className = "h-full w-full";
  iframe.allow = "autoplay; encrypted-media; gyroscope; picture-in-picture";
  iframe.allowFullscreen = true;
  iframe.title = "Video";
  container.replaceChildren(iframe);
}

/**
 * One YouTube player for the life of the open gallery.
 * Later videos are loaded into that player, so playback starts immediately
 * and a trailer that already has sound keeps it.
 */
export function useYouTubeGalleryPlayer({
  active,
  videoKey,
  muted,
  enabled,
  onEnded,
}: {
  active: boolean;
  videoKey: string | null;
  muted: boolean;
  enabled: boolean;
  onEnded: () => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const playerRef = useRef<YouTubePlayer | null>(null);
  const readyRef = useRef(false);
  const lastLoadedRef = useRef<string | null>(null);
  const ignoreEndedRef = useRef(false);
  const videoKeyRef = useRef(videoKey);
  const enabledRef = useRef(enabled);
  const onEndedRef = useRef(onEnded);
  const mutedRef = useRef(muted);
  videoKeyRef.current = videoKey;
  enabledRef.current = enabled;
  onEndedRef.current = onEnded;
  mutedRef.current = muted;

  useEffect(() => {
    if (!active) return;
    const container = containerRef.current;
    const startKey = videoKeyRef.current;
    if (!container || !startKey) return;

    let cancelled = false;
    let sawPlaying = false;
    const mount = document.createElement("div");
    mount.className = "h-full w-full";
    container.replaceChildren(mount);

    void loadYouTubeIframeApi().then(() => {
      if (cancelled) return;
      const Player = window.YT?.Player;
      if (!Player) {
        mountFallbackIframe(container, videoKeyRef.current ?? startKey, mutedRef.current);
        return;
      }

      const player = new Player(mount, {
        videoId: startKey,
        width: "100%",
        height: "100%",
        playerVars: {
          autoplay: 1,
          mute: mutedRef.current ? 1 : 0,
          controls: 1,
          rel: 0,
          modestbranding: 1,
          playsinline: 1,
          origin: window.location.origin,
        },
        events: {
          onReady: (event) => {
            if (cancelled) return;
            readyRef.current = true;
            playerRef.current = event.target;
            const latest = videoKeyRef.current ?? startKey;
            lastLoadedRef.current = latest;
            if (latest !== startKey) {
              ignoreEndedRef.current = true;
              event.target.loadVideoById(latest);
            } else {
              event.target.playVideo();
            }
          },
          onStateChange: (event) => {
            if (event.data === YOUTUBE_PLAYING) {
              ignoreEndedRef.current = false;
              sawPlaying = true;
              return;
            }
            // Loading the next video can emit a leftover "ended" from the previous one.
            if (ignoreEndedRef.current) return;
            if (event.data !== YOUTUBE_ENDED || !sawPlaying || !enabledRef.current) return;
            sawPlaying = false;
            onEndedRef.current();
          },
        },
      });
      playerRef.current = player;
    });

    return () => {
      cancelled = true;
      readyRef.current = false;
      lastLoadedRef.current = null;
      ignoreEndedRef.current = false;
      const player = playerRef.current;
      playerRef.current = null;
      try {
        player?.destroy();
      } catch {
        // The dialog can remove the iframe before destroy runs.
      }
      container.replaceChildren();
    };
  }, [active, muted]);

  useEffect(() => {
    if (!active || !videoKey) return;

    if (!readyRef.current || !playerRef.current) {
      const iframe = containerRef.current?.querySelector("iframe");
      if (iframe && !playerRef.current) {
        const nextSrc = buildGalleryEmbedUrl(videoKey, mutedRef.current);
        if (iframe.src !== nextSrc) iframe.src = nextSrc;
      }
      return;
    }

    if (lastLoadedRef.current === videoKey) return;
    lastLoadedRef.current = videoKey;
    ignoreEndedRef.current = true;
    try {
      playerRef.current.loadVideoById(videoKey);
    } catch {
      // Player was destroyed between renders.
    }
  }, [active, videoKey]);

  return containerRef;
}

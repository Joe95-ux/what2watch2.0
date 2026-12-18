"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { cn } from "@/lib/utils";

const STORAGE_KEY = "what2watch-gallery-autoplay";

/** How long each photo stays on screen while autoplay is on. */
export const GALLERY_AUTOPLAY_MS = 5000;

const YOUTUBE_PLAYING = 1;
const YOUTUBE_ENDED = 0;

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

/**
 * iOS 26 switch: a short pill track and a wide, flattened knob.
 */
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
      <span
        id={labelId}
        className="!text-[11px] !leading-none font-medium whitespace-nowrap text-white/80"
      >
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
          "relative h-[30px] w-[56px] shrink-0 cursor-pointer rounded-full p-0 transition-colors duration-200 ease-out focus-visible:ring-2 focus-visible:ring-white/80 focus-visible:ring-offset-2 focus-visible:ring-offset-black focus-visible:outline-none",
          checked ? "bg-[#34C759]" : "bg-[#3A3A3C]"
        )}
      >
        <span
          aria-hidden
          className={cn(
            "pointer-events-none absolute top-[3px] left-[3px] h-[24px] w-[34px] rounded-full bg-white shadow-[0_1px_1px_rgba(0,0,0,0.12),0_1px_3px_rgba(0,0,0,0.16)] transition-transform duration-200 ease-out",
            checked ? "translate-x-[16px]" : "translate-x-0"
          )}
        />
      </button>
    </div>
  );
}

function buildEmbedUrl(videoKey: string, muted: boolean) {
  const params = new URLSearchParams({
    autoplay: "1",
    mute: muted ? "1" : "0",
    controls: "1",
    rel: "0",
    modestbranding: "1",
    playsinline: "1",
    enablejsapi: "1",
  });

  if (typeof window !== "undefined") {
    params.set("origin", window.location.origin);
  }

  return `https://www.youtube.com/embed/${videoKey}?${params.toString()}`;
}

function postToPlayer(iframe: HTMLIFrameElement | null, payload: unknown) {
  iframe?.contentWindow?.postMessage(JSON.stringify(payload), "*");
}

function armYouTubeEmbed(iframe: HTMLIFrameElement | null) {
  if (!iframe?.id) return;
  const id = iframe.id;
  postToPlayer(iframe, { event: "listening", id, channel: "widget" });
  postToPlayer(iframe, {
    event: "command",
    func: "addEventListener",
    args: ["onStateChange"],
    id,
    channel: "widget",
  });
  postToPlayer(iframe, {
    event: "command",
    func: "playVideo",
    args: [],
    id,
    channel: "widget",
  });
}

function readPlayerUpdate(event: MessageEvent, iframe: HTMLIFrameElement | null) {
  if (!iframe?.contentWindow || event.source !== iframe.contentWindow) return null;
  if (!event.origin.includes("youtube.com") && !event.origin.includes("youtu.be")) return null;

  let data: unknown = event.data;
  if (typeof data === "string") {
    try {
      data = JSON.parse(data);
    } catch {
      return null;
    }
  }
  if (!data || typeof data !== "object") return null;

  const message = data as { event?: string; info?: unknown };
  const info = message.info;

  if (message.event === "onStateChange") {
    const state = typeof info === "number" ? info : typeof info === "string" ? Number(info) : NaN;
    return Number.isFinite(state) ? state : null;
  }

  if (message.event === "infoDelivery" && info && typeof info === "object") {
    const playerState = (info as { playerState?: unknown }).playerState;
    return typeof playerState === "number" ? playerState : null;
  }

  return null;
}

export function GalleryVideoFrame({
  videoKey,
  muted,
  title,
  enabled,
  onEnded,
}: {
  videoKey: string;
  muted: boolean;
  title: string;
  enabled: boolean;
  onEnded: () => void;
}) {
  const playerDomId = `w2w-player-${useId().replace(/:/g, "")}`;
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const enabledRef = useRef(enabled);
  const onEndedRef = useRef(onEnded);
  const loadedAtRef = useRef(0);
  const playedRef = useRef(false);
  const advancedRef = useRef(false);
  enabledRef.current = enabled;
  onEndedRef.current = onEnded;

  useEffect(() => {
    loadedAtRef.current = Date.now();
    playedRef.current = false;
    advancedRef.current = false;
  }, [videoKey]);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const state = readPlayerUpdate(event, iframeRef.current);
      if (state === YOUTUBE_PLAYING) {
        playedRef.current = true;
        return;
      }
      if (state !== YOUTUBE_ENDED || !enabledRef.current || advancedRef.current) return;
      const elapsed = Date.now() - loadedAtRef.current;
      // Ignore the startup "ended" pulse. A real finish either follows playback
      // or arrives well after the embed has loaded.
      if (!playedRef.current && elapsed < 1500) return;
      advancedRef.current = true;
      onEndedRef.current();
    };

    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  return (
    <iframe
      key={videoKey}
      id={playerDomId}
      ref={iframeRef}
      src={buildEmbedUrl(videoKey, muted)}
      title={title}
      className="absolute inset-0 h-full w-full"
      allow="autoplay; encrypted-media; gyroscope; picture-in-picture"
      allowFullScreen
      onLoad={() => {
        loadedAtRef.current = Date.now();
        const arm = () => armYouTubeEmbed(iframeRef.current);
        arm();
        window.setTimeout(arm, 300);
        window.setTimeout(arm, 1000);
      }}
    />
  );
}

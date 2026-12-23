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
  compact = false,
}: {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  className?: string;
  compact?: boolean;
}) {
  const labelId = useId();

  return (
    <div className={cn("flex shrink-0 items-center gap-1.5", className)}>
      <span
        id={labelId}
        className={cn(
          "!text-[11px] !leading-none font-medium whitespace-nowrap text-white/80",
          compact && "sr-only"
        )}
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
          "relative h-[24px] w-[52px] shrink-0 cursor-pointer rounded-full p-0 transition-colors duration-200 ease-out focus-visible:ring-2 focus-visible:ring-white/80 focus-visible:ring-offset-2 focus-visible:ring-offset-black focus-visible:outline-none",
          checked ? "bg-[#34C759]" : "bg-[#3A3A3C]"
        )}
      >
        <span
          aria-hidden
          className={cn(
            "pointer-events-none absolute top-[2px] left-[2px] h-[20px] w-[32px] rounded-full bg-white shadow-[0_1px_1px_rgba(0,0,0,0.12),0_1px_3px_rgba(0,0,0,0.16)] transition-transform duration-200 ease-out",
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
  // Listen only. A playVideo command here takes over the embed and hides
  // YouTube's own play button before the clip has started.
  postToPlayer(iframe, { event: "listening", id, channel: "widget" });
  postToPlayer(iframe, {
    event: "command",
    func: "addEventListener",
    args: ["onStateChange"],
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
  let state: number | null = null;
  let currentTime = 0;

  if (message.event === "onStateChange") {
    const raw =
      typeof info === "number"
        ? info
        : typeof info === "string"
          ? Number(info)
          : info && typeof info === "object"
            ? Number((info as { playerState?: unknown }).playerState)
            : NaN;
    state = Number.isFinite(raw) ? raw : null;
  } else if (message.event === "infoDelivery" && info && typeof info === "object") {
    const record = info as { playerState?: unknown; currentTime?: unknown };
    state = typeof record.playerState === "number" ? record.playerState : null;
    currentTime = typeof record.currentTime === "number" ? record.currentTime : 0;
  } else {
    return null;
  }

  return { state, currentTime };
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
  const playedRef = useRef(false);
  const advancedRef = useRef(false);
  const shownKeyRef = useRef(videoKey);
  const armTimersRef = useRef<number[]>([]);
  const [frameSrc, setFrameSrc] = useState(() => buildEmbedUrl(videoKey, muted));
  enabledRef.current = enabled;
  onEndedRef.current = onEnded;

  const clearArmTimers = () => {
    armTimersRef.current.forEach((timer) => window.clearTimeout(timer));
    armTimersRef.current = [];
  };

  // Swap the embed URL for the next clip. loadVideoById drops the end
  // listener, which is why autoplay only advanced some of the time.
  useEffect(() => {
    if (shownKeyRef.current === videoKey) return;
    shownKeyRef.current = videoKey;
    setFrameSrc(buildEmbedUrl(videoKey, muted));
  }, [muted, videoKey]);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const update = readPlayerUpdate(event, iframeRef.current);
      if (!update) return;
      if (update.state === YOUTUBE_PLAYING || update.currentTime > 0.5) {
        playedRef.current = true;
      }
      if (
        update.state !== YOUTUBE_ENDED ||
        !playedRef.current ||
        !enabledRef.current ||
        advancedRef.current
      ) {
        return;
      }
      advancedRef.current = true;
      onEndedRef.current();
    };

    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  useEffect(() => clearArmTimers, []);

  return (
    <iframe
      id={playerDomId}
      ref={iframeRef}
      src={frameSrc}
      title={title}
      className="absolute inset-0 h-full w-full"
      allow="autoplay; encrypted-media; gyroscope; picture-in-picture; fullscreen"
      referrerPolicy="strict-origin-when-cross-origin"
      allowFullScreen
      onLoad={() => {
        clearArmTimers();
        playedRef.current = false;
        advancedRef.current = false;
        const arm = () => armYouTubeEmbed(iframeRef.current);
        arm();
        armTimersRef.current.push(window.setTimeout(arm, 400));
      }}
    />
  );
}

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
 * Compact iOS switch. UISwitch is 51×31pt; toolbar and overlay placements
 * scale that by about 0.75, which keeps the same pill, inset, and knob.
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
    <div className={cn("flex shrink-0 items-center gap-1.5", className)}>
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
          "relative h-[24px] w-[40px] shrink-0 cursor-pointer rounded-full p-0 transition-colors duration-200 ease-out focus-visible:ring-2 focus-visible:ring-white/80 focus-visible:ring-offset-2 focus-visible:ring-offset-black focus-visible:outline-none",
          checked ? "bg-[#34C759]" : "bg-[#48484A]"
        )}
      >
        <span
          aria-hidden
          className={cn(
            "pointer-events-none absolute top-[2px] left-[2px] size-[20px] rounded-full bg-white shadow-[0_2px_4px_rgba(0,0,0,0.28),0_0_0_0.5px_rgba(0,0,0,0.04)] transition-transform duration-200 ease-[cubic-bezier(0.2,0.85,0.32,1.15)]",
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
}

function readEndedState(event: MessageEvent, iframe: HTMLIFrameElement | null) {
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
  if (message.event !== "onStateChange" || typeof message.info !== "number") return null;
  return message.info;
}

export function GalleryVideoFrame({
  videoKey,
  muted,
  title,
  enabled,
  onEnded,
  playerId,
}: {
  videoKey: string;
  muted: boolean;
  title: string;
  enabled: boolean;
  onEnded: () => void;
  playerId: string;
}) {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const armedRef = useRef(false);
  const shownKeyRef = useRef(videoKey);
  const sawPlayingRef = useRef(false);
  const enabledRef = useRef(enabled);
  const onEndedRef = useRef(onEnded);
  const [frameSrc, setFrameSrc] = useState(() => buildEmbedUrl(videoKey, muted));
  enabledRef.current = enabled;
  onEndedRef.current = onEnded;

  useEffect(() => {
    if (shownKeyRef.current === videoKey) return;
    const iframe = iframeRef.current;
    shownKeyRef.current = videoKey;
    sawPlayingRef.current = false;

    if (iframe?.contentWindow && armedRef.current) {
      postToPlayer(iframe, {
        event: "command",
        func: "loadVideoById",
        args: [videoKey, 0],
        id: iframe.id,
        channel: "widget",
      });
      return;
    }

    armedRef.current = false;
    setFrameSrc(buildEmbedUrl(videoKey, muted));
  }, [muted, videoKey]);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const state = readEndedState(event, iframeRef.current);
      if (state === YOUTUBE_PLAYING) {
        sawPlayingRef.current = true;
        return;
      }
      if (state !== YOUTUBE_ENDED || !sawPlayingRef.current || !enabledRef.current) return;
      sawPlayingRef.current = false;
      onEndedRef.current();
    };

    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  return (
    <iframe
      id={playerId}
      ref={iframeRef}
      src={frameSrc}
      title={title}
      className="absolute inset-0 h-full w-full"
      allow="autoplay; encrypted-media; gyroscope; picture-in-picture"
      allowFullScreen
      onLoad={() => {
        armedRef.current = true;
        armYouTubeEmbed(iframeRef.current);
        window.setTimeout(() => armYouTubeEmbed(iframeRef.current), 400);
      }}
    />
  );
}

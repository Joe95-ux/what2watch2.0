"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { X, ChevronLeft, ChevronRight } from "lucide-react";
import { TMDBVideo, getImageUrl } from "@/lib/tmdb";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useIsMobile } from "@/hooks/use-mobile";
import { useMobileViewportFrame } from "@/hooks/use-mobile-viewport-frame";
import Image from "next/image";
import {
  AutoplayToggle,
  GALLERY_AUTOPLAY_MS,
  GalleryVideoFrame,
  useGalleryAutoplay,
} from "@/components/content-detail/gallery-autoplay";

type MediaItem = 
  | { type: "video"; data: TMDBVideo }
  | { type: "image"; data: { file_path: string } };

export type PhotoGroup = {
  id: string;
  label: string;
  items: Array<{ file_path: string }>;
};

interface MediaModalProps {
  items?: MediaItem[];
  initialIndex: number;
  isOpen: boolean;
  onClose: () => void;
  title: string;
  photoGroups?: PhotoGroup[];
  initialGroupId?: string;
}

export default function MediaModal({
  items = [],
  initialIndex,
  isOpen,
  onClose,
  title,
  photoGroups,
  initialGroupId,
}: MediaModalProps) {
  const availableGroups = (photoGroups ?? []).filter((group) => group.items.length > 0);
  const fallbackGroupId = availableGroups[0]?.id ?? "";
  const [groupId, setGroupId] = useState(initialGroupId || fallbackGroupId);
  const [currentIndex, setCurrentIndex] = useState(initialIndex);
  const [autoplay, setAutoplay] = useGalleryAutoplay(isOpen);
  const isMobile = useIsMobile();
  const mobileFrame = useMobileViewportFrame(isOpen && isMobile);
  const openedRef = useRef(false);

  const openGroupId =
    (initialGroupId && availableGroups.some((group) => group.id === initialGroupId)
      ? initialGroupId
      : fallbackGroupId);

  // Jump back to the requested item on open, before paint, without pulling
  // autoplay back to the start while the gallery stays open.
  if (!isOpen) {
    openedRef.current = false;
  } else if (!openedRef.current) {
    openedRef.current = true;
    if (groupId !== openGroupId) setGroupId(openGroupId);
    if (currentIndex !== initialIndex) setCurrentIndex(initialIndex);
  }

  const activeGroup =
    availableGroups.find((group) => group.id === groupId) ?? availableGroups[0];
  const viewItems: MediaItem[] = activeGroup
    ? activeGroup.items.map((photo) => ({ type: "image", data: photo }))
    : items;

  const currentItem = viewItems[currentIndex];
  const hasMultiple = viewItems.length > 1;
  const canGoPrev = hasMultiple && currentIndex > 0;
  const canGoNext = hasMultiple && currentIndex < viewItems.length - 1;

  const handlePrev = useCallback(() => {
    if (canGoPrev) {
      setCurrentIndex((index) => index - 1);
    }
  }, [canGoPrev]);

  const handleNext = useCallback(() => {
    if (canGoNext) {
      setCurrentIndex((index) => index + 1);
    }
  }, [canGoNext]);

  const advanceAutoplay = useCallback(() => {
    if (viewItems.length < 2) return;
    setCurrentIndex((index) => (index + 1) % viewItems.length);
  }, [viewItems.length]);

  const selectGroup = (nextGroupId: string) => {
    if (nextGroupId === activeGroup?.id) return;
    setGroupId(nextGroupId);
    setCurrentIndex(0);
  };

  useEffect(() => {
    if (!isOpen || !autoplay || !hasMultiple || currentItem?.type !== "image") return;

    let timer = window.setTimeout(advanceAutoplay, GALLERY_AUTOPLAY_MS);
    const onVisibility = () => {
      window.clearTimeout(timer);
      if (!document.hidden) {
        timer = window.setTimeout(advanceAutoplay, GALLERY_AUTOPLAY_MS);
      }
    };

    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [advanceAutoplay, autoplay, currentIndex, currentItem?.type, hasMultiple, isOpen]);

  // Keyboard navigation
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "ArrowLeft" && canGoPrev) {
        handlePrev();
      } else if (e.key === "ArrowRight" && canGoNext) {
        handleNext();
      } else if (e.key === "Escape") {
        onClose();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, canGoPrev, canGoNext, handlePrev, handleNext, onClose]);

  if (!currentItem) return null;

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent
        showCloseButton={false}
        className={cn(
          "grid overflow-hidden p-0 gap-0 bg-black !border-gray-800 dark:!border-gray-800",
          isMobile
            ? "!fixed !inset-x-0 !left-0 !bottom-auto !w-screen !max-w-none !translate-x-0 !translate-y-0 rounded-none border-0 pt-[env(safe-area-inset-top)]"
            : "!max-w-[90vw] !w-full !h-[90vh] !max-h-[90vh] !top-1/2 !left-1/2 !-translate-x-1/2 !-translate-y-1/2",
          currentItem.type === "video" || (isMobile && hasMultiple)
            ? "grid-rows-[auto_minmax(0,1fr)_auto]"
            : "grid-rows-[auto_minmax(0,1fr)]"
        )}
        aria-describedby={undefined}
        style={
          isMobile
            ? {
                top: mobileFrame?.top ?? 0,
                height: mobileFrame?.height ?? "100dvh",
                maxHeight: mobileFrame?.height ?? "100dvh",
              }
            : undefined
        }
      >
        <DialogTitle className="sr-only">{title}</DialogTitle>
        {currentItem.type === "video" ? (
          <div className="flex min-h-12 items-center justify-between gap-2 border-b border-gray-800 px-3 text-white sm:gap-3 sm:px-4">
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">{currentItem.data.name || title}</p>
              {hasMultiple ? (
                <p className="text-xs text-white/70">
                  {currentIndex + 1} / {viewItems.length}
                </p>
              ) : null}
            </div>
            <div className="flex shrink-0 items-center gap-2 sm:gap-3">
              {hasMultiple ? (
                <AutoplayToggle checked={autoplay} onCheckedChange={setAutoplay} compact={isMobile} />
              ) : null}
              <button
                type="button"
                onClick={onClose}
                className="flex h-9 w-9 items-center justify-center rounded-full text-white/90 transition-colors hover:bg-white/10 hover:text-white cursor-pointer"
                aria-label="Close"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
          </div>
        ) : (
          <div className="border-b border-white/10 bg-black text-white">
            <div className="flex h-12 items-center gap-2 px-3">
              <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
                {availableGroups.length > 1 ? (
                  availableGroups.map((group) => {
                    const selected = group.id === activeGroup?.id;
                    return (
                      <button
                        key={group.id}
                        type="button"
                        onClick={() => selectGroup(group.id)}
                        className={cn(
                          "shrink-0 cursor-pointer rounded-full px-3 py-1 text-xs font-medium transition-colors",
                          selected
                            ? "bg-white text-black"
                            : "text-white/70 hover:bg-white/10 hover:text-white"
                        )}
                      >
                        {group.label}
                      </button>
                    );
                  })
                ) : (
                  <p className="truncate text-sm font-medium">{title}</p>
                )}
              </div>
              {!isMobile ? (
                <div className="flex shrink-0 items-center gap-3">
                  <span className="text-xs text-white/60 tabular-nums">
                    {currentIndex + 1} / {viewItems.length}
                  </span>
                  {hasMultiple ? (
                    <AutoplayToggle checked={autoplay} onCheckedChange={setAutoplay} />
                  ) : null}
                </div>
              ) : null}
              <button
                type="button"
                onClick={onClose}
                className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full text-white/90 transition-colors hover:bg-white/10"
                aria-label="Close"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {isMobile && hasMultiple ? (
              <div className="flex h-10 items-center justify-end px-3">
                <AutoplayToggle checked={autoplay} onCheckedChange={setAutoplay} compact />
              </div>
            ) : null}
          </div>
        )}

        {/* Media Content */}
        <div className="relative min-h-0 w-full bg-black">
          {currentItem.type === "video" ? (
            <GalleryVideoFrame
              videoKey={currentItem.data.key}
              muted
              title={currentItem.data.name || title}
              enabled={autoplay && hasMultiple}
              onEnded={advanceAutoplay}
            />
          ) : (
            <div className="relative h-full w-full">
              <div className={cn("absolute top-0 bottom-0", isMobile ? "inset-x-0" : "inset-x-4")}>
                <Image
                  src={getImageUrl(currentItem.data.file_path, "original")}
                  alt={`${title} - Image ${currentIndex + 1}`}
                  fill
                  className="object-contain"
                  unoptimized
                  priority
                />
              </div>
              {hasMultiple && !isMobile ? (
                <>
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={handlePrev}
                    disabled={!canGoPrev}
                    className={cn(
                      "absolute top-1/2 left-4 z-10 h-12 w-12 -translate-y-1/2 rounded-full",
                      "bg-black/60 text-white hover:bg-black/80",
                      !canGoPrev ? "cursor-not-allowed opacity-40" : "cursor-pointer"
                    )}
                    aria-label="Previous"
                  >
                    <ChevronLeft className="size-5" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={handleNext}
                    disabled={!canGoNext}
                    className={cn(
                      "absolute top-1/2 right-4 z-10 h-12 w-12 -translate-y-1/2 rounded-full",
                      "bg-black/60 text-white hover:bg-black/80",
                      !canGoNext ? "cursor-not-allowed opacity-40" : "cursor-pointer"
                    )}
                    aria-label="Next"
                  >
                    <ChevronRight className="size-5" />
                  </Button>
                </>
              ) : null}
            </div>
          )}
        </div>
        {currentItem.type === "video" || (isMobile && currentItem.type === "image" && hasMultiple) ? (
          <div className="grid h-12 grid-cols-3 items-center border-t border-gray-800 px-2 sm:px-4">
            <Button
              variant="ghost"
              size="sm"
              onClick={handlePrev}
              disabled={!canGoPrev}
              className={cn(
                "justify-self-start cursor-pointer text-white hover:bg-white/10",
                !hasMultiple && "pointer-events-none opacity-0",
                hasMultiple && !canGoPrev && "cursor-not-allowed opacity-50"
              )}
              aria-label="Previous"
            >
              <ChevronLeft className="size-4 sm:mr-1" />
              <span className={cn(isMobile && "sr-only")}>Previous</span>
            </Button>
            <span className="justify-self-center text-xs text-white/70">
              {currentIndex + 1} / {viewItems.length}
            </span>
            <Button
              variant="ghost"
              size="sm"
              onClick={handleNext}
              disabled={!canGoNext}
              className={cn(
                "justify-self-end cursor-pointer text-white hover:bg-white/10",
                !hasMultiple && "pointer-events-none opacity-0",
                hasMultiple && !canGoNext && "cursor-not-allowed opacity-50"
              )}
              aria-label="Next"
            >
              <span className={cn(isMobile && "sr-only")}>Next</span>
              <ChevronRight className="size-4 sm:ml-1" />
            </Button>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}


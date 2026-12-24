"use client";

import { useState, useEffect, useMemo, useRef, useCallback } from "react";
import { X, ChevronLeft, ChevronRight, Loader2 } from "lucide-react";
import { TMDBVideo } from "@/lib/tmdb";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useIsMobile } from "@/hooks/use-mobile";
import { useMobileViewportFrame } from "@/hooks/use-mobile-viewport-frame";
import {
  AutoplayToggle,
  GalleryVideoFrame,
  useGalleryAutoplay,
} from "@/components/content-detail/gallery-autoplay";

interface TrailerModalProps {
  video: TMDBVideo | null;
  videos?: TMDBVideo[]; // Optional: array of all videos for navigation
  isOpen: boolean;
  onClose: () => void;
  title: string;
  isLoading?: boolean;
  hasNoVideos?: boolean;
  errorMessage?: string | null;
  onOpenDetails?: () => void;
  initialVideoId?: string | null;
}

export default function TrailerModal({
  video,
  videos,
  isOpen,
  onClose,
  title,
  isLoading = false,
  hasNoVideos = false,
  errorMessage,
  onOpenDetails,
  initialVideoId,
}: TrailerModalProps) {
  const [currentVideoIndex, setCurrentVideoIndex] = useState(0);
  const [autoplay, setAutoplay] = useGalleryAutoplay(isOpen);
  const isMobile = useIsMobile();
  const mobileFrame = useMobileViewportFrame(isOpen && isMobile);
  const appliedSelection = useRef<string | null>(null);

  // Filter to only YouTube videos - memoized to prevent unnecessary re-renders
  const youtubeVideos = useMemo(() => {
    const sourceVideos =
      videos && videos.length > 0 ? videos : video ? [video] : [];

    return sourceVideos.filter((v) => v.site === "YouTube");
  }, [videos, video]);

  const hasVideos = youtubeVideos.length > 0;
  const currentVideo = hasVideos
    ? youtubeVideos[Math.min(currentVideoIndex, youtubeVideos.length - 1)]
    : null;

  // Pick the starting video when the modal opens or the requested trailer
  // changes. Later next/previous/autoplay moves must not be pulled back.
  useEffect(() => {
    if (!isOpen) {
      appliedSelection.current = null;
      return;
    }

    if (youtubeVideos.length === 0) return;

    const selection = initialVideoId ?? video?.id ?? "__default__";
    if (appliedSelection.current === selection) return;
    appliedSelection.current = selection;

    if (initialVideoId) {
      const initialIndex = youtubeVideos.findIndex((v) => v.id === initialVideoId);
      if (initialIndex >= 0) {
        setCurrentVideoIndex(initialIndex);
        return;
      }
    }

    if (video) {
      const index = youtubeVideos.findIndex((v) => v.id === video.id);
      setCurrentVideoIndex(index >= 0 ? index : 0);
      return;
    }

    setCurrentVideoIndex(0);
  }, [isOpen, video, youtubeVideos, initialVideoId]);

  // Ensure the index stays within bounds when the list of videos changes
  useEffect(() => {
    if (youtubeVideos.length === 0) {
      setCurrentVideoIndex(0);
    } else if (currentVideoIndex >= youtubeVideos.length) {
      setCurrentVideoIndex(0);
    }
  }, [youtubeVideos.length, currentVideoIndex]);

  const hasMultipleVideos = youtubeVideos.length > 1;
  const canGoPrev = hasMultipleVideos && currentVideoIndex > 0;
  const canGoNext =
    hasMultipleVideos && currentVideoIndex < youtubeVideos.length - 1;

  const handlePrev = useCallback(() => {
    if (canGoPrev) {
      setCurrentVideoIndex((index) => index - 1);
    }
  }, [canGoPrev]);

  const handleNext = useCallback(() => {
    if (canGoNext) {
      setCurrentVideoIndex((index) => index + 1);
    }
  }, [canGoNext]);

  const advanceToNextVideo = useCallback(() => {
    if (canGoNext) {
      setCurrentVideoIndex((index) => index + 1);
    } else if (hasMultipleVideos) {
      setCurrentVideoIndex(0);
    }
  }, [canGoNext, hasMultipleVideos]);

  const modalTitle = currentVideo
    ? `${title} - ${currentVideo.name}`
    : `${title} Trailers`;

  const descriptionText = hasVideos
    ? `Video player for ${title}. ${currentVideo?.official ? "Official" : ""} ${
        currentVideo?.type ?? ""
      } video. ${
        hasMultipleVideos
          ? `Video ${currentVideoIndex + 1} of ${youtubeVideos.length}.`
          : ""
      }`
    : errorMessage ??
      "No trailers are available for this title at the moment.";

  const emptyStateMessage =
    errorMessage ??
    (hasNoVideos
      ? "Oops! Trailer not available. Enjoy the movie poster and details below."
      : "We couldn't load trailers right now.");

  const handleClose = () => {
    onClose();
  };

  return (
    <Dialog open={isOpen} onOpenChange={handleClose}>
      <DialogContent
        showCloseButton={false}
        className={cn(
          "grid grid-rows-[auto_minmax(0,1fr)_auto] overflow-hidden p-0 gap-0 bg-black !border-gray-800 dark:!border-gray-800",
          isMobile
            ? "!fixed !inset-x-0 !left-0 !bottom-auto !w-screen !max-w-none !translate-x-0 !translate-y-0 rounded-none border-0 pt-[env(safe-area-inset-top)]"
            : "!max-w-[90vw] !w-full !h-[90vh] !max-h-[90vh] !top-1/2 !left-1/2 !-translate-x-1/2 !-translate-y-1/2"
        )}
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
        {/* Accessibility: Hidden title and description for screen readers */}
        <DialogTitle className="sr-only">{modalTitle}</DialogTitle>
        <DialogDescription className="sr-only">
          {descriptionText}
        </DialogDescription>
        
        <div className="flex min-h-12 items-center justify-between gap-2 border-b border-gray-800 px-3 text-white sm:gap-3 sm:px-4">
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">{currentVideo?.name ?? `${title} trailers`}</p>
            {hasMultipleVideos && !isLoading ? (
              <p className="text-xs text-white/70">
                {currentVideoIndex + 1} / {youtubeVideos.length}
              </p>
            ) : null}
          </div>
          <div className="flex shrink-0 items-center gap-2 sm:gap-3">
            {hasMultipleVideos && !isLoading ? (
              <AutoplayToggle checked={autoplay} onCheckedChange={setAutoplay} compact={isMobile} />
            ) : null}
            <button
              type="button"
              onClick={handleClose}
              className="flex h-9 w-9 items-center justify-center rounded-full text-white/90 transition-colors hover:bg-white/10 hover:text-white cursor-pointer"
              aria-label="Close"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Video Player / States */}
        <div className="relative flex min-h-0 w-full items-center justify-center bg-black">
          {isLoading ? (
            <div className="flex flex-col items-center gap-4">
              <Loader2 className="h-10 w-10 animate-spin text-white" />
              <p className="text-white/80 text-sm">Loading trailers...</p>
            </div>
          ) : currentVideo && isOpen ? (
            <GalleryVideoFrame
              videoKey={currentVideo.key}
              muted={false}
              title={`${title} - ${currentVideo.name}`}
              enabled={autoplay && hasMultipleVideos}
              onEnded={advanceToNextVideo}
            />
          ) : (
            <div className="flex flex-col items-center gap-4 px-6 text-center">
              <p className="text-white text-lg font-semibold">
                {emptyStateMessage}
              </p>
              {hasNoVideos && (
                <>
                  <p className="text-white/70 text-sm max-w-sm">
                    We couldn’t find any trailers for <span className="font-semibold">{title}</span> at the moment.
                  </p>
                  {onOpenDetails && (
                    <Button
                      size="sm"
                      className="mt-2 cursor-pointer"
                      onClick={() => {
                        onClose();
                        onOpenDetails();
                      }}
                    >
                      View Movie Details
                    </Button>
                  )}
                </>
              )}
            </div>
          )}
        </div>
        {!isLoading && hasVideos ? (
          <div className="grid h-12 grid-cols-3 items-center border-t border-gray-800 px-2 sm:px-4">
            <Button
              variant="ghost"
              size="sm"
              onClick={handlePrev}
              disabled={!canGoPrev}
              className={cn(
                "justify-self-start cursor-pointer text-white hover:bg-white/10",
                !hasMultipleVideos && "pointer-events-none opacity-0",
                hasMultipleVideos && !canGoPrev && "cursor-not-allowed opacity-50"
              )}
              aria-label="Previous video"
            >
              <ChevronLeft className="size-4 sm:mr-1" />
              <span className={cn(isMobile && "sr-only")}>Previous</span>
            </Button>
            <p className="justify-self-center text-xs text-white/70">
              {currentVideoIndex + 1} / {Math.max(1, youtubeVideos.length)}
            </p>
            <Button
              variant="ghost"
              size="sm"
              onClick={handleNext}
              disabled={!canGoNext}
              className={cn(
                "justify-self-end cursor-pointer text-white hover:bg-white/10",
                !hasMultipleVideos && "pointer-events-none opacity-0",
                hasMultipleVideos && !canGoNext && "cursor-not-allowed opacity-50"
              )}
              aria-label="Next video"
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


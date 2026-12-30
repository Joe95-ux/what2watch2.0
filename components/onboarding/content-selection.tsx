"use client";

import { useState, useEffect, useRef } from "react";
import Image from "next/image";
import { useQuery } from "@tanstack/react-query";
import { Heart, Undo2, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { TMDBMovie, TMDBSeries, getPosterUrl } from "@/lib/tmdb";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { selectOnboardingDeck } from "@/lib/onboarding-content";
import { contentKey, genreName, normalizeGenreIds, type OnboardingChoice } from "@/lib/user-preferences";

export type OnboardingVerdict = "like" | "dislike" | "skip";

interface ContentSelectionProps {
  phase: number;
  /** Keys of titles already shown in earlier rounds. */
  seen: ReadonlySet<string>;
  onChoice: (content: OnboardingChoice, verdict: OnboardingVerdict) => void;
  onUndo: (content: OnboardingChoice) => void;
  onPhaseComplete: (shown: string[]) => void;
  onChooseManually: () => void;
}

type ContentItem = (TMDBMovie & { type: "movie" }) | (TMDBSeries & { type: "tv" });

const CARD_SIZE = "h-[min(400px,46vh)] min-h-[260px] aspect-[2/3] max-w-full rounded-lg";
const TRANSITION_MS = 250;

const ANIMATIONS = [
  "animate-in fade-in slide-in-from-bottom-8 zoom-in-95 duration-500",
  "animate-in fade-in slide-in-from-left-8 zoom-in-95 duration-500",
  "animate-in fade-in slide-in-from-right-8 zoom-in-95 duration-500",
  "animate-in fade-in slide-in-from-top-8 zoom-in-95 duration-500",
];

async function fetchOnboardingContent(phase: number, signal: AbortSignal): Promise<ContentItem[]> {
  const response = await fetch(`/api/onboarding/content?phase=${phase}`, { signal });
  if (!response.ok) throw new Error("Failed to load onboarding content");
  const data = await response.json();
  if (!Array.isArray(data?.results) || data.results.length === 0) {
    throw new Error("No onboarding content available");
  }
  return data.results;
}

function toChoice(item: ContentItem): OnboardingChoice {
  return { id: item.id, type: item.type, genreIds: item.genre_ids ?? [] };
}

/** Render with `key={phase}` so each round starts fresh. */
export default function ContentSelection({
  phase,
  seen,
  onChoice,
  onUndo,
  onPhaseComplete,
  onChooseManually,
}: ContentSelectionProps) {
  const { data, isPending, isFetching, isError, refetch } = useQuery({
    queryKey: ["onboarding-content", phase],
    queryFn: ({ signal }) => fetchOnboardingContent(phase, signal),
    staleTime: 1000 * 60 * 30,
    retry: 1,
  });

  const [deck, setDeck] = useState<ContentItem[] | null>(null);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isTransitioning, setIsTransitioning] = useState(false);
  const [failedImages, setFailedImages] = useState<Set<string>>(new Set());
  const lockedRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  if (deck === null && data) {
    setDeck(selectOnboardingDeck(data, seen));
  }

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  // Warm the next poster so the card doesn't flash empty.
  useEffect(() => {
    const next = deck?.[currentIndex + 1];
    if (next?.poster_path) {
      const img = new window.Image();
      img.src = getPosterUrl(next.poster_path, "w500");
    }
  }, [deck, currentIndex]);

  const choose = (verdict: OnboardingVerdict) => {
    if (!deck || lockedRef.current || currentIndex >= deck.length) return;
    lockedRef.current = true;
    onChoice(toChoice(deck[currentIndex]), verdict);

    if (currentIndex === deck.length - 1) {
      onPhaseComplete(deck.map(contentKey));
      return;
    }

    setCurrentIndex(currentIndex + 1);
    setIsTransitioning(true);
    timerRef.current = setTimeout(() => {
      lockedRef.current = false;
      setIsTransitioning(false);
    }, TRANSITION_MS);
  };

  const undo = () => {
    if (!deck || lockedRef.current || currentIndex === 0) return;
    onUndo(toChoice(deck[currentIndex - 1]));
    setCurrentIndex(currentIndex - 1);
  };

  const chooseRef = useRef(choose);
  useEffect(() => {
    chooseRef.current = choose;
  });

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.repeat || event.altKey || event.ctrlKey || event.metaKey) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest?.("input, textarea, select, [contenteditable='true']")) return;
      if (event.key === "ArrowRight") chooseRef.current("like");
      else if (event.key === "ArrowLeft") chooseRef.current("dislike");
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  if (isPending || (isError && isFetching)) {
    return (
      <div className="w-full flex flex-col items-center gap-6" aria-busy="true" aria-label="Loading titles">
        <Skeleton className={CARD_SIZE} />
        <div className="flex items-center gap-4">
          <Skeleton className="h-16 w-16 rounded-full" />
          <Skeleton className="h-8 w-24 rounded-md" />
          <Skeleton className="h-16 w-16 rounded-full" />
        </div>
      </div>
    );
  }

  if (!deck || deck.length === 0) {
    return (
      <div className="flex min-h-[260px] flex-col items-center justify-center gap-4 rounded-lg border border-dashed border-border p-6 text-center">
        <div className="space-y-1">
          <p className="font-medium">We couldn&apos;t load titles for this round</p>
          <p className="text-sm text-muted-foreground">Try again, or pick your favorite genres yourself.</p>
        </div>
        <div className="flex flex-col sm:flex-row gap-2">
          <Button
            variant="outline"
            className="cursor-pointer"
            onClick={() => {
              setDeck(null);
              void refetch();
            }}
          >
            Try again
          </Button>
          <Button variant="outline" className="cursor-pointer" onClick={onChooseManually}>
            Choose genres
          </Button>
        </div>
      </div>
    );
  }

  const currentItem = deck[currentIndex];
  const key = contentKey(currentItem);
  const title = currentItem.type === "movie" ? currentItem.title : currentItem.name;
  const releaseDate = currentItem.type === "movie" ? currentItem.release_date : currentItem.first_air_date;
  const year = releaseDate?.slice(0, 4);
  const genres = normalizeGenreIds(currentItem.genre_ids).map(genreName).filter(Boolean).slice(0, 3);
  const showImage = Boolean(currentItem.poster_path) && !failedImages.has(key);

  return (
    <div className="w-full space-y-5">
      <div className="flex justify-center">
        <div
          key={key}
          className={cn("relative overflow-hidden shadow-2xl group bg-muted", CARD_SIZE, ANIMATIONS[currentIndex % ANIMATIONS.length])}
        >
          {showImage ? (
            <Image
              src={getPosterUrl(currentItem.poster_path, "w500")}
              alt={title}
              fill
              className="object-cover transition-transform duration-700 group-hover:scale-105"
              sizes="300px"
              unoptimized
              onError={() => setFailedImages((prev) => new Set(prev).add(key))}
            />
          ) : (
            <div className="absolute inset-0 bg-gradient-to-br from-gray-700 to-gray-900 flex items-center justify-center">
              <span className="text-white/60">No Image</span>
            </div>
          )}

          <div className="absolute inset-0 bg-gradient-to-t from-black/95 via-black/40 to-transparent" />

          <div className="absolute bottom-0 left-0 right-0 p-5 space-y-1.5">
            <div className="flex items-center gap-2">
              <span className="px-2 py-0.5 rounded bg-[#0d9488] text-white text-xs font-medium">
                {currentItem.type === "movie" ? "Movie" : "TV Show"}
              </span>
              {year && <span className="text-sm text-white/80">{year}</span>}
              {currentItem.vote_average > 0 && (
                <span className="text-sm text-white/80">⭐ {currentItem.vote_average.toFixed(1)}</span>
              )}
            </div>
            <h3 className="text-xl font-bold text-white line-clamp-2" aria-live="polite">{title}</h3>
            {genres.length > 0 && <p className="text-xs text-white/70">{genres.join(" · ")}</p>}
            {currentItem.overview && (
              <p className="text-sm text-white/90 line-clamp-3">{currentItem.overview}</p>
            )}
          </div>
        </div>
      </div>

      <div className="flex items-center justify-center gap-4">
        <button
          type="button"
          onClick={() => choose("dislike")}
          disabled={isTransitioning}
          className="flex items-center justify-center cursor-pointer w-16 h-16 rounded-full bg-background border-2 border-border hover:border-destructive hover:bg-destructive/10 transition-all hover:scale-110 active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed"
          aria-label={`Not for me: ${title}`}
          title="Not for me"
        >
          <X className="h-6 w-6 text-destructive" />
        </button>

        <button
          type="button"
          onClick={() => choose("skip")}
          disabled={isTransitioning}
          className="px-3 py-2 text-sm text-muted-foreground hover:text-foreground transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
        >
          Haven&apos;t seen it
        </button>

        <button
          type="button"
          onClick={() => choose("like")}
          disabled={isTransitioning}
          className="flex items-center justify-center cursor-pointer w-16 h-16 rounded-full bg-gradient-to-r from-[#066f72] to-[#0d9488] hover:from-[#055a5d] hover:to-[#0a7a6e] transition-all hover:scale-110 active:scale-95 shadow-lg disabled:opacity-50 disabled:cursor-not-allowed"
          aria-label={`Like: ${title}`}
          title="Like"
        >
          <Heart className="h-6 w-6 text-white fill-white" />
        </button>
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-center gap-1.5" aria-hidden="true">
          {deck.map((item, index) => (
            <div
              key={contentKey(item)}
              className={cn(
                "h-1.5 rounded-full transition-all duration-300",
                index < currentIndex
                  ? "bg-[#0d9488]/60 w-4"
                  : index === currentIndex
                  ? "bg-gradient-to-r from-[#066f72] to-[#0d9488] w-7"
                  : "bg-muted w-2"
              )}
            />
          ))}
        </div>
        <div className="flex items-center justify-center gap-3 text-sm text-muted-foreground min-h-6">
          <span>
            {currentIndex + 1} of {deck.length}
          </span>
          {currentIndex > 0 && (
            <button
              type="button"
              onClick={undo}
              className="inline-flex items-center gap-1 hover:text-foreground transition-colors cursor-pointer"
            >
              <Undo2 className="h-3.5 w-3.5" />
              Undo
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

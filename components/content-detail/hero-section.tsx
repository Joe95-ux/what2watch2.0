"use client";

import { useState, useEffect, useCallback, useMemo, type ReactNode } from "react";
import Image from "next/image";
import { Play, Clapperboard, Images, Star, Plus, Check, ChevronUp, ChevronDown, HelpCircle } from "lucide-react";
import { IoBookmarkSharp } from "react-icons/io5";
import {
  TMDBMovie,
  TMDBSeries,
  TMDBVideo,
  getPosterUrl,
  getBackdropUrl,
} from "@/lib/tmdb";
import { Button } from "@/components/ui/button";
import { useToggleWatchlist } from "@/hooks/use-watchlist";
import { useIMDBRating, useOMDBData } from "@/hooks/use-content-details";
import { IMDBBadge } from "@/components/ui/imdb-badge";
import { cn } from "@/lib/utils";
import TrailerModal from "@/components/browse/trailer-modal";
import LogToDiaryDropdown from "@/components/browse/log-to-diary-dropdown";
import MediaModal from "./media-modal";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { JustWatchAvailabilityResponse } from "@/lib/justwatch";
import { useUser } from "@clerk/nextjs";
import { useClerk } from "@clerk/nextjs";
import { toast } from "sonner";
import { MovieChatSheet } from "./movie-chat-sheet";
import { mergeMovieChatPersist, readMovieChatPersist } from "@/lib/movie-chat-persist";
import { useWatchingMutation } from "@/hooks/use-watching";
import type { WatchingTitlePresenceResponse } from "@/lib/watching-types";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { useCurrentUser } from "@/hooks/use-current-user";
import { useTitleArtwork } from "@/hooks/use-title-artwork";
import { canCustomizeTitleArtwork } from "@/lib/title-artwork";
import { TitleArtworkPicker } from "./title-artwork-picker";

interface DetailsType {
  release_date?: string;
  first_air_date?: string;
  runtime?: number;
  episode_run_time?: number[];
  genres?: Array<{ id: number; name: string }>;
  imdb_id?: string;
  images?: {
    backdrops?: Array<{ file_path: string }>;
    posters?: Array<{ file_path: string }>;
    stills?: Array<{ file_path: string }>;
  };
  belongs_to_collection?: {
    id: number;
    name: string;
    poster_path: string | null;
    backdrop_path: string | null;
  } | null;
}

interface HeroSectionProps {
  item: TMDBMovie | TMDBSeries;
  type: "movie" | "tv";
  details: DetailsType | null;
  trailer: TMDBVideo | null;
  videosData: { id: number; results: TMDBVideo[] } | null;
  watchAvailability?: JustWatchAvailabilityResponse | null;
  onCollectionClick?: () => void;
  /** Shared with discussions tab — one query + one Pusher subscription per title page. */
  titleWatchingData?: WatchingTitlePresenceResponse;
  /** TV season/episode scope for watcher counts and starting a session. */
  watchingTitleScope?: {
    seasonNumber?: number | null;
    episodeNumber?: number | null;
  };
}

export default function HeroSection({
  item,
  type,
  details,
  trailer,
  videosData,
  watchAvailability,
  onCollectionClick,
  titleWatchingData,
  watchingTitleScope,
}: HeroSectionProps) {
  const [isTrailerOpen, setIsTrailerOpen] = useState(false);
  const [initialVideoId, setInitialVideoId] = useState<string | null>(null);
  const [isChatOpen, setIsChatOpen] = useState(false);

  useEffect(() => {
    const p = readMovieChatPersist(item.id, type);
    setIsChatOpen(p?.sheetOpen === true);
  }, [item.id, type]);

  const handleChatOpenChange = useCallback((open: boolean) => {
    setIsChatOpen(open);
    mergeMovieChatPersist(item.id, type, { sheetOpen: open });
  }, [item.id, type]);
  const [isPhotosModalOpen, setIsPhotosModalOpen] = useState(false);
  const [trailerDuration, setTrailerDuration] = useState<number | null>(null);
  const toggleWatchlist = useToggleWatchlist();
  const { isSignedIn } = useUser();
  const { openSignIn } = useClerk();

  const promptSignIn = useCallback(
    (message?: string) => {
      toast.info(message ?? "Please sign in to perform this action.");
      if (openSignIn) {
        openSignIn({
          afterSignInUrl: typeof window !== "undefined" ? window.location.href : undefined,
        });
      }
    },
    [openSignIn]
  );

  const handleWatchlistToggle = useCallback(async () => {
    if (!isSignedIn) {
      promptSignIn("Sign in to manage your watchlist.");
      return;
    }
    await toggleWatchlist.toggle(item, type);
  }, [isSignedIn, promptSignIn, toggleWatchlist, item, type]);

  const title = type === "movie" ? (item as TMDBMovie).title : (item as TMDBSeries).name;
  const { data: currentUser } = useCurrentUser();
  const canEditArtwork = canCustomizeTitleArtwork(currentUser);
  const { data: savedArtwork, saveArtwork, isSaving } = useTitleArtwork(item.id, type, canEditArtwork);
  const defaultPosterPath = item.poster_path || item.backdrop_path;
  const defaultBackdropPath = item.backdrop_path || item.poster_path;
  const posterPath = savedArtwork?.posterPath || defaultPosterPath;
  const backdropPath = savedArtwork?.backdropPath || defaultBackdropPath;
  const posterChoices = (details?.images?.posters ?? [])
    .map((image) => image.file_path)
    .filter(Boolean);
  const backdropChoices = (details?.images?.backdrops ?? [])
    .map((image) => image.file_path)
    .filter(Boolean);

  const savePoster = async (path: string | null) => {
    try {
      await saveArtwork({ posterPath: path });
    } catch {
      toast.error("Could not save poster");
    }
  };

  const saveBackdrop = async (path: string | null) => {
    try {
      await saveArtwork({ backdropPath: path });
    } catch {
      toast.error("Could not save backdrop");
    }
  };

  const videoCount = videosData?.results?.length ?? 0;
  const photoCount =
    (details?.images?.backdrops?.length ?? 0) +
    (details?.images?.posters?.length ?? 0) +
    (details?.images?.stills?.length ?? 0);

  // Fetch IMDb rating (with TMDB fallback)
  const imdbId = details?.imdb_id || null;
  const tmdbRating = item.vote_average > 0 ? item.vote_average : null;
  const { data: ratingData } = useIMDBRating(imdbId, tmdbRating, item.vote_count);
  const { data: omdbData } = useOMDBData(imdbId);

  const displayRating = ratingData?.rating ?? null;
  const ratingSource = ratingData?.source ?? null;
  const imdbVotes = ratingData?.votes || omdbData?.imdbVotes || null;

  // JustWatch streaming chart rank for hero (user can switch 1d / 7d / 30d)
  const [jwRankWindow, setJwRankWindow] = useState<"1d" | "7d" | "30d">("7d");
  const jwRanks = watchAvailability?.ranks;
  const jwPrimaryRankRaw = jwRanks?.[jwRankWindow] ?? jwRanks?.["7d"] ?? jwRanks?.["30d"] ?? jwRanks?.["1d"];
  const jwPrimaryRank =
    jwPrimaryRankRaw != null &&
    typeof jwPrimaryRankRaw.rank === "number" &&
    Number.isFinite(jwPrimaryRankRaw.rank)
      ? {
          rank: jwPrimaryRankRaw.rank,
          delta: typeof jwPrimaryRankRaw.delta === "number" && Number.isFinite(jwPrimaryRankRaw.delta) ? jwPrimaryRankRaw.delta : 0,
        }
      : null;
  const jwRankUrl = watchAvailability?.fullPath
    ? `https://www.justwatch.com${watchAvailability.fullPath}`
    : null;
  const rankWindowLabels: Record<"1d" | "7d" | "30d", string> = { "1d": "24h", "7d": "7d", "30d": "30d" };

  const formatRuntime = (minutes: number | number[] | undefined, isTV: boolean = false): string | null => {
    if (!minutes) return null;
    if (Array.isArray(minutes)) {
      // For TV shows, calculate average of episode runtimes
      if (isTV && minutes.length > 0) {
        const average = Math.round(minutes.reduce((sum, val) => sum + val, 0) / minutes.length);
        const hours = Math.floor(average / 60);
        const mins = average % 60;
        return hours > 0 ? `${hours}h ${mins}m` : `${mins}m`;
      }
      // For movies or single value, use first value
      if (minutes.length > 0) {
        const hours = Math.floor(minutes[0] / 60);
        const mins = minutes[0] % 60;
        return hours > 0 ? `${hours}h ${mins}m` : `${mins}m`;
      }
      return null;
    }
    const hours = Math.floor(minutes / 60);
    const mins = minutes % 60;
    return hours > 0 ? `${hours}h ${mins}m` : `${mins}m`;
  };

  const formatYear = (date: string | undefined): string | null => {
    if (!date) return null;
    const parsed = new Date(date);
    if (Number.isNaN(parsed.getTime())) return null;
    return String(parsed.getFullYear());
  };

  const releaseYear =
    type === "movie"
      ? formatYear(details?.release_date)
      : formatYear(details?.first_air_date);

  const releaseDateFormatted =
    type === "movie"
      ? details?.release_date
        ? new Date(details.release_date).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" })
        : null
      : details?.first_air_date
      ? new Date(details.first_air_date).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" })
      : null;

  const runtimeText =
    type === "movie"
      ? formatRuntime(details?.runtime, false)
      : formatRuntime(details?.episode_run_time, true);

  const rated = type === "movie" ? (omdbData?.rated || null) : null;

  // Fetch trailer duration from YouTube if available
  useEffect(() => {
    if (!trailer?.key) {
      setTrailerDuration(null);
      return;
    }

    // First check if TMDB provides runtime
    if (trailer.runtime && typeof trailer.runtime === 'number' && trailer.runtime > 0) {
      setTrailerDuration(trailer.runtime);
      return;
    }

    // If not, try to fetch from YouTube API
    const fetchTrailerDuration = async () => {
      try {
        const url = `/api/youtube/duration?videoId=${trailer.key}`;
        const response = await fetch(url);
        
        if (response.ok) {
          const data = await response.json();
          
          if (data.duration && data.duration > 0) {
            setTrailerDuration(data.duration);
          } else {
            setTrailerDuration(null);
          }
        } else {
          setTrailerDuration(null);
        }
      } catch (error) {
        setTrailerDuration(null);
      }
    };

    fetchTrailerDuration();
  }, [trailer?.key, trailer?.runtime]);

  // Format trailer duration for display (in seconds)
  const formatTrailerDuration = (seconds: number) => {
    if (!seconds || seconds <= 0) return null;
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}:${secs.toString().padStart(2, "0")}`;
  };

  const trailerDurationText = trailerDuration ? formatTrailerDuration(trailerDuration) : null;
  const watchingMutation = useWatchingMutation();

  const handleWatchingToo = useCallback(async () => {
    if (!isSignedIn) {
      promptSignIn("Sign in to share what you're watching.");
      return;
    }
    try {
      await watchingMutation.mutateAsync({
        action: "start",
        tmdbId: item.id,
        mediaType: type,
        title,
        posterPath: item.poster_path || null,
        backdropPath: item.backdrop_path || null,
        ...(type === "tv" &&
          watchingTitleScope?.seasonNumber != null &&
          watchingTitleScope.seasonNumber > 0 && {
            seasonNumber: watchingTitleScope.seasonNumber,
            episodeNumber:
              watchingTitleScope.episodeNumber != null && watchingTitleScope.episodeNumber > 0
                ? watchingTitleScope.episodeNumber
                : null,
          }),
      });
      toast.success("You are now marked as watching this.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Unable to start watching session");
    }
  }, [
    isSignedIn,
    promptSignIn,
    watchingMutation,
    item.id,
    item.poster_path,
    item.backdrop_path,
    type,
    title,
    watchingTitleScope,
  ]);

  const watchingScopeLabel = useMemo(() => {
    if (type !== "tv" || !watchingTitleScope?.seasonNumber) return "";
    const season = String(watchingTitleScope.seasonNumber).padStart(2, "0");
    if (watchingTitleScope.episodeNumber != null && watchingTitleScope.episodeNumber > 0) {
      const episode = String(watchingTitleScope.episodeNumber).padStart(2, "0");
      return ` · S${season}E${episode}`;
    }
    return ` · Season ${watchingTitleScope.seasonNumber}`;
  }, [type, watchingTitleScope]);

  const videoStatLabel = formatStatLabel(videoCount, "Videos");
  const photoStatLabel = formatStatLabel(photoCount, "Photos");

  const photoItems =
    [
      ...(details?.images?.backdrops ?? []),
      ...(details?.images?.posters ?? []),
      ...(details?.images?.stills ?? []),
    ].filter((img) => !!img?.file_path) ?? [];

  const photoMediaItems = photoItems.map((photo) => ({
    type: "image" as const,
    data: { file_path: photo.file_path },
  }));

  const handleOpenTrailerModal = (preferredVideoId?: string | null) => {
    setInitialVideoId(preferredVideoId ?? null);
    setIsTrailerOpen(true);
  };

  const handleCloseTrailerModal = () => {
    setIsTrailerOpen(false);
    setInitialVideoId(null);
  };

  return (
    <section className="-mt-[65px] pt-16 sm:pt-20 pb-0 bg-background">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-4">
        <div className="flex flex-col gap-4">
          <div className="mt-[14px] flex flex-col gap-3 md:mt-0 md:flex-row md:items-start md:justify-between">
            {titleWatchingData && titleWatchingData.watcherCount > 0 ? (
              <div className="w-full max-w-[400px]">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="flex -space-x-2">
                      {titleWatchingData.watchers.slice(0, 6).map((watcher) => {
                        const label = watcher.user.displayName || watcher.user.username || "U";
                        return (
                          <Avatar key={watcher.sessionId} className="h-7 w-7 border border-background">
                            <AvatarImage src={watcher.user.avatarUrl ?? undefined} alt={label} />
                            <AvatarFallback className="text-[10px]">{label[0]}</AvatarFallback>
                          </Avatar>
                        );
                      })}
                    </div>
                    <p className="truncate text-xs text-muted-foreground">
                      {titleWatchingData.watcherCount}{" "}
                      {titleWatchingData.watcherCount === 1 ? "person" : "people"} watching
                      {watchingScopeLabel}
                    </p>
                  </div>
                  {titleWatchingData.isCurrentUserWatching ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-1 text-[10px] font-medium uppercase tracking-wide text-emerald-600 dark:text-emerald-400">
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                      Watching now
                    </span>
                  ) : (
                    <Button
                      size="sm"
                      className="h-9 shrink-0 cursor-pointer rounded-[20px] border border-primary/30 bg-primary/15 px-4 text-[14px] text-primary hover:bg-primary/20 whitespace-nowrap dark:border-primary/35 dark:bg-primary/20 dark:text-primary-foreground"
                      disabled={watchingMutation.isPending}
                      onClick={handleWatchingToo}
                    >
                      I&apos;m watching too
                    </Button>
                  )}
                </div>
              </div>
            ) : null}

            <div className="ml-auto flex items-center gap-3">
              <Button
                variant="outline"
                size="sm"
                className="h-9 inline-flex items-center gap-2 rounded-[25px] cursor-pointer border-none bg-muted hover:bg-muted/90"
                onClick={() => {
                  if (!isSignedIn) {
                    toast.info("Sign in to chat about movies.");
                    if (openSignIn) {
                      openSignIn({
                        afterSignInUrl: typeof window !== "undefined" ? window.location.href : undefined,
                      });
                    }
                    return;
                  }
                  handleChatOpenChange(true);
                }}
              >
                <HelpCircle className="h-4 w-4" />
                Ask Us
              </Button>
              <LogToDiaryDropdown
                item={item}
                type={type}
                trigger={
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-9 inline-flex items-center gap-2 rounded-[25px] cursor-pointer border-none bg-muted hover:bg-muted/90"
                    onClick={(e) => {
                      if (!isSignedIn) {
                        e.preventDefault();
                        e.stopPropagation();
                        toast.info("Sign in to log films to your diary.");
                        if (openSignIn) {
                          openSignIn({
                            afterSignInUrl: typeof window !== "undefined" ? window.location.href : undefined,
                          });
                        }
                      }
                    }}
                  >
                    <Clapperboard className="h-4 w-4" />
                    {type === "movie" ? "Log movie" : "Log TV show"}
                  </Button>
                }
              />
            </div>
          </div>

          <div className="flex flex-col sm:flex-row justify-start sm:justify-between sm:items-end gap-3">
            {/* Title Section - Flex Column */}
            <div className="flex flex-col gap-2">
              <h1 className="text-[1.3rem] sm:text-3xl font-semibold text-foreground">{title}</h1>
              {/* Release Date . Rated . Runtime */}
              <div className="flex items-center gap-2 text-sm text-muted-foreground flex-wrap">
                {releaseDateFormatted && <span>{releaseDateFormatted}</span>}
                {rated && (
                  <>
                    {releaseDateFormatted && <span>•</span>}
                    <span>Rated {rated}</span>
                  </>
                )}
                {runtimeText && (
                  <>
                    {(releaseDateFormatted || rated) && <span>•</span>}
                    <span>{runtimeText}</span>
                  </>
                )}
              </div>
            </div>
            {/* Ratings Section - Only visible on sm and up */}
            <div className="hidden sm:flex items-center gap-4">
              {jwPrimaryRank != null && (
                <div className="flex flex-col items-end gap-1">
                  <span className="text-xs text-muted-foreground uppercase">JustWatch Rank</span>
                  <div className="flex items-center gap-2">
                    {jwRankUrl ? (
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <a
                            href={jwRankUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 text-foreground hover:opacity-90 transition-opacity"
                          >
                            <Image
                              src="/jw-icon.png"
                              alt="JustWatch"
                              width={20}
                              height={20}
                              className="object-contain"
                              unoptimized
                            />
                            <span className="font-semibold text-jw-gold">#{jwPrimaryRank.rank}</span>
                            {jwPrimaryRank.delta !== 0 && (
                              <span
                                className={cn(
                                  "inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-xs font-medium",
                                  jwPrimaryRank.delta > 0
                                    ? "bg-green-600 text-white"
                                    : "bg-red-600 text-white"
                                )}
                              >
                                {jwPrimaryRank.delta > 0 ? (
                                  <ChevronUp className="h-3.5 w-3.5" />
                                ) : (
                                  <ChevronDown className="h-3.5 w-3.5" />
                                )}
                                {Math.abs(jwPrimaryRank.delta)}
                              </span>
                            )}
                          </a>
                        </TooltipTrigger>
                        <TooltipContent>JustWatch streaming charts</TooltipContent>
                      </Tooltip>
                    ) : (
                      <span className="inline-flex items-center gap-1.5">
                        <Image
                          src="/jw-icon.png"
                          alt="JustWatch"
                          width={20}
                          height={20}
                          className="object-contain"
                          unoptimized
                        />
                        <span className="font-semibold text-jw-gold">#{jwPrimaryRank.rank}</span>
                        {jwPrimaryRank.delta !== 0 && (
                          <span
                            className={cn(
                              "inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-xs font-medium",
                              jwPrimaryRank.delta > 0
                                ? "bg-green-600 text-white"
                                : "bg-red-600 text-white"
                            )}
                          >
                            {jwPrimaryRank.delta > 0 ? (
                              <ChevronUp className="h-3.5 w-3.5" />
                            ) : (
                              <ChevronDown className="h-3.5 w-3.5" />
                            )}
                            {Math.abs(jwPrimaryRank.delta)}
                          </span>
                        )}
                      </span>
                    )}
                    <span className="flex items-center gap-0.5 text-xs text-muted-foreground">
                      {(["1d", "7d", "30d"] as const).map((w) => (
                        <button
                          key={w}
                          type="button"
                          onClick={() => setJwRankWindow(w)}
                          className={cn(
                            "px-1.5 py-0.5 rounded cursor-pointer",
                            jwRankWindow === w ? "bg-muted font-medium text-foreground" : "hover:text-foreground"
                          )}
                        >
                          {rankWindowLabels[w]}
                        </button>
                      ))}
                    </span>
                  </div>
                </div>
              )}
              {displayRating && displayRating > 0 && (
                <div className="flex flex-col items-end gap-1">
                  <span className="text-xs text-muted-foreground uppercase">
                    {ratingSource === "imdb" ? "IMDB Rating" : "TMDB Rating"}
                  </span>
                  <div className="flex items-center gap-2 text-foreground">
                    {ratingSource === "imdb" ? (
                      <IMDBBadge size={24} />
                    ) : (
                      <Star className="h-4 w-4 text-yellow-400 fill-yellow-400" />
                    )}
                    <span className="font-semibold">{displayRating.toFixed(1)}</span>
                    {ratingSource === "imdb" && imdbVotes && (
                      <span className="text-xs text-muted-foreground">
                        ({imdbVotes >= 1000 ? `${(imdbVotes / 1000).toFixed(1)}k` : imdbVotes.toLocaleString()})
                      </span>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 lg:grid-cols-[260px_minmax(0,1fr)_200px]">
          {/* Poster Column */}
          <div className="group relative hidden lg:block rounded-lg rounded-tl-none bg-muted/20 overflow-hidden aspect-[2/3] border border-white/10">
            {posterPath ? (
              <Image
                src={getPosterUrl(posterPath, "w500")}
                alt={title}
                fill
                className="object-cover"
                priority
                unoptimized
              />
            ) : (
              <div className="absolute inset-0 flex items-center justify-center text-muted-foreground">
                No Image
              </div>
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-black/50 via-black/10 to-transparent" />

            {/* Watchlist Icon - Top Left */}
            <div
              onClick={handleWatchlistToggle}
              role="button"
              tabIndex={0}
              aria-label={toggleWatchlist.isInWatchlist(item.id, type) ? "Remove from watchlist" : "Add to watchlist"}
              className="absolute -top-[14px] -left-[12px] z-10 flex items-center justify-center cursor-pointer"
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  handleWatchlistToggle();
                }
              }}
            >
              <div className="relative flex items-center justify-center">
                <IoBookmarkSharp
                  className={cn(
                    "w-16 h-21",
                    toggleWatchlist.isInWatchlist(item.id, type)
                      ? "text-[#E0B416] fill-[#E0B416]"
                      : "text-gray-900 fill-gray-900"
                  )}
                />
                {toggleWatchlist.isInWatchlist(item.id, type) ? (
                  <Check className="absolute top-6 size-6 text-black z-10" />
                ) : (
                  <Plus className="absolute top-6 size-6 text-white z-10" />
                )}
              </div>
            </div>
            {canEditArtwork ? (
              <TitleArtworkPicker
                kind="poster"
                paths={posterChoices}
                currentPath={posterPath}
                defaultPath={defaultPosterPath}
                disabled={isSaving}
                onSelect={savePoster}
              />
            ) : null}
          </div>

          {/* Banner Column */}
          <div className="group relative rounded-lg rounded-tl-none lg:rounded-tl-lg bg-muted/20 overflow-hidden min-h-[260px] md:min-h-[400px] lg:min-h-[260px] border border-white/10">
            {backdropPath ? (
              <Image
                src={getBackdropUrl(backdropPath, "w1280")}
                alt={`${title} backdrop`}
                fill
                className="object-cover"
                priority
                unoptimized
              />
            ) : (
              <div className="absolute inset-0 bg-muted" />
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-black via-black/80 to-transparent" />

            {/* Watchlist Icon - Top Left (Mobile only) */}
            <div
              onClick={handleWatchlistToggle}
              role="button"
              tabIndex={0}
              aria-label={toggleWatchlist.isInWatchlist(item.id, type) ? "Remove from watchlist" : "Add to watchlist"}
              className="absolute -top-[3px] -left-[9px] z-10 flex items-center justify-center cursor-pointer lg:hidden"
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  handleWatchlistToggle();
                }
              }}
            >
              <div className="relative flex items-center justify-center">
                <IoBookmarkSharp
                  className={cn(
                    "h-[44px] w-[44px]",
                    toggleWatchlist.isInWatchlist(item.id, type)
                        ? "text-[#E0B416] fill-[#E0B416]"
                      : "text-gray-900 fill-gray-900"
                  )}
                />
                {toggleWatchlist.isInWatchlist(item.id, type) ? (
                  <Check className="absolute top-[5px] size-6 text-black z-10" />
                ) : (
                  <Plus className="absolute top-[5px] size-6 text-white z-10" />
                )}
              </div>
            </div>


            <div className="absolute inset-x-0 bottom-0 h-[42%] bg-gradient-to-t from-black/95 via-black/70 to-transparent pointer-events-none sm:hidden" />
            <div className="absolute bottom-6 left-6 right-6">
              <div className="flex items-center gap-4">
                {posterPath && (
                  <div className="group relative w-20 sm:w-24 aspect-[2/3] rounded-xl overflow-hidden border border-white/20 lg:hidden">
                    <Image
                      src={getPosterUrl(posterPath, "w500")}
                      alt={title}
                      fill
                      className="object-cover"
                      sizes="96px"
                      unoptimized
                    />
                    {canEditArtwork ? (
                      <TitleArtworkPicker
                        kind="poster"
                        paths={posterChoices}
                        currentPath={posterPath}
                        defaultPath={defaultPosterPath}
                        disabled={isSaving}
                        onSelect={savePoster}
                        className="bottom-1 right-1 h-7 w-7"
                      />
                    ) : null}
                  </div>
                )}
                <div className="flex flex-col sm:flex-row sm:items-center gap-3 flex-1">
                  <button
                    onClick={() => trailer && handleOpenTrailerModal(trailer?.id)}
                    disabled={!trailer}
                    className={cn(
                      "flex items-center justify-center h-[3.25rem] w-[3.25rem] sm:h-16 sm:w-16 rounded-full border-2 border-white/60 bg-white/10 backdrop-blur hover:bg-white/20 transition cursor-pointer",
                      !trailer && "opacity-60 cursor-not-allowed"
                    )}
                    aria-label="Play trailer"
                  >
                    <Play className="h-5 w-5 sm:h-7 sm:w-7 text-white fill-white" />
                  </button>
                  {trailer && (
                    <div className="flex flex-col gap-1">
                      <p className="text-white/90 sm:text-white font-semibold text-lg">Play Trailer</p>
                      {trailerDurationText && (
                        <p className="text-white/80 text-sm">{trailerDurationText}</p>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {canEditArtwork ? (
              <TitleArtworkPicker
                kind="backdrop"
                paths={backdropChoices}
                currentPath={backdropPath}
                defaultPath={defaultBackdropPath}
                disabled={isSaving}
                onSelect={saveBackdrop}
                className="top-2 right-2"
              />
            ) : null}

            {/* Collection Button - Bottom Right */}
            {type === "movie" && details?.belongs_to_collection && (
              <div className="absolute bottom-0 right-0">
                <button
                  onClick={() => {
                    if (onCollectionClick) {
                      onCollectionClick();
                    }
                  }}
                  className="bg-muted/20 backdrop-blur-sm border-t border-l border-white/10 rounded-tl-lg px-4 py-2 text-[0.85rem] font-medium text-white hover:bg-muted/30 transition-colors cursor-pointer"
                >
                  <span className="hidden sm:inline">Part of {details.belongs_to_collection.name}</span>
                  <span className="sm:hidden">View Collection</span>
                </button>
              </div>
            )}
          </div>

          {/* Stats Column */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-1">
            <HeroStatCard
              icon={<Clapperboard className="h-6 w-6 text-primary" />}
              value={videoStatLabel}
              onClick={videoCount > 0 ? () => handleOpenTrailerModal(null) : undefined}
              disabled={videoCount === 0}
            />
            <HeroStatCard
              icon={<Images className="h-6 w-6 text-primary" />}
              value={photoStatLabel}
              onClick={photoMediaItems.length > 0 ? () => setIsPhotosModalOpen(true) : undefined}
              disabled={photoMediaItems.length === 0}
            />
          </div>
        </div>
      </div>

      <MovieChatSheet
        isOpen={isChatOpen}
        onOpenChange={handleChatOpenChange}
        tmdbId={item.id}
        mediaType={type}
        title={type === "movie" ? (item as TMDBMovie).title : (item as TMDBSeries).name}
      />

      {(trailer || videosData) && (
        <TrailerModal
          video={trailer}
          videos={videosData?.results || []}
          isOpen={isTrailerOpen}
          onClose={handleCloseTrailerModal}
          title={title}
          initialVideoId={initialVideoId ?? trailer?.id ?? null}
        />
      )}

      {photoMediaItems.length > 0 && (
        <MediaModal
          photoGroups={[
            { id: "backdrops", label: "Backdrops", items: details?.images?.backdrops ?? [] },
            { id: "posters", label: "Posters", items: details?.images?.posters ?? [] },
            { id: "stills", label: "Stills", items: details?.images?.stills ?? [] },
          ]}
          initialIndex={0}
          isOpen={isPhotosModalOpen}
          onClose={() => setIsPhotosModalOpen(false)}
          title={title}
        />
      )}
    </section>
  );
}

function formatStatLabel(count: number, label: string) {
  const value = count <= 0 ? "0" : count > 99 ? "99+" : String(count);
  return `${value} ${label}`;
}

function HeroStatCard({
  icon,
  value,
  onClick,
  disabled,
}: {
  icon: ReactNode;
  value: string;
  onClick?: () => void;
  disabled?: boolean;
}) {
  const content = (
    <>
      {icon}
      <p className="text-lg lg:text-xl font-semibold text-foreground">{value}</p>
    </>
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        disabled={disabled}
        className={cn(
          "rounded-lg border border-border bg-card/80 dark:bg-card/40 p-4 lg:p-6 flex flex-col items-center justify-center gap-3 text-center transition hover:bg-card dark:hover:bg-card/60 cursor-pointer",
          disabled && "opacity-50 cursor-not-allowed hover:bg-card/80 dark:hover:bg-card/40"
        )}
      >
        {content}
      </button>
    );
  }

  return (
    <div className="rounded-lg border border-border bg-card/80 dark:bg-card/40 p-4 lg:p-6 flex flex-col items-center justify-center gap-3 text-center">
      {content}
    </div>
  );
}


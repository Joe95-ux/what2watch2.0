"use client";

import { useState, useEffect, useRef, useMemo } from "react";
import { useSearchParams } from "next/navigation";
import { TMDBMovie, TMDBSeries, TMDBVideo } from "@/lib/tmdb";
import {
  useMovieDetails,
  useTVDetails,
  useContentVideos,
  useTVSeasons,
  useTVSeasonDetails,
  useRecommendedMovies,
  useRecommendedTV,
  useWatchProviders,
  useSeasonWatchProviders,
  useJustWatchCountries,
  useCollectionDetails,
} from "@/hooks/use-content-details";
import { useAddRecentlyViewed } from "@/hooks/use-recently-viewed";
import HeroSection from "./hero-section";
import StickyNav from "./sticky-nav";
import OverviewSection from "./overview-section";
import CastSection from "./cast-section";
import ReviewsSection from "./reviews-section";
import VideosSection from "./videos-section";
import PhotosSection from "./photos-section";
import MoreLikeThisSection from "./more-like-this-section";
import RecentlyViewedSection from "./recently-viewed-section";
import WatchBreakdownSection from "./watch-breakdown-section";
import ActionButtonsSection from "./action-buttons-section";
import EpisodeDetailModal from "./episode-detail-modal";
import CollectionSection from "./collection-section";
import SeenAllModal from "./seen-all-modal";
import WatchingDiscussionsSection from "./watching-discussions-section";
import { Skeleton } from "@/components/ui/skeleton";
import { useIsWatched } from "@/hooks/use-viewing-logs";
import { useWatchingDashboard, useWatchingForTitle } from "@/hooks/use-watching";
import { useWatchingSessionAutoFinish } from "@/hooks/use-watching-session-auto-finish";

interface ContentDetailPageProps {
  item: TMDBMovie | TMDBSeries;
  type: "movie" | "tv";
}

interface DetailsWithCredits {
  credits?: {
    cast?: Array<{
      id: number;
      name: string;
      character: string;
      profile_path: string | null;
      episode_count?: number; // For TV shows
    }>;
    crew?: Array<{
      id: number;
      name: string;
      job: string;
      department: string;
      profile_path: string | null;
    }>;
  };
  images?: {
    backdrops?: Array<{ file_path: string }>;
    posters?: Array<{ file_path: string }>;
    stills?: Array<{ file_path: string }>;
  };
}

export default function ContentDetailPage({ item, type }: ContentDetailPageProps) {
  const searchParams = useSearchParams();
  const [activeTab, setActiveTab] = useState("overview");
  const [isScrolled, setIsScrolled] = useState(false);
  const [selectedSeason, setSelectedSeason] = useState<number | null>(null);
  const [selectedEpisode, setSelectedEpisode] = useState<{
    id: number;
    name: string;
    overview: string;
    episode_number: number;
    season_number: number;
    air_date: string | null;
    still_path: string | null;
    runtime: number | null;
    vote_average: number;
    vote_count: number;
  } | null>(null);
  const [isEpisodeModalOpen, setIsEpisodeModalOpen] = useState(false);
  const [isCollectionSectionOpen, setIsCollectionSectionOpen] = useState(false);
  const [isSeenAllModalOpen, setIsSeenAllModalOpen] = useState(false);
  const [watchCountry, setWatchCountry] = useState("US");
  const [secondaryReady, setSecondaryReady] = useState(false);
  const heroRef = useRef<HTMLDivElement>(null);
  const recentViewKeyRef = useRef<string | null>(null);

  // Fetch details
  const { data: movieDetails, isLoading: isLoadingMovie } = useMovieDetails(
    type === "movie" ? item.id : null
  );
  const { data: tvDetails, isLoading: isLoadingTV } = useTVDetails(
    type === "tv" ? item.id : null
  );
  const { data: videosData } = useContentVideos(type, item.id);
  const { data: seasonsData } = useTVSeasons(type === "tv" ? item.id : null);
  const { data: seasonDetails, isLoading: isLoadingSeasonDetails } = useTVSeasonDetails(
    type === "tv" ? item.id : null,
    selectedSeason
  );
  const { data: recommendedMovies, isLoading: isLoadingRecommendedMovies } = useRecommendedMovies(
    secondaryReady && type === "movie" ? item.id : null
  );
  const { data: recommendedTV, isLoading: isLoadingRecommendedTV } = useRecommendedTV(
    secondaryReady && type === "tv" ? item.id : null
  );
  const {
    data: watchAvailability,
    isLoading: isLoadingWatchAvailability,
  } = useWatchProviders(type, item.id, watchCountry);
  const watchTabActive = activeTab === "watch";
  const { data: seasonAvailability, isLoading: isLoadingSeasonAvailability } = useSeasonWatchProviders(
    type === "tv" && watchTabActive ? item.id : null,
    type === "tv" && watchTabActive ? selectedSeason : null,
    watchCountry
  );
  const { data: justwatchCountries = [] } = useJustWatchCountries(watchTabActive);
  const watchingTitleScope = useMemo(() => {
    if (type !== "tv") return undefined;
    if (selectedEpisode) {
      return {
        seasonNumber: selectedEpisode.season_number,
        episodeNumber: selectedEpisode.episode_number,
      };
    }
    if (selectedSeason != null) {
      return { seasonNumber: selectedSeason, episodeNumber: null };
    }
    return undefined;
  }, [type, selectedEpisode, selectedSeason]);

  const { data: watchingTitleData, isLoading: isWatchingTitleLoading } = useWatchingForTitle(
    item.id,
    type,
    true,
    watchingTitleScope
  );
  const { data: watchingDashboard } = useWatchingDashboard(secondaryReady);
  const currentSessionForTitle = useMemo(() => {
    const session = watchingDashboard?.currentSession;
    if (!session) return null;
    if (session.tmdbId !== item.id || session.mediaType !== type) return null;
    if (type === "tv") {
      const scopeSeason = watchingTitleScope?.seasonNumber ?? null;
      const scopeEpisode = watchingTitleScope?.episodeNumber ?? null;
      if (scopeSeason != null && (session.seasonNumber ?? null) !== scopeSeason) return null;
      if (scopeEpisode != null && (session.episodeNumber ?? null) !== scopeEpisode) return null;
    }
    return session;
  }, [watchingDashboard?.currentSession, item.id, type, watchingTitleScope]);
  useWatchingSessionAutoFinish(currentSessionForTitle);

  // Get collection ID from movie details
  const collectionId = type === "movie" && movieDetails?.belongs_to_collection?.id 
    ? movieDetails.belongs_to_collection.id 
    : null;
  
  // Fetch collection details when section is open
  const { data: collectionData, isLoading: isLoadingCollection } = useCollectionDetails(
    isCollectionSectionOpen ? collectionId : null
  );

  // Track recently viewed
  const addRecentlyViewed = useAddRecentlyViewed();

  const details = type === "movie" ? movieDetails : tvDetails;
  const isLoading = type === "movie" ? isLoadingMovie : isLoadingTV;

  // Find trailer
  const trailer = videosData?.results?.find(
    (v: TMDBVideo) => v.type === "Trailer" && v.site === "YouTube"
  ) || null;

  // Track scroll for sticky nav
  useEffect(() => {
    const handleScroll = () => {
      const next = window.scrollY > 100;
      setIsScrolled((prev) => (prev === next ? prev : next));
    };
    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  useEffect(() => {
    if (secondaryReady) return;
    let timeoutId = 0;
    let idleId = 0;
    const enable = () => setSecondaryReady(true);
    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (typeof win.requestIdleCallback === "function") {
      idleId = win.requestIdleCallback(enable, { timeout: 1200 });
    } else {
      timeoutId = window.setTimeout(enable, 400);
    }
    return () => {
      if (idleId && typeof win.cancelIdleCallback === "function") win.cancelIdleCallback(idleId);
      if (timeoutId) window.clearTimeout(timeoutId);
    };
  }, [secondaryReady]);

  useEffect(() => {
    const tab = searchParams.get("tab");
    if (tab === "discussions") {
      setActiveTab("discussions");
    }
  }, [searchParams]);

  // Auto-select first season for TV
  useEffect(() => {
    if (type === "tv" && seasonsData && seasonsData.seasons.length > 0 && selectedSeason === null) {
      const firstRegularSeason = seasonsData.seasons.find((s) => s.season_number > 0);
      if (firstRegularSeason) {
        setSelectedSeason(firstRegularSeason.season_number);
      }
    }
  }, [type, seasonsData, selectedSeason]);

  // Track recently viewed after the first paint so it does not compete with details/providers.
  useEffect(() => {
    const key = `${type}:${item.id}`;
    if (recentViewKeyRef.current === key) return;
    let cancelled = false;
    const timeoutId = window.setTimeout(() => {
      if (cancelled || recentViewKeyRef.current === key) return;
      recentViewKeyRef.current = key;
      const title = type === "movie" ? (item as TMDBMovie).title : (item as TMDBSeries).name;
      addRecentlyViewed.mutate({
        tmdbId: item.id,
        mediaType: type,
        title: title,
        posterPath: item.poster_path || null,
        backdropPath: item.backdrop_path || null,
        releaseDate: "release_date" in item ? item.release_date || null : null,
        firstAirDate: "first_air_date" in item ? item.first_air_date || null : null,
      });
    }, 800);
    return () => {
      cancelled = true;
      window.clearTimeout(timeoutId);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item.id, type]);


  // Get cast and crew from details (with type assertion for credits)
  const detailsWithExtras = details as DetailsWithCredits | null;
  const cast = detailsWithExtras?.credits?.cast || [];
  const crew = detailsWithExtras?.credits?.crew || [];

  // Get images from details (with type assertion for images)
  const images = detailsWithExtras?.images;
  const backdrops = images?.backdrops || [];
  const posters = images?.posters || [];
  const stills = images?.stills || [];

  // Get recommended content
  const moreLikeThisItems = type === "movie"
    ? (recommendedMovies?.results || [])
    : (recommendedTV?.results || []);

  if (isLoading) {
    return (
      <div className="min-h-screen bg-background">
        {/* Hero Section Skeleton */}
        <div className="-mt-[65px] pt-16 sm:pt-20 pb-0 bg-background">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-4">
            <div className="flex flex-col gap-4">
              <div className="flex items-center justify-end gap-3 mt-[14px] md:mt-0">
                <Skeleton className="h-9 w-24 rounded-[25px]" />
                <Skeleton className="h-9 w-32 rounded-[25px]" />
              </div>
              <div className="flex flex-col sm:flex-row justify-start sm:justify-between sm:items-end gap-3">
                <Skeleton className="h-8 w-64" />
                <div className="flex items-center gap-4">
                  <Skeleton className="h-5 w-16" />
                  <Skeleton className="h-5 w-20" />
                  <Skeleton className="h-5 w-24" />
                </div>
              </div>
            </div>
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-[260px_minmax(0,1fr)_200px] lg:items-stretch">
              {/* Poster skeleton sets the row height on large screens */}
              <div className="hidden lg:block">
                <Skeleton className="aspect-[2/3] w-full rounded-lg" />
              </div>
              {/* Banner fills that row. Fixed min-heights are only for stacked layouts, where the poster is hidden. */}
              <div className="relative min-h-[260px] overflow-hidden rounded-lg md:min-h-[400px] lg:h-full lg:min-h-0">
                <Skeleton className="absolute inset-0 size-full rounded-lg" />
              </div>
              <div className="grid grid-cols-2 gap-3 lg:h-full lg:grid-cols-1 lg:grid-rows-2">
                <Skeleton className="h-24 rounded-lg lg:h-auto lg:min-h-0" />
                <Skeleton className="h-24 rounded-lg lg:h-auto lg:min-h-0" />
              </div>
            </div>
          </div>
        </div>

        {/* Action Buttons Section Skeleton */}
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex flex-wrap items-center justify-start gap-4 py-4 border-b border-border">
            <div className="flex items-center h-10 rounded-lg overflow-hidden bg-muted/60 flex-shrink-0">
              <Skeleton className="h-10 w-10 rounded-none" />
              <Skeleton className="h-5 w-28 mx-3" />
            </div>
            <div className="flex items-center gap-2 flex-shrink-0 ml-auto">
              <Skeleton className="h-9 w-24 rounded-[25px]" />
              <Skeleton className="h-9 w-20 rounded-[25px]" />
              <Skeleton className="h-9 w-20 rounded-[25px]" />
              <Skeleton className="h-9 w-20 rounded-[25px]" />
              <Skeleton className="h-9 w-24 rounded-[25px]" />
            </div>
          </div>
        </div>

        {/* Sticky Nav Skeleton */}
        <div className="sticky top-[65px] z-40 bg-background/95 backdrop-blur-sm border-b border-border">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="flex items-center gap-4 overflow-x-auto py-2">
              <Skeleton className="h-6 w-16 rounded-md" />
              <Skeleton className="h-6 w-16 rounded-md" />
              <Skeleton className="h-6 w-16 rounded-md" />
              <Skeleton className="h-6 w-16 rounded-md" />
              <Skeleton className="h-6 w-16 rounded-md" />
            </div>
          </div>
        </div>

        {/* Content Sections Skeleton - matches Overview: Storyline + Movie/TV Details table + sidebar */}
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10">
            <div className="lg:col-span-8 space-y-6">
              {/* Storyline Skeleton */}
              <div>
                <Skeleton className="h-7 w-32 mb-4" />
                <Skeleton className="h-4 w-full mb-2" />
                <Skeleton className="h-4 w-full mb-2" />
                <Skeleton className="h-4 w-3/4 mb-2" />
                <Skeleton className="h-4 w-1/2" />
              </div>
              {/* Movie/TV Details title + table (divide-y, no card) */}
              <div>
                <Skeleton className="h-7 w-40 mb-4" />
                <div className="divide-y divide-border">
                  {Array.from({ length: 7 }).map((_, i) => (
                    <div key={i} className="flex items-center justify-between gap-4 px-4 py-3">
                      <Skeleton className="h-4 w-28" />
                      <Skeleton className="h-4 w-36" />
                    </div>
                  ))}
                </div>
                <div className="px-4 py-3">
                  <Skeleton className="h-8 w-24" />
                </div>
              </div>
            </div>
            <div className="lg:col-span-4 space-y-6">
              <div className="space-y-3">
                <Skeleton className="h-6 w-40" />
                <div className="space-y-2">
                  {Array.from({ length: 3 }).map((_, i) => (
                    <div key={`right-editorial-skeleton-${i}`} className="relative flex rounded-lg border border-border overflow-hidden">
                      <div className="flex-1 min-w-0 flex flex-col p-3 gap-2">
                        <Skeleton className="h-4 w-4/5" />
                        <Skeleton className="h-3 w-3/5" />
                      </div>
                      <div className="w-16 sm:w-20 aspect-[3/4] flex-shrink-0">
                        <Skeleton className="h-full w-full rounded-r-lg" />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
              <div className="space-y-3">
                <Skeleton className="h-9 w-32 rounded-[20px]" />
                <Skeleton className="h-6 w-44" />
                <div className="space-y-2">
                  {Array.from({ length: 3 }).map((_, i) => (
                    <div key={`right-related-skeleton-${i}`} className="relative flex rounded-lg border border-border overflow-hidden">
                      <div className="flex-1 min-w-0 flex flex-col p-3 gap-2">
                        <Skeleton className="h-4 w-4/5" />
                        <Skeleton className="h-3 w-3/5" />
                      </div>
                      <div className="w-16 sm:w-20 aspect-[3/4] flex-shrink-0">
                        <Skeleton className="h-full w-full rounded-r-lg" />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background">
      {/* Hero Section */}
      <div ref={heroRef}>
        <HeroSection
          item={item}
          type={type}
          details={details ?? null}
          trailer={trailer}
          videosData={videosData || null}
          watchAvailability={watchAvailability}
          titleWatchingData={watchingTitleData}
          watchingTitleScope={watchingTitleScope}
          onCollectionClick={() => setIsCollectionSectionOpen(!isCollectionSectionOpen)}
        />
      </div>

      {/* Action Buttons Section */}
      <ActionButtonsSection
        item={item}
        type={type}
        watchAvailability={watchAvailability}
        seasons={type === "tv" ? seasonsData?.seasons : undefined}
        onSeenAllClick={type === "tv" ? () => setIsSeenAllModalOpen(true) : undefined}
      />

      {/* Collection Section */}
      {type === "movie" && movieDetails?.belongs_to_collection && isCollectionSectionOpen && (
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <CollectionSection
            collectionName={movieDetails.belongs_to_collection.name}
            movies={collectionData?.parts || []}
            isLoading={isLoadingCollection}
            onClose={() => setIsCollectionSectionOpen(false)}
          />
        </div>
      )}

      {/* Sticky Navigation */}
      <StickyNav
        activeTab={activeTab}
        onTabChange={setActiveTab}
        isScrolled={isScrolled}
        type={type}
      />

      {/* Content Sections */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        {activeTab === "overview" && (
          <>
            <OverviewSection
              item={item}
              type={type}
              details={details ?? null}
              cast={cast}
              watchAvailability={watchAvailability}
              isWatchLoading={isLoadingWatchAvailability}
              seasons={type === "tv" ? seasonsData?.seasons : undefined}
              selectedSeason={type === "tv" ? selectedSeason : undefined}
              onSeasonSelect={type === "tv" ? setSelectedSeason : undefined}
              seasonDetails={type === "tv" ? seasonDetails : undefined}
              isLoadingSeasonDetails={type === "tv" ? isLoadingSeasonDetails : undefined}
              tvShowDetails={type === "tv" ? tvDetails || null : undefined}
              trailer={type === "tv" ? trailer : undefined}
              onEpisodeClick={type === "tv" ? (episode) => {
                setSelectedEpisode(episode);
                setIsEpisodeModalOpen(true);
              } : undefined}
            />
            {/* More Like This */}
            <MoreLikeThisSection
              items={moreLikeThisItems}
              type={type}
              isLoading={
                !secondaryReady ||
                (type === "movie" ? isLoadingRecommendedMovies : isLoadingRecommendedTV)
              }
            />
            <div className="border-t border-border my-12" />
            {/* Recently Viewed */}
            <RecentlyViewedSection currentItemId={item.id} currentType={type} />
          </>
        )}
        {activeTab === "cast" && (
          <CastSection cast={cast} crew={crew} isLoading={false} type={type} />
        )}
        {activeTab === "watch" && (
          <WatchBreakdownSection
            availability={watchAvailability}
            isLoading={isLoadingWatchAvailability}
            watchCountry={watchCountry}
            onWatchCountryChange={setWatchCountry}
            justwatchCountries={justwatchCountries}
            seasonAvailability={type === "tv" ? seasonAvailability ?? undefined : undefined}
            isLoadingSeason={type === "tv" ? isLoadingSeasonAvailability : undefined}
            seasonNumber={type === "tv" ? selectedSeason ?? undefined : undefined}
            seasons={type === "tv" ? seasonsData?.seasons ?? [] : []}
            onSeasonChange={type === "tv" ? setSelectedSeason : undefined}
          />
        )}
        {activeTab === "discussions" && (
          <WatchingDiscussionsSection
            data={watchingTitleData}
            isLoading={isWatchingTitleLoading}
            focusThoughtId={searchParams.get("focusThought")}
            titleContext={{
              tmdbId: item.id,
              mediaType: type,
              title: type === "movie" ? (item as TMDBMovie).title : (item as TMDBSeries).name,
              posterPath: item.poster_path || null,
              backdropPath: item.backdrop_path || null,
            }}
          />
        )}
        {activeTab === "reviews" && (
          <ReviewsSection
            tmdbId={item.id}
            mediaType={type}
            filmData={{
              title: type === "movie" ? (item as TMDBMovie).title : (item as TMDBSeries).name,
              posterPath: item.poster_path,
              releaseYear:
                type === "movie"
                  ? details && "release_date" in details && details.release_date
                    ? new Date(details.release_date).getFullYear().toString()
                    : null
                  : details && "first_air_date" in details && details.first_air_date
                  ? new Date(details.first_air_date).getFullYear().toString()
                  : null,
              runtime:
                type === "movie"
                  ? details && "runtime" in details && details.runtime
                    ? `${Math.floor(details.runtime / 60)}h ${details.runtime % 60}m`
                    : null
                  : details && "episode_run_time" in details && details.episode_run_time && details.episode_run_time.length > 0
                  ? (() => {
                      const avg = Math.round(
                        details.episode_run_time.reduce((a, b) => a + b, 0) /
                          details.episode_run_time.length
                      );
                      return `${Math.floor(avg / 60)}h ${avg % 60}m`;
                    })()
                  : null,
              rating: item.vote_average > 0 ? item.vote_average : null,
            }}
          />
        )}
        {activeTab === "videos" && (
          <VideosSection
            videos={videosData?.results || []}
            isLoading={false}
            title={type === "movie" ? (item as TMDBMovie).title : (item as TMDBSeries).name}
          />
        )}
        {activeTab === "photos" && (
          <PhotosSection
            backdrops={backdrops}
            posters={posters}
            stills={stills}
            isLoading={false}
          />
        )}
      </div>

      {/* Episode Detail Modal */}
      {type === "tv" && tvDetails && selectedEpisode && (
        <EpisodeDetailModal
          isOpen={isEpisodeModalOpen}
          onClose={() => {
            setIsEpisodeModalOpen(false);
            setSelectedEpisode(null);
          }}
          episode={selectedEpisode}
          tvShow={item as TMDBSeries}
          tvShowDetails={tvDetails || null}
          trailer={trailer || null}
          fallbackAvailability={watchAvailability}
        />
      )}

      {/* Seen All Modal */}
      {type === "tv" && seasonsData && (
        <SeenAllModal
          isOpen={isSeenAllModalOpen}
          onClose={() => setIsSeenAllModalOpen(false)}
          seasons={seasonsData.seasons}
          tvShowId={item.id}
          tvShowName={(item as TMDBSeries).name}
          onSeasonsSelected={(selectedSeasons) => {
            // Handled by the modal
          }}
        />
      )}
    </div>
  );
}


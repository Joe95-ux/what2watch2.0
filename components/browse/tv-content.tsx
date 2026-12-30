"use client";

import { useMemo } from "react";
import { usePopularTV, useOnTheAirTV, useTVByGenre, usePersonalizedContent } from "@/hooks/use-movies";
import { useTVGenres } from "@/hooks/use-genres";
import { useIsMobile } from "@/hooks/use-mobile";
import { useLiveContentPreferences } from "@/hooks/use-user-preferences";
import ContentRow from "./content-row";
import HeroSection from "./hero-section";
import RecentlyViewed from "./recently-viewed";
import { TMDBSeries } from "@/lib/tmdb";

interface TVContentProps {
  favoriteGenres: number[];
  preferredTypes: ("movie" | "tv")[];
}

export default function TVContent({ favoriteGenres: initialGenres, preferredTypes }: TVContentProps) {
  const { favoriteGenres } = useLiveContentPreferences(initialGenres, preferredTypes);
  const isMobile = useIsMobile();
  // Fetch all data with TanStack Query
  const { data: popularTV = [], isLoading: isLoadingPopularTV } = usePopularTV(1);
  const { data: onTheAirTV = [], isLoading: isLoadingOnTheAir } = useOnTheAirTV(1);
  // Filter personalized content to only TV shows
  const { data: allPersonalized = [], isLoading: isLoadingPersonalized } = usePersonalizedContent(
    favoriteGenres,
    ["tv"]
  );
  const personalizedTV = useMemo(
    () =>
      allPersonalized.filter(
        (item): item is TMDBSeries =>
          item != null && typeof item === "object" && "name" in item
      ),
    [allPersonalized]
  );
  const { data: tvGenres = [] } = useTVGenres();

  // Featured items for hero carousel (only TV shows)
  const featuredItems: TMDBSeries[] = useMemo(() => (popularTV ?? []).slice(0, 5), [popularTV]);
  const featuredTV: TMDBSeries | null = useMemo(() => popularTV[0] || null, [popularTV]);

  const topGenres = useMemo(
    () => tvGenres.filter((genre) => genre?.id != null && typeof genre.name === "string" && genre.name.length > 0),
    [tvGenres]
  );

  return (
    <div className="min-h-screen bg-background relative">
      {/* 100vh dark overlay for blending (positioned at page level) */}
      <div className="absolute top-0 left-0 right-0 h-screen pointer-events-none z-0">
        <div className="h-full bg-gradient-to-b from-black via-black/80 to-transparent" />
        <div className="absolute inset-0 h-full bg-gradient-to-b from-transparent via-transparent to-background/20 dark:block hidden" />
      </div>
      
      {/* Hero Section - 80vh */}
      <HeroSection
        featuredItem={featuredTV}
        featuredItems={featuredItems.length > 0 ? featuredItems : undefined}
        isLoading={isLoadingPopularTV}
      />

      {/* Content Rows - Normal positioning */}
      <div className="w-full py-8 overflow-hidden relative z-10">
        {/* Personalized Section */}
        {favoriteGenres && favoriteGenres.length > 0 && (
          <ContentRow
            title={isMobile ? "Picked for you" : "We Think You'll Love This"}
            items={personalizedTV}
            type="tv"
            isLoading={isLoadingPersonalized}
            href="/browse/personalized?tab=top-picks"
          />
        )}

        {/* Popular TV Shows */}
        <ContentRow
          title="Popular TV Shows"
          items={popularTV}
          type="tv"
          isLoading={isLoadingPopularTV}
          href="/browse/tv/popular"
        />

        {/* Latest TV Shows */}
        <ContentRow
          title="Latest TV Shows"
          items={onTheAirTV}
          type="tv"
          isLoading={isLoadingOnTheAir}
          href="/browse/tv/latest"
        />

        {/* Genre Sections */}
        {topGenres.map((genre) => (
          <GenreRow key={genre.id} genreId={genre.id} genreName={genre.name} />
        ))}

        {/* Recently Viewed Section */}
        <RecentlyViewed />
      </div>
    </div>
  );
}

// Genre Row Component
function GenreRow({ genreId, genreName }: { genreId: number; genreName: string }) {
  const { data: genreTV = [], isLoading } = useTVByGenre(genreId, 1);

  if (genreTV.length === 0 && !isLoading) {
    return null;
  }

  return (
    <ContentRow
      title={genreName}
      items={genreTV}
      type="tv"
      isLoading={isLoading}
      href={`/search?type=tv&genre=${genreId}`}
    />
  );
}


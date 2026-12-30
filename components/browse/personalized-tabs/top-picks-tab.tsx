"use client";

import { useState, useMemo, useRef, useEffect } from "react";
import Link from "next/link";
import { useQueryClient } from "@tanstack/react-query";
import { usePersonalizedContent } from "@/hooks/use-movies";
import { useUser } from "@clerk/nextjs";
import { useClerk } from "@clerk/nextjs";
import { recalculateUserPreferences, useUserPreferences } from "@/hooks/use-user-preferences";
import { useFavorites } from "@/hooks/use-favorites";
import MoreLikeThisCard from "@/components/browse/more-like-this-card";
import { MoreLikeThisCardSkeleton } from "@/components/skeletons/more-like-this-card-skeleton";
import { Button } from "@/components/ui/button";
import { GroupedPagination } from "@/components/ui/pagination";
import { effectivePreferredTypes, onboardingHref } from "@/lib/user-preferences";
import { toast } from "sonner";

const ITEMS_PER_PAGE = 24;
const RETURN_TO = "/browse/personalized?tab=top-picks";

function TopPicksSkeleton() {
  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4">
      {Array.from({ length: 24 }).map((_, i) => (
        <MoreLikeThisCardSkeleton key={i} />
      ))}
    </div>
  );
}

export function TopPicksTab() {
  const { isSignedIn, isLoaded } = useUser();
  const { openSignIn } = useClerk();
  const queryClient = useQueryClient();
  const [currentPage, setCurrentPage] = useState(1);
  const recalcTriggeredRef = useRef(false);
  const [recalcDone, setRecalcDone] = useState(false);
  const preferencesQuery = useUserPreferences();
  const preferences = preferencesQuery.data;
  const { data: favorites = [], isLoading: isLoadingFavorites } = useFavorites();

  const favoriteGenres = useMemo(() => preferences?.favoriteGenres ?? [], [preferences]);
  const preferredTypes = useMemo(() => effectivePreferredTypes(preferences?.preferredTypes), [preferences]);

  // Users with favorites but no genres yet get preferences derived from their activity.
  const needsRecalc =
    Boolean(isSignedIn) &&
    preferencesQuery.isSuccess &&
    favoriteGenres.length === 0 &&
    favorites.length > 0;

  useEffect(() => {
    if (!needsRecalc || recalcTriggeredRef.current) return;
    recalcTriggeredRef.current = true;
    recalculateUserPreferences(queryClient)
      .catch((error) => console.error(error))
      .finally(() => setRecalcDone(true));
  }, [needsRecalc, queryClient]);

  const personalizedQuery = usePersonalizedContent(favoriteGenres, preferredTypes);
  const personalizedData = personalizedQuery.data;

  // Personalized data is a flat array of TMDBMovie | TMDBSeries
  const allItems = useMemo(() => {
    if (!personalizedData || !Array.isArray(personalizedData)) return [];

    return personalizedData.map((item) => {
      // Determine type based on whether item has 'title' (movie) or 'name' (tv)
      const type: "movie" | "tv" = "title" in item ? "movie" : "tv";
      return { item, type };
    });
  }, [personalizedData]);

  const totalPages = Math.ceil(allItems.length / ITEMS_PER_PAGE);
  const page = Math.min(currentPage, Math.max(totalPages, 1));
  const startIndex = (page - 1) * ITEMS_PER_PAGE;
  const paginatedItems = allItems.slice(startIndex, startIndex + ITEMS_PER_PAGE);

  if (!isLoaded) return <TopPicksSkeleton />;

  // Show message for unauthenticated users
  if (!isSignedIn) {
    return (
      <div className="text-center py-12">
        <p className="text-lg font-medium mb-2">Get Personalized Top Picks</p>
        <p className="text-muted-foreground mb-4 max-w-md mx-auto">
          Sign in and complete your profile preferences to receive personalized movie and TV show recommendations based on your favorite genres and content types.
        </p>
        <Button
          onClick={() => {
            toast.info("Sign in to get personalized top picks.");
            if (openSignIn) {
              openSignIn({
                fallbackRedirectUrl: typeof window !== "undefined" ? window.location.href : undefined,
              });
            }
          }}
          className="cursor-pointer"
        >
          Sign In
        </Button>
      </div>
    );
  }

  const isWaitingForData =
    preferencesQuery.isLoading ||
    personalizedQuery.isLoading ||
    (favoriteGenres.length === 0 && isLoadingFavorites) ||
    (needsRecalc && !recalcDone);

  if (isWaitingForData) return <TopPicksSkeleton />;

  const failedQuery = preferencesQuery.isError && !preferences
    ? preferencesQuery
    : personalizedQuery.isError && allItems.length === 0
      ? personalizedQuery
      : null;

  if (failedQuery) {
    return (
      <div className="text-center py-12 space-y-4">
        <p className="text-muted-foreground">We couldn&apos;t load your top picks.</p>
        <Button
          variant="outline"
          className="cursor-pointer"
          disabled={failedQuery.isFetching}
          onClick={() => void failedQuery.refetch()}
        >
          Try again
        </Button>
      </div>
    );
  }

  if (allItems.length === 0) {
    const hasGenres = favoriteGenres.length > 0;
    return (
      <div className="text-center py-12">
        <p className="text-lg font-medium mb-2">No personalized content available yet.</p>
        <p className="text-sm text-muted-foreground mb-4 max-w-md mx-auto">
          {hasGenres
            ? "We couldn't find titles for your current preferences. Try adding a few more genres."
            : "Tell us what you like, or add titles to your list, to get personalized recommendations."}
        </p>
        <Button asChild className="cursor-pointer">
          <Link
            href={
              hasGenres
                ? "/settings?section=preferences"
                : onboardingHref({ update: preferences?.onboardingCompleted, returnTo: RETURN_TO })
            }
          >
            {hasGenres ? "Edit preferences" : "Set your preferences"}
          </Link>
        </Button>
      </div>
    );
  }

  return (
    <div>
      <div className="flex justify-end mb-4">
        <Button asChild variant="outline" size="sm" className="cursor-pointer">
          <Link href="/settings?section=preferences">Edit preferences</Link>
        </Button>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4">
        {paginatedItems.map(({ item, type }) => (
          <MoreLikeThisCard key={`${type}-${item.id}`} item={item} type={type} />
        ))}
      </div>

      <GroupedPagination
        currentPage={page}
        totalPages={totalPages}
        onPageChange={setCurrentPage}
        className="mt-8"
      />
    </div>
  );
}

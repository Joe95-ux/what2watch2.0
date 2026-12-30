"use client";

import { useEffect, useMemo, useRef } from "react";
import { useAuth } from "@clerk/nextjs";
import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { PICK_FOR_TONIGHT_STORAGE_KEY } from "@/lib/pick-for-tonight-bucket";
import { effectivePreferredTypes, normalizeGenreIds, normalizePreferredTypes } from "@/lib/user-preferences";

export const USER_PREFERENCES_KEY = ["user-preferences"] as const;

export interface UserPreferences {
  favoriteGenres: number[];
  preferredTypes: ("movie" | "tv")[];
  dislikedGenres?: number[];
  minRating?: number;
  preferredLanguages?: string[];
  minYear?: number;
  maxYear?: number;
  selectedProviders?: number[];
  primaryColor?: "neutral" | "emerald" | "red" | "blue";
  dashboardLayout?: unknown;
  onboardingCompleted: boolean;
}

export type UserPreferencesUpdate = Partial<
  Pick<
    UserPreferences,
    | "favoriteGenres"
    | "dislikedGenres"
    | "preferredTypes"
    | "selectedProviders"
    | "primaryColor"
    | "dashboardLayout"
    | "onboardingCompleted"
  >
>;

function normalize(raw: UserPreferences | null | undefined): UserPreferences | null {
  if (!raw) return null;
  return {
    ...raw,
    favoriteGenres: normalizeGenreIds(raw.favoriteGenres),
    dislikedGenres: normalizeGenreIds(raw.dislikedGenres),
    preferredTypes: normalizePreferredTypes(raw.preferredTypes),
    onboardingCompleted: raw.onboardingCompleted === true,
  };
}

const fetchUserPreferences = async (): Promise<UserPreferences | null> => {
  const response = await fetch("/api/user/preferences", { cache: "no-store" });
  if (!response.ok) {
    if (response.status === 401 || response.status === 404) {
      return null; // Not authenticated or preferences not found
    }
    throw new Error("Failed to fetch user preferences");
  }
  const data = await response.json();
  return normalize(data.preferences);
};

export function useUserPreferences() {
  return useQuery<UserPreferences | null>({
    queryKey: USER_PREFERENCES_KEY,
    queryFn: fetchUserPreferences,
    staleTime: 1000 * 60 * 5, // 5 minutes
    gcTime: 1000 * 60 * 60, // 1 hour
    retry: 1, // 401 and 404 resolve to null, so only real failures are retried
  });
}

/** Live preferences, falling back to server-rendered values until they load. */
export function useLiveContentPreferences(
  initialGenres: number[],
  initialTypes: ("movie" | "tv")[]
): { favoriteGenres: number[]; preferredTypes: ("movie" | "tv")[] } {
  const { data } = useUserPreferences();
  const genresKey = (data ? data.favoriteGenres : initialGenres ?? []).join(",");
  const typesKey = (data ? data.preferredTypes : initialTypes ?? []).join(",");
  return useMemo(
    () => ({
      favoriteGenres: normalizeGenreIds(genresKey ? genresKey.split(",") : []),
      preferredTypes: effectivePreferredTypes(typesKey.split(",")),
    }),
    [genresKey, typesKey]
  );
}

function clearCachedPicks() {
  try {
    window.localStorage.removeItem(PICK_FOR_TONIGHT_STORAGE_KEY);
  } catch {
    // Storage can be unavailable in private mode.
  }
}

/** Drops cached preferences when the signed-in account changes. Mount once. */
export function useSyncUserPreferencesWithAuth() {
  const { isLoaded, userId } = useAuth();
  const queryClient = useQueryClient();
  const previous = useRef<string | null | undefined>(undefined);

  useEffect(() => {
    if (!isLoaded) return;
    const next = userId ?? null;
    const before = previous.current;
    previous.current = next;
    if (before === undefined || before === next) return;
    clearCachedPicks();
    void queryClient.resetQueries({ queryKey: USER_PREFERENCES_KEY });
  }, [isLoaded, userId, queryClient]);
}

async function storePreferences(queryClient: QueryClient, raw: UserPreferences | null | undefined) {
  const preferences = normalize(raw);
  if (!preferences) {
    await queryClient.invalidateQueries({ queryKey: USER_PREFERENCES_KEY });
    return null;
  }
  await queryClient.cancelQueries({ queryKey: USER_PREFERENCES_KEY });
  queryClient.setQueryData(USER_PREFERENCES_KEY, preferences);
  return preferences;
}

/** Saves only the given fields and updates the shared cache. */
export async function saveUserPreferences(queryClient: QueryClient, update: UserPreferencesUpdate) {
  const response = await fetch("/api/user/preferences", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(update),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(data?.error || "Failed to save preferences");
  }
  if (update.favoriteGenres || update.dislikedGenres || update.preferredTypes) clearCachedPicks();
  return storePreferences(queryClient, data?.preferences);
}

let recalcInFlight: Promise<UserPreferences | null> | null = null;
let recalcQueued = false;

/** Recalculates preferences from activity. Calls made during a run share one follow-up run. */
export function recalculateUserPreferences(queryClient: QueryClient): Promise<UserPreferences | null> {
  if (recalcInFlight) {
    recalcQueued = true;
    return recalcInFlight;
  }
  const run = async () => {
    let result: UserPreferences | null = null;
    do {
      recalcQueued = false;
      const response = await fetch("/api/user/preferences/recalculate", { method: "POST" });
      if (!response.ok) throw new Error("Failed to recalculate preferences");
      const data = await response.json();
      if (data?.preferences) result = await storePreferences(queryClient, data.preferences);
    } while (recalcQueued);
    return result;
  };
  recalcInFlight = run().finally(() => {
    recalcInFlight = null;
  });
  return recalcInFlight;
}

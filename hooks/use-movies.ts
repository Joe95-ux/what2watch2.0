import { useQuery } from "@tanstack/react-query";
import {
  TMDBMovie,
  TMDBSeries,
  TMDBResponse,
  TMDBTrendingAllItem,
} from "@/lib/tmdb";

// Query keys
export const movieQueryKeys = {
  all: ["movies"] as const,
  popular: (page: number) => [...movieQueryKeys.all, "popular", page] as const,
  nowPlaying: (page: number) => [...movieQueryKeys.all, "now-playing", page] as const,
  topRated: (page: number) => [...movieQueryKeys.all, "top-rated", page] as const,
  trending: (timeWindow: "day" | "week", page: number) =>
    [...movieQueryKeys.all, "trending", timeWindow, page] as const,
  trendingAll: (timeWindow: "day" | "week", page: number) =>
    [...movieQueryKeys.all, "trending-all", timeWindow, page] as const,
  personalized: (genreId: number) => [...movieQueryKeys.all, "personalized", genreId] as const,
  byGenre: (genreId: number, page: number) => [...movieQueryKeys.all, "genre", genreId, page] as const,
};

export const tvQueryKeys = {
  all: ["tv"] as const,
  popular: (page: number) => [...tvQueryKeys.all, "popular", page] as const,
  topRated: (page: number) => [...tvQueryKeys.all, "top-rated", page] as const,
  onTheAir: (page: number) => [...tvQueryKeys.all, "on-the-air", page] as const,
  trending: (timeWindow: "day" | "week", page: number) =>
    [...tvQueryKeys.all, "trending", timeWindow, page] as const,
  byGenre: (genreId: number, page: number) => [...tvQueryKeys.all, "genre", genreId, page] as const,
};

// Fetch functions
const fetchPopularMovies = async (page: number = 1): Promise<TMDBMovie[]> => {
  const res = await fetch(`/api/movies/popular?page=${page}`);
  if (!res.ok) throw new Error("Failed to fetch popular movies");
  const data = await res.json();
  return data.results || [];
};

const fetchNowPlayingMovies = async (page: number = 1): Promise<TMDBMovie[]> => {
  const res = await fetch(`/api/movies/now-playing?page=${page}`);
  if (!res.ok) throw new Error("Failed to fetch now playing movies");
  const data = await res.json();
  return data.results || [];
};

const fetchTrendingMovies = async (
  timeWindow: "day" | "week" = "week",
  page: number = 1
): Promise<TMDBMovie[]> => {
  const params = new URLSearchParams({
    timeWindow,
    page: String(page),
  });
  const res = await fetch(`/api/movies/trending?${params.toString()}`);
  if (!res.ok) throw new Error("Failed to fetch trending movies");
  const data = await res.json();
  return data.results || [];
};

const fetchPopularTV = async (page: number = 1): Promise<TMDBSeries[]> => {
  const res = await fetch(`/api/tv/popular?page=${page}`);
  if (!res.ok) throw new Error("Failed to fetch popular TV shows");
  const data = await res.json();
  return data.results || [];
};

const fetchTopRatedMovies = async (page: number = 1): Promise<TMDBResponse<TMDBMovie>> => {
  const res = await fetch(`/api/movies/top-rated?page=${page}`);
  if (!res.ok) throw new Error("Failed to fetch top rated movies");
  return res.json();
};

const fetchTopRatedTV = async (page: number = 1): Promise<TMDBResponse<TMDBSeries>> => {
  const res = await fetch(`/api/tv/top-rated?page=${page}`);
  if (!res.ok) throw new Error("Failed to fetch top rated TV shows");
  return res.json();
};

const fetchTrendingTV = async (
  timeWindow: "day" | "week" = "week",
  page: number = 1
): Promise<TMDBSeries[]> => {
  const params = new URLSearchParams({
    timeWindow,
    page: String(page),
  });
  const res = await fetch(`/api/tv/trending?${params.toString()}`);
  if (!res.ok) throw new Error("Failed to fetch trending TV shows");
  const data = await res.json();
  return data.results || [];
};

const fetchTrendingAll = async (
  timeWindow: "day" | "week" = "day",
  page: number = 1
): Promise<TMDBTrendingAllItem[]> => {
  const params = new URLSearchParams({
    timeWindow,
    page: String(page),
  });
  const res = await fetch(`/api/trending/all?${params.toString()}`);
  if (!res.ok) throw new Error("Failed to fetch trending (all media)");
  const data = await res.json();
  return data.results || [];
};

const fetchOnTheAirTV = async (page: number = 1): Promise<TMDBSeries[]> => {
  const res = await fetch(`/api/tv/on-the-air?page=${page}`);
  if (!res.ok) throw new Error("Failed to fetch on the air TV shows");
  const data = await res.json();
  return data.results || [];
};

const fetchPersonalizedMovies = async (genreId: number): Promise<TMDBMovie[]> => {
  const res = await fetch(
    `/api/search?genre=${genreId}&type=movie&sortBy=popularity.desc&page=1`
  );
  if (!res.ok) throw new Error("Failed to fetch personalized movies");
  const data = await res.json();
  return data.results || [];
};

const GENRE_ROW_MIN_ITEMS = 30;

const fetchSearchResults = async (
  genreId: number,
  mediaType: "movie" | "tv",
  page: number
): Promise<(TMDBMovie | TMDBSeries)[]> => {
  const res = await fetch(
    `/api/search?genre=${genreId}&type=${mediaType}&sortBy=popularity.desc&page=${page}`
  );
  if (!res.ok) {
    throw new Error(`Failed to fetch ${mediaType} by genre`);
  }
  const data = await res.json();
  return Array.isArray(data?.results) ? data.results : [];
};

// Fetch personalized content using multiple genres and preferred types
const fetchPersonalizedContent = async (
  favoriteGenres: number[],
  preferredTypes: ("movie" | "tv")[]
): Promise<(TMDBMovie | TMDBSeries)[]> => {
  if (favoriteGenres.length === 0) {
    console.warn("[PersonalizedContent] No favoriteGenres provided");
    return [];
  }

  // Use top 5 genres for diversity; fetch enough per genre to get a large pool after dedupe
  const topGenres = favoriteGenres.slice(0, 5);
  const resultsPerGenrePerType = 12;
  const maxTopPicks = 60;
  console.log(`[PersonalizedContent] Fetching for genres:`, topGenres, `types:`, preferredTypes);

  const fetchPromises: Promise<(TMDBMovie | TMDBSeries)[]>[] = [];

  for (const genreId of topGenres) {
    if (preferredTypes.includes("movie")) {
      fetchPromises.push(
        fetch(`/api/search?genre=${genreId}&type=movie&sortBy=popularity.desc&page=1`)
          .then((res) => {
            if (!res.ok) throw new Error("Failed to fetch personalized movies");
            return res.json();
          })
          .then((data) => {
            const results = (data.results || []).slice(0, resultsPerGenrePerType);
            console.log(`[PersonalizedContent] Genre ${genreId} (movie): ${results.length} results`);
            return results;
          })
          .catch((err) => {
            console.error(`[PersonalizedContent] Error fetching genre ${genreId} (movie):`, err);
            return [];
          })
      );
    }
    if (preferredTypes.includes("tv")) {
      fetchPromises.push(
        fetch(`/api/search?genre=${genreId}&type=tv&sortBy=popularity.desc&page=1`)
          .then((res) => {
            if (!res.ok) throw new Error("Failed to fetch personalized TV");
            return res.json();
          })
          .then((data) => {
            const results = (data.results || []).slice(0, resultsPerGenrePerType);
            console.log(`[PersonalizedContent] Genre ${genreId} (tv): ${results.length} results`);
            return results;
          })
          .catch((err) => {
            console.error(`[PersonalizedContent] Error fetching genre ${genreId} (tv):`, err);
            return [];
          })
      );
    }
  }

  const results = await Promise.all(fetchPromises);
  const combined = results.flat().filter((item): item is TMDBMovie | TMDBSeries => {
    return item != null && typeof item === "object" && "id" in item;
  });
  console.log(`[PersonalizedContent] Combined results: ${combined.length} items`);

  const seen = new Set<string>();
  const unique = combined.filter((item) => {
    const type = "title" in item ? "movie" : "tv";
    const key = `${type}-${item.id}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  const sorted = unique.sort((a, b) => (b.popularity || 0) - (a.popularity || 0));
  const final = sorted.slice(0, maxTopPicks);
  console.log(`[PersonalizedContent] Final unique results: ${final.length} items`);
  return final;
};

const fetchMoviesByGenre = async (genreId: number, page: number = 1): Promise<TMDBMovie[]> => {
  const [firstPage, secondPage] = await Promise.all([
    fetchSearchResults(genreId, "movie", page) as Promise<TMDBMovie[]>,
    fetchSearchResults(genreId, "movie", page + 1) as Promise<TMDBMovie[]>,
  ]);

  const deduped = new Map<number, TMDBMovie>();
  [...firstPage, ...secondPage].forEach((item) => {
    if (item?.id != null && !deduped.has(item.id)) {
      deduped.set(item.id, item);
    }
  });
  return Array.from(deduped.values()).slice(0, GENRE_ROW_MIN_ITEMS);
};

const fetchTVByGenre = async (genreId: number, page: number = 1): Promise<TMDBSeries[]> => {
  const [firstPage, secondPage] = await Promise.all([
    fetchSearchResults(genreId, "tv", page) as Promise<TMDBSeries[]>,
    fetchSearchResults(genreId, "tv", page + 1) as Promise<TMDBSeries[]>,
  ]);

  const deduped = new Map<number, TMDBSeries>();
  [...firstPage, ...secondPage].forEach((item) => {
    if (item?.id != null && !deduped.has(item.id)) {
      deduped.set(item.id, item);
    }
  });
  return Array.from(deduped.values()).slice(0, GENRE_ROW_MIN_ITEMS);
};

// Custom hooks
export function usePopularMovies(page: number = 1) {
  return useQuery({
    queryKey: movieQueryKeys.popular(page),
    queryFn: () => fetchPopularMovies(page),
    staleTime: 1000 * 60 * 60 * 2, // 2 hours (popular content doesn't change often)
    gcTime: 1000 * 60 * 60 * 24, // 24 hours
  });
}

export function useNowPlayingMovies(page: number = 1) {
  return useQuery({
    queryKey: movieQueryKeys.nowPlaying(page),
    queryFn: () => fetchNowPlayingMovies(page),
    staleTime: 1000 * 60 * 30, // 30 minutes
    gcTime: 1000 * 60 * 60 * 24, // 24 hours
  });
}

export function useTrendingMovies(
  timeWindow: "day" | "week" = "week",
  page: number = 1,
  options?: { enabled?: boolean }
) {
  return useQuery({
    queryKey: movieQueryKeys.trending(timeWindow, page),
    queryFn: () => fetchTrendingMovies(timeWindow, page),
    staleTime: 1000 * 60 * 60, // 1 hour (trending updates less frequently than expected)
    gcTime: 1000 * 60 * 60 * 24, // 24 hours
    enabled: options?.enabled !== false,
  });
}

export function usePopularTV(page: number = 1) {
  return useQuery({
    queryKey: tvQueryKeys.popular(page),
    queryFn: () => fetchPopularTV(page),
    staleTime: 1000 * 60 * 60 * 2, // 2 hours (popular content doesn't change often)
    gcTime: 1000 * 60 * 60 * 24, // 24 hours
  });
}

export function useTrendingTV(
  timeWindow: "day" | "week" = "week",
  page: number = 1,
  options?: { enabled?: boolean }
) {
  return useQuery({
    queryKey: tvQueryKeys.trending(timeWindow, page),
    queryFn: () => fetchTrendingTV(timeWindow, page),
    staleTime: 1000 * 60 * 60, // 1 hour (trending updates less frequently than expected)
    gcTime: 1000 * 60 * 60 * 24, // 24 hours
    enabled: options?.enabled !== false,
  });
}

export function useTrendingAll(
  timeWindow: "day" | "week" = "day",
  page: number = 1,
  options?: { enabled?: boolean }
) {
  return useQuery({
    queryKey: movieQueryKeys.trendingAll(timeWindow, page),
    queryFn: () => fetchTrendingAll(timeWindow, page),
    staleTime: 1000 * 60 * 60,
    gcTime: 1000 * 60 * 60 * 24,
    enabled: options?.enabled !== false,
  });
}

export function useTopRatedMovies(page: number = 1) {
  return useQuery({
    queryKey: movieQueryKeys.topRated(page),
    queryFn: () => fetchTopRatedMovies(page),
    staleTime: 1000 * 60 * 60 * 2, // 2 hours (top rated content doesn't change often)
    gcTime: 1000 * 60 * 60 * 24, // 24 hours
  });
}

export function useTopRatedTV(page: number = 1) {
  return useQuery({
    queryKey: tvQueryKeys.topRated(page),
    queryFn: () => fetchTopRatedTV(page),
    staleTime: 1000 * 60 * 60 * 2, // 2 hours (top rated content doesn't change often)
    gcTime: 1000 * 60 * 60 * 24, // 24 hours
  });
}

export function useOnTheAirTV(page: number = 1) {
  return useQuery({
    queryKey: tvQueryKeys.onTheAir(page),
    queryFn: () => fetchOnTheAirTV(page),
    staleTime: 1000 * 60 * 30, // 30 minutes
    gcTime: 1000 * 60 * 60 * 24, // 24 hours
  });
}

export function usePersonalizedMovies(genreId: number | null) {
  return useQuery({
    queryKey: movieQueryKeys.personalized(genreId || 0),
    queryFn: () => fetchPersonalizedMovies(genreId!),
    enabled: genreId !== null && genreId > 0,
    staleTime: 1000 * 60 * 30, // 30 minutes
    gcTime: 1000 * 60 * 60 * 24, // 24 hours
  });
}

export function useMoviesByGenre(genreId: number, page: number = 1) {
  return useQuery({
    queryKey: movieQueryKeys.byGenre(genreId, page),
    queryFn: () => fetchMoviesByGenre(genreId, page),
    staleTime: 1000 * 60 * 60 * 2, // 2 hours (genre content is relatively stable)
    gcTime: 1000 * 60 * 60 * 24, // 24 hours
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
}

export function useTVByGenre(genreId: number, page: number = 1) {
  return useQuery({
    queryKey: tvQueryKeys.byGenre(genreId, page),
    queryFn: () => fetchTVByGenre(genreId, page),
    staleTime: 1000 * 60 * 60 * 2, // 2 hours (genre content is relatively stable)
    gcTime: 1000 * 60 * 60 * 24, // 24 hours
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
}

// Improved personalized content hook using multiple genres and preferred types
export function usePersonalizedContent(
  favoriteGenres: number[],
  preferredTypes: ("movie" | "tv")[]
) {
  // Ensure we have at least one preferred type (default to both if empty)
  const types: ("movie" | "tv")[] = preferredTypes.length > 0 ? preferredTypes : ["movie", "tv"];
  
  return useQuery({
    queryKey: ["personalized", favoriteGenres.join(","), types.join(",")],
    queryFn: () => fetchPersonalizedContent(favoriteGenres, types),
    enabled: favoriteGenres.length > 0,
    staleTime: 1000 * 60 * 60, // 1 hour (personalized content based on stable user preferences)
    gcTime: 1000 * 60 * 60 * 24, // 24 hours
  });
}


import { useQuery } from "@tanstack/react-query";
import { TMDBGenre } from "@/lib/tmdb";

export const genreQueryKeys = {
  all: ["genres"] as const,
  allGenres: () => [...genreQueryKeys.all, "all"] as const,
};

const fetchAllGenres = async (): Promise<TMDBGenre[]> => {
  const res = await fetch("/api/genres");
  if (!res.ok) throw new Error("Failed to fetch genres");
  const data = await res.json();
  return data.all || [];
};

export function useAllGenres() {
  return useQuery({
    queryKey: genreQueryKeys.allGenres(),
    queryFn: fetchAllGenres,
    staleTime: 1000 * 60 * 60 * 24, // 24 hours (genres don't change often)
    gcTime: 1000 * 60 * 60 * 24 * 7, // 7 days
  });
}

const fetchMovieGenres = async (): Promise<TMDBGenre[]> => {
  const res = await fetch("/api/genres");
  if (!res.ok) throw new Error("Failed to fetch movie genres");
  const data = await res.json();
  return data.movie || [];
};

const fetchTVGenres = async (): Promise<TMDBGenre[]> => {
  const res = await fetch("/api/genres");
  if (!res.ok) throw new Error("Failed to fetch TV genres");
  const data = await res.json();
  return data.tv || [];
};

export function useMovieGenres() {
  return useQuery({
    queryKey: [...genreQueryKeys.all, "movie"] as const,
    queryFn: fetchMovieGenres,
    staleTime: 1000 * 60 * 60 * 24,
    gcTime: 1000 * 60 * 60 * 24 * 7,
  });
}

export function useTVGenres() {
  return useQuery({
    queryKey: [...genreQueryKeys.all, "tv"] as const,
    queryFn: fetchTVGenres,
    staleTime: 1000 * 60 * 60 * 24,
    gcTime: 1000 * 60 * 60 * 24 * 7,
  });
}


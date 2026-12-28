const MOVIE_GENRE_IDS = new Set([
  28, 12, 16, 35, 80, 99, 18, 10751, 14, 36, 27, 10402, 9648, 10749, 878, 10770, 53, 10752, 37,
]);

const TV_GENRE_IDS = new Set([
  10759, 16, 35, 80, 99, 18, 10751, 10762, 9648, 10763, 10764, 10765, 10766, 10767, 10768, 37,
]);

const MOVIE_TO_TV: Record<number, number[]> = {
  28: [10759],
  12: [10759],
  14: [10765],
  27: [9648],
  36: [99],
  53: [80, 9648],
  878: [10765],
  10402: [99],
  10752: [10768],
  10770: [18],
};

const TV_TO_MOVIE: Record<number, number[]> = {
  10759: [28, 12],
  10762: [10751],
  10763: [99],
  10764: [99],
  10765: [878, 14],
  10766: [18],
  10767: [99],
  10768: [10752],
};

export type MediaGenreType = "movie" | "tv";

export function mapGenreIdForMediaType(genreId: number, mediaType: MediaGenreType): number[] {
  if (mediaType === "movie") {
    if (MOVIE_GENRE_IDS.has(genreId)) return [genreId];
    return TV_TO_MOVIE[genreId] ?? [];
  }
  if (TV_GENRE_IDS.has(genreId)) return [genreId];
  return MOVIE_TO_TV[genreId] ?? [];
}

export function mapGenresForMediaType(genreIds: number[], mediaType: MediaGenreType): number[] {
  const mapped = new Set<number>();
  for (const genreId of genreIds) {
    for (const mappedId of mapGenreIdForMediaType(genreId, mediaType)) {
      mapped.add(mappedId);
    }
  }
  return Array.from(mapped);
}

export function normalizeDiscoverGenres(
  genre: number | number[] | undefined,
  mediaType: MediaGenreType
): { ids: number[]; or: boolean } | null {
  if (genre == null) return null;
  const input = Array.isArray(genre) ? genre : [genre];
  if (input.length === 0) return null;

  const mappedGroups = input.map((genreId) => mapGenreIdForMediaType(genreId, mediaType));
  const ids = Array.from(new Set(mappedGroups.flat()));
  const expandedSingle = !Array.isArray(genre) && ids.length > 1;
  return { ids, or: expandedSingle };
}

export function tvDiscoverSort(sortBy?: string) {
  if (sortBy === "release_date.desc") return "first_air_date.desc";
  if (sortBy === "release_date.asc") return "first_air_date.asc";
  return sortBy;
}

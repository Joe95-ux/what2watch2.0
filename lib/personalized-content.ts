import type { TMDBMovie, TMDBSeries } from "@/lib/tmdb";
import {
  countGenreOverlap,
  discoveryGenresFor,
  effectivePreferredTypes,
  hasDislikedGenre,
  normalizeGenreIds,
  type PreferredMediaType,
} from "@/lib/user-preferences";

type Item = TMDBMovie | TMDBSeries;

const GENRES_PER_TYPE = 5;
const RESULTS_PER_GENRE = 12;
const MAX_RESULTS = 60;
const NOISE_GENRES = [10763, 10767]; // News, Talk

async function fetchGenre(genreId: number, type: PreferredMediaType): Promise<Item[]> {
  const res = await fetch(`/api/search?genre=${genreId}&type=${type}&sortBy=popularity.desc&page=1&pageSize=20`);
  if (!res.ok) throw new Error(`Failed to fetch personalized ${type} for genre ${genreId}`);
  const data = await res.json();
  return Array.isArray(data?.results) ? data.results : [];
}

/** Takes one item from each list in turn, skipping repeats. */
function roundRobin(lists: Item[][], seen: Set<number>): Item[] {
  const cursors = lists.map(() => 0);
  const result: Item[] = [];
  let progressed = true;
  while (progressed) {
    progressed = false;
    lists.forEach((list, i) => {
      while (cursors[i] < list.length) {
        const item = list[cursors[i]++];
        if (seen.has(item.id)) continue;
        seen.add(item.id);
        result.push(item);
        progressed = true;
        break;
      }
    });
  }
  return result;
}

export function withoutDislikedGenres(items: Item[], dislikedGenres: number[]): Item[] {
  if (dislikedGenres.length === 0) return items;
  return items.filter(
    (item) => !hasDislikedGenre(item.genre_ids, dislikedGenres, "title" in item ? "movie" : "tv")
  );
}

/** Builds a feed that gives every favorite genre and media type a fair share. */
export async function fetchPersonalizedContent(
  favoriteGenres: number[],
  preferredTypes: PreferredMediaType[]
): Promise<Item[]> {
  const favorites = normalizeGenreIds(favoriteGenres);
  if (favorites.length === 0) return [];
  const types = effectivePreferredTypes(preferredTypes);

  const requests = types.flatMap((type) =>
    discoveryGenresFor(favorites, type, GENRES_PER_TYPE).map((genreId) => ({ type, genreId }))
  );
  if (requests.length === 0) return [];

  const settled = await Promise.allSettled(requests.map((r) => fetchGenre(r.genreId, r.type)));
  if (settled.every((s) => s.status === "rejected")) {
    throw new Error("Failed to fetch personalized content");
  }

  const perType = types.map((type) => {
    const lists = requests.flatMap((request, index) => {
      const outcome = settled[index];
      if (request.type !== type || outcome.status !== "fulfilled") return [];
      const usable = outcome.value.filter(
        (item) =>
          item != null &&
          typeof item.id === "number" &&
          Boolean(item.poster_path) &&
          !(item.genre_ids ?? []).some((id) => NOISE_GENRES.includes(id) && !favorites.includes(id))
      );
      // Within a genre, favor titles that match more of the user's taste.
      const ranked = usable
        .slice(0, requests.length > 2 ? RESULTS_PER_GENRE : 20)
        .map((item, position) => ({
          item,
          score: countGenreOverlap(item.genre_ids, favorites, type) * 4 - position,
        }))
        .sort((a, b) => b.score - a.score)
        .map(({ item }) => item);
      return [ranked];
    });
    return roundRobin(lists, new Set());
  });

  const result: Item[] = [];
  const longest = Math.max(0, ...perType.map((list) => list.length));
  for (let i = 0; i < longest && result.length < MAX_RESULTS; i++) {
    for (const list of perType) if (list[i]) result.push(list[i]);
  }
  return result.slice(0, MAX_RESULTS);
}

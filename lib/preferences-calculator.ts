/**
 * Utility functions to calculate user preferences based on behavior
 */
import {
  inferPreferredTypes,
  isMediaType,
  isSelectableGenre,
  MAX_FAVORITE_GENRES,
  normalizeGenreIds,
  normalizePreferredTypes,
  type PreferredMediaType,
} from "@/lib/user-preferences";

export interface ContentItem {
  tmdbId: number;
  mediaType: "movie" | "tv";
  genreIds?: number[];
  rating?: number; // User's rating (1-10)
  createdAt: Date;
}

export interface BehaviorData {
  favorites: ContentItem[];
  recentlyViewed: ContentItem[];
  reviews: ContentItem[];
  playlistItems: ContentItem[];
}

const RECENT_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;
/** Weight of one favorite. A new genre needs at least this much support to join an existing profile. */
const MIN_NEW_GENRE_WEIGHT = 3;
const MIN_TYPE_SIGNALS = 6;

function uniqueItems(items: ContentItem[]): ContentItem[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    if (!isMediaType(item.mediaType)) return false;
    const key = `${item.mediaType}-${item.tmdbId}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function weightedGroups(data: BehaviorData, now: Date): { items: ContentItem[]; weight: number }[] {
  return [
    { items: uniqueItems(data.favorites), weight: 3 },
    { items: uniqueItems(data.reviews.filter((r) => (r.rating ?? 0) >= 7)), weight: 2 },
    { items: uniqueItems(data.playlistItems), weight: 1.5 },
    {
      items: uniqueItems(
        data.recentlyViewed.filter((r) => now.getTime() - r.createdAt.getTime() <= RECENT_WINDOW_MS)
      ),
      weight: 1,
    },
  ];
}

/**
 * Genre weights from user behavior:
 * favorites 3, reviews rated 7+ 2, playlist items 1.5, recent views 1.
 */
export function calculateGenreWeights(data: BehaviorData, now = new Date()): Map<number, number> {
  const weights = new Map<number, number>();
  for (const { items, weight } of weightedGroups(data, now)) {
    for (const item of items) {
      for (const id of normalizeGenreIds(item.genreIds)) {
        if (isSelectableGenre(id)) weights.set(id, (weights.get(id) ?? 0) + weight);
      }
    }
  }
  return weights;
}

function rank(weights: Map<number, number>): number[] {
  return Array.from(weights.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, MAX_FAVORITE_GENRES)
    .map(([id]) => id);
}

export function calculateGenrePreferences(data: BehaviorData, now = new Date()): number[] {
  return rank(calculateGenreWeights(data, now));
}

function countTypes(data: BehaviorData, now: Date) {
  const counts = { movie: 0, tv: 0 };
  const all = weightedGroups(data, now).flatMap((group) => group.items);
  for (const item of uniqueItems(all)) counts[item.mediaType] += 1;
  return counts;
}

/**
 * Calculate preferred types (movie vs tv) from user behavior
 */
export function calculatePreferredTypes(data: BehaviorData, now = new Date()): PreferredMediaType[] {
  return inferPreferredTypes(countTypes(data, now), { minSignals: MIN_TYPE_SIGNALS, maxMinorShare: 0.1 });
}

/**
 * Blends behavior into saved preferences. Saved genres keep a head start so one
 * new favorite cannot erase what the user chose, and saved media types are only
 * ever widened.
 */
export function mergePreferences(
  existing: { favoriteGenres?: unknown; dislikedGenres?: unknown; preferredTypes?: unknown } | null | undefined,
  data: BehaviorData,
  now = new Date()
): { favoriteGenres: number[]; preferredTypes: PreferredMediaType[] } {
  const current = normalizeGenreIds(existing?.favoriteGenres);
  const disliked = new Set(normalizeGenreIds(existing?.dislikedGenres));
  const weights = new Map(Array.from(calculateGenreWeights(data, now)).filter(([id]) => !disliked.has(id)));

  let favoriteGenres = current;
  if (weights.size > 0) {
    if (current.length === 0) {
      favoriteGenres = rank(weights);
    } else {
      const strongest = Math.max(...Array.from(weights.values()));
      const scores = new Map<number, number>();
      current.forEach((id, index) => {
        const prior = 1.4 - (0.6 * index) / Math.max(current.length, 1);
        scores.set(id, prior + (weights.get(id) ?? 0) / strongest);
      });
      for (const [id, weight] of Array.from(weights.entries())) {
        if (!scores.has(id) && weight >= MIN_NEW_GENRE_WEIGHT) scores.set(id, weight / strongest);
      }
      favoriteGenres = rank(scores);
    }
  }

  const savedTypes = normalizePreferredTypes(existing?.preferredTypes);
  let preferredTypes = savedTypes;
  if (savedTypes.length === 0) {
    preferredTypes = calculatePreferredTypes(data, now);
  } else if (savedTypes.length === 1) {
    const counts = countTypes(data, now);
    const other: PreferredMediaType = savedTypes[0] === "movie" ? "tv" : "movie";
    const total = counts.movie + counts.tv;
    if (counts[other] >= 3 && counts[other] / total >= 0.3) preferredTypes = [savedTypes[0], other];
  }

  return { favoriteGenres, preferredTypes };
}

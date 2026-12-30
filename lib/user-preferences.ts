import { mapGenreIdForMediaType, mapGenresForMediaType, type MediaGenreType } from "@/lib/genre-map";

export type PreferredMediaType = MediaGenreType;

export const ALL_MEDIA_TYPES: PreferredMediaType[] = ["movie", "tv"];
export const MAX_FAVORITE_GENRES = 10;
export const MAX_DISLIKED_GENRES = 8;

export type ContentPreferences = {
  favoriteGenres: number[];
  dislikedGenres: number[];
  preferredTypes: PreferredMediaType[];
};

/**
 * One shared genre vocabulary for preferences, so a taste learned from a TV
 * show also applies to movies and the other way around.
 */
export const PREFERENCE_GENRES: { id: number; name: string }[] = [
  { id: 28, name: "Action" },
  { id: 12, name: "Adventure" },
  { id: 16, name: "Animation" },
  { id: 35, name: "Comedy" },
  { id: 80, name: "Crime" },
  { id: 99, name: "Documentary" },
  { id: 18, name: "Drama" },
  { id: 10751, name: "Family" },
  { id: 14, name: "Fantasy" },
  { id: 36, name: "History" },
  { id: 27, name: "Horror" },
  { id: 10402, name: "Music" },
  { id: 9648, name: "Mystery" },
  { id: 10764, name: "Reality" },
  { id: 10749, name: "Romance" },
  { id: 878, name: "Sci-Fi" },
  { id: 53, name: "Thriller" },
  { id: 10752, name: "War" },
  { id: 37, name: "Western" },
];

/** Known genres that are not offered in the picker but may exist in older data. */
const HIDDEN_GENRES: Record<number, string> = {
  10763: "News",
  10766: "Soap",
  10767: "Talk",
  10770: "TV Movie",
};

const GENRE_NAMES = new Map<number, string>([
  ...PREFERENCE_GENRES.map((g) => [g.id, g.name] as [number, string]),
  ...Object.entries(HIDDEN_GENRES).map(([id, name]) => [Number(id), name] as [number, string]),
]);

const SELECTABLE_GENRES = new Set(PREFERENCE_GENRES.map((g) => g.id));

const CANONICAL_GENRE: Record<number, number> = {
  10759: 28, // Action & Adventure
  10765: 878, // Sci-Fi & Fantasy
  10762: 10751, // Kids
  10768: 10752, // War & Politics
};

export function canonicalGenreId(genreId: number): number | null {
  const id = CANONICAL_GENRE[genreId] ?? genreId;
  return GENRE_NAMES.has(id) ? id : null;
}

export function isSelectableGenre(genreId: number): boolean {
  return SELECTABLE_GENRES.has(genreId);
}

export function genreName(genreId: number): string | null {
  const id = canonicalGenreId(genreId);
  return id == null ? null : GENRE_NAMES.get(id) ?? null;
}

/** Accepts plain numbers, numeric strings, and MongoDB extended JSON numbers. */
export function parseId(value: unknown): number | null {
  let raw: unknown = value;
  if (raw && typeof raw === "object") {
    const obj = raw as Record<string, unknown>;
    raw = obj.$numberLong ?? obj.$numberInt;
  }
  if (typeof raw === "string") {
    if (!/^\d+$/.test(raw.trim())) return null;
    raw = Number(raw.trim());
  }
  return typeof raw === "number" && Number.isInteger(raw) && raw > 0 ? raw : null;
}

export function normalizeIds(values: unknown): number[] {
  if (!Array.isArray(values)) return [];
  const ids = new Set<number>();
  for (const value of values) {
    const id = parseId(value);
    if (id != null) ids.add(id);
  }
  return Array.from(ids);
}

/** Canonical, de-duplicated genre IDs in their original order. */
export function normalizeGenreIds(values: unknown): number[] {
  const ids = new Set<number>();
  for (const raw of normalizeIds(values)) {
    const id = canonicalGenreId(raw);
    if (id != null) ids.add(id);
  }
  return Array.from(ids);
}

export function isMediaType(value: unknown): value is PreferredMediaType {
  return value === "movie" || value === "tv";
}

/** Valid media types in their original order. The first entry is the primary type. */
export function normalizePreferredTypes(values: unknown): PreferredMediaType[] {
  if (!Array.isArray(values)) return [];
  return Array.from(new Set(values.filter(isMediaType)));
}

export function effectivePreferredTypes(values: unknown): PreferredMediaType[] {
  const types = normalizePreferredTypes(values);
  return types.length > 0 ? types : [...ALL_MEDIA_TYPES];
}

export function normalizeContentPreferences(raw: {
  favoriteGenres?: unknown;
  dislikedGenres?: unknown;
  preferredTypes?: unknown;
} | null | undefined): ContentPreferences {
  const favoriteGenres = normalizeGenreIds(raw?.favoriteGenres);
  return {
    favoriteGenres,
    dislikedGenres: normalizeGenreIds(raw?.dislikedGenres).filter((id) => !favoriteGenres.includes(id)),
    preferredTypes: effectivePreferredTypes(raw?.preferredTypes),
  };
}

/** Whether a preference genre can produce results for at least one of the given types. */
export function genreAppliesTo(genreId: number, types: PreferredMediaType[]): boolean {
  return types.some((type) => mapGenreIdForMediaType(genreId, type).length > 0);
}

/** Returns a message when preferences can't produce recommendations. */
export function preferencesProblem(prefs: ContentPreferences): string | null {
  if (prefs.favoriteGenres.length === 0) return "Pick at least one genre.";
  if (!prefs.favoriteGenres.some((id) => genreAppliesTo(id, prefs.preferredTypes))) {
    return `None of these genres apply to ${prefs.preferredTypes[0] === "tv" ? "TV shows" : "movies"}. Pick another genre.`;
  }
  return null;
}

/**
 * Genre IDs a preference strictly stands for within one media type. Unlike the
 * discovery mapping, loose stand-ins (Horror as Mystery, Reality as Documentary)
 * are left out so they never count against a title.
 */
export function strictGenreIds(genreId: number, mediaType: PreferredMediaType): number[] {
  const id = canonicalGenreId(genreId);
  if (id == null) return [];
  if (mediaType === "movie") {
    if (id === 10763 || id === 10764 || id === 10766 || id === 10767) return [];
    return mapGenreIdForMediaType(id, "movie");
  }
  if (id === 27 || id === 53 || id === 36 || id === 10402 || id === 10770) return [];
  return mapGenreIdForMediaType(id, "tv");
}

export function countGenreOverlap(
  genreIds: number[] | null | undefined,
  preferenceGenres: number[],
  mediaType: PreferredMediaType,
  mode: "favorite" | "disliked" = "favorite"
): number {
  if (!genreIds?.length || preferenceGenres.length === 0) return 0;
  const mapped = new Set(
    mode === "favorite"
      ? mapGenresForMediaType(preferenceGenres, mediaType)
      : preferenceGenres.flatMap((id) => strictGenreIds(id, mediaType))
  );
  return genreIds.filter((id) => mapped.has(id)).length;
}

export function hasDislikedGenre(
  genreIds: number[] | null | undefined,
  dislikedGenres: number[],
  mediaType: PreferredMediaType
): boolean {
  return countGenreOverlap(genreIds, dislikedGenres, mediaType, "disliked") > 0;
}

/** Top preference genres for one media type, skipping ones that resolve to the same query. */
export function discoveryGenresFor(
  favoriteGenres: number[],
  mediaType: PreferredMediaType,
  limit: number
): number[] {
  const seen = new Set<string>();
  const picked: number[] = [];
  for (const id of favoriteGenres) {
    const mapped = mapGenreIdForMediaType(id, mediaType);
    if (mapped.length === 0) continue;
    const key = [...mapped].sort((a, b) => a - b).join("|");
    if (seen.has(key)) continue;
    seen.add(key);
    picked.push(id);
    if (picked.length >= limit) break;
  }
  return picked;
}

/**
 * Picks preferred types from signal counts. A type is only dropped when there is
 * clear evidence against it; otherwise both stay, with the stronger one first.
 */
export function inferPreferredTypes(
  counts: { movie: number; tv: number },
  options: { minSignals: number; maxMinorShare: number }
): PreferredMediaType[] {
  const movie = Math.max(0, counts.movie || 0);
  const tv = Math.max(0, counts.tv || 0);
  const total = movie + tv;
  const major: PreferredMediaType = tv > movie ? "tv" : "movie";
  const minor: PreferredMediaType = major === "tv" ? "movie" : "tv";
  const minorCount = Math.min(movie, tv);
  if (total >= options.minSignals && total > 0 && minorCount / total <= options.maxMinorShare) {
    return [major];
  }
  return [major, minor];
}

export type OnboardingChoice = {
  id: number;
  type: PreferredMediaType;
  genreIds: number[];
};

export function contentKey(item: { id: number; type: string }): string {
  return `${item.type}-${item.id}`;
}

function selectableGenres(genreIds: unknown): number[] {
  return normalizeGenreIds(genreIds).filter(isSelectableGenre);
}

function uniqueChoices(choices: OnboardingChoice[]): OnboardingChoice[] {
  const byKey = new Map<string, OnboardingChoice>();
  for (const choice of choices) byKey.set(contentKey(choice), choice);
  return Array.from(byKey.values());
}

/** Turns likes and dislikes from onboarding into saved preferences. */
export function derivePreferencesFromChoices(
  likedInput: OnboardingChoice[],
  dislikedInput: OnboardingChoice[] = []
): ContentPreferences {
  const liked = uniqueChoices(likedInput);
  const likedKeys = new Set(liked.map(contentKey));
  const disliked = uniqueChoices(dislikedInput).filter((c) => !likedKeys.has(contentKey(c)));

  const likes = new Map<number, number>();
  const dislikes = new Map<number, number>();
  const typeCounts = { movie: 0, tv: 0 };

  for (const choice of liked) {
    typeCounts[choice.type] += 1;
    for (const id of selectableGenres(choice.genreIds)) likes.set(id, (likes.get(id) ?? 0) + 1);
  }
  for (const choice of disliked) {
    for (const id of selectableGenres(choice.genreIds)) dislikes.set(id, (dislikes.get(id) ?? 0) + 1);
  }

  const ranked = Array.from(likes.entries())
    .map(([id, count]) => ({ id, count, score: count - 0.5 * (dislikes.get(id) ?? 0) }))
    .sort((a, b) => b.score - a.score || b.count - a.count);

  const positive = ranked.filter((g) => g.score > 0);
  const pool = positive.length > 0 ? positive : ranked;
  const repeated = pool.filter((g) => g.count >= 2);
  const chosen = repeated.slice(0, MAX_FAVORITE_GENRES);
  // A single repeated genre makes for a narrow feed, so top it up.
  for (const genre of pool) {
    if (chosen.length >= 3) break;
    if (!chosen.includes(genre)) chosen.push(genre);
  }
  const favoriteGenres = chosen.map((g) => g.id);

  // Disliking a title is weak evidence against its genres, so require a pattern.
  const dislikedGenres =
    liked.length === 0
      ? []
      : Array.from(dislikes.entries())
          .filter(([id, count]) => count >= 3 && !likes.has(id))
          .sort((a, b) => b[1] - a[1])
          .slice(0, 3)
          .map(([id]) => id);

  return {
    favoriteGenres,
    dislikedGenres,
    preferredTypes: inferPreferredTypes(typeCounts, { minSignals: 3, maxMinorShare: 0 }),
  };
}

/** Only same-site paths are allowed as a return destination. */
export function safeReturnPath(value: string | null | undefined): string | null {
  if (!value || !value.startsWith("/") || value.startsWith("//")) return null;
  if (/[\\\u0000-\u001f]/.test(value)) return null;
  if (/^\/(onboarding|sign-in|sign-up)(\/|\?|#|$)/.test(value)) return null;
  return value;
}

export function onboardingHref(options: { update?: boolean; returnTo?: string } = {}): string {
  const params = new URLSearchParams();
  if (options.update) params.set("update", "1");
  if (options.returnTo) params.set("returnTo", options.returnTo);
  const query = params.toString();
  return query ? `/onboarding?${query}` : "/onboarding";
}

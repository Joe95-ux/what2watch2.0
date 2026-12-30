import { contentKey, isMediaType, normalizeGenreIds, type PreferredMediaType } from "@/lib/user-preferences";

export const ONBOARDING_PHASES = 3;
export const ONBOARDING_CARDS_PER_PHASE = 10;

/** News, talk shows, and soaps dominate TMDB popularity but say little about taste. */
const EXCLUDED_GENRES = new Set([10763, 10767, 10766]);

export type OnboardingCandidate = {
  id: number;
  type: PreferredMediaType;
  genre_ids?: number[];
  poster_path?: string | null;
  vote_count?: number;
  adult?: boolean;
};

export function isOnboardingCandidate(item: OnboardingCandidate | null | undefined, minVotes = 0): boolean {
  if (!item || typeof item.id !== "number" || !isMediaType(item.type)) return false;
  if (item.adult || !item.poster_path) return false;
  if (!item.genre_ids?.length || item.genre_ids.some((id) => EXCLUDED_GENRES.has(id))) return false;
  return (item.vote_count ?? 0) >= minVotes;
}

export function dedupeCandidates<T extends OnboardingCandidate>(items: T[]): T[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    const key = contentKey(item);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function shuffle<T>(items: T[], random: () => number = Math.random): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

export function interleave<T>(a: T[], b: T[]): T[] {
  const result: T[] = [];
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if (i < a.length) result.push(a[i]);
    if (i < b.length) result.push(b[i]);
  }
  return result;
}

/** Greedily picks titles whose genres have come up least so far. */
function pickDiverse<T extends OnboardingCandidate>(items: T[], count: number, usage: Map<number, number>): T[] {
  const remaining = items.map((item) => ({ item, genres: normalizeGenreIds(item.genre_ids) }));
  const picked: T[] = [];
  while (picked.length < count && remaining.length > 0) {
    let best = 0;
    let bestCost = Infinity;
    remaining.forEach(({ genres }, index) => {
      const cost = genres.reduce((sum, id) => sum + (usage.get(id) ?? 0), 0) / Math.max(genres.length, 1);
      if (cost < bestCost) {
        bestCost = cost;
        best = index;
      }
    });
    const [{ item, genres }] = remaining.splice(best, 1);
    for (const id of genres) usage.set(id, (usage.get(id) ?? 0) + 1);
    picked.push(item);
  }
  return picked;
}

/** Builds one round: unseen titles, an even movie/TV split, and varied genres. */
export function selectOnboardingDeck<T extends OnboardingCandidate>(
  candidates: T[],
  seen: ReadonlySet<string> = new Set(),
  count = ONBOARDING_CARDS_PER_PHASE,
  random: () => number = Math.random
): T[] {
  const fresh = shuffle(
    dedupeCandidates(candidates.filter((item) => isOnboardingCandidate(item))).filter(
      (item) => !seen.has(contentKey(item))
    )
  );
  const movies = fresh.filter((item) => item.type === "movie");
  const shows = fresh.filter((item) => item.type === "tv");

  const half = Math.ceil(count / 2);
  let movieCount = Math.min(movies.length, half);
  const showCount = Math.min(shows.length, count - movieCount);
  movieCount = Math.min(movies.length, count - showCount);

  const usage = new Map<number, number>();
  return interleave(pickDiverse(movies, movieCount, usage), pickDiverse(shows, showCount, usage));
}

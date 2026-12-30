import {
  countGenreOverlap,
  derivePreferencesFromChoices,
  discoveryGenresFor,
  normalizeGenreIds,
  onboardingHref,
  preferencesProblem,
  safeReturnPath,
  type OnboardingChoice,
} from "@/lib/user-preferences";
import { parsePreferencesUpdate, resolveGenreConflicts } from "@/lib/user-preferences-update";
import {
  calculateGenrePreferences,
  calculatePreferredTypes,
  mergePreferences,
  type BehaviorData,
  type ContentItem,
} from "@/lib/preferences-calculator";
import { calculateContentMatchPercent } from "@/lib/content-match-percent";
import { selectOnboardingDeck, type OnboardingCandidate } from "@/lib/onboarding-content";
import { fetchPersonalizedContent, withoutDislikedGenres } from "@/lib/personalized-content";

const choice = (id: number, type: "movie" | "tv", ...genreIds: number[]): OnboardingChoice => ({ id, type, genreIds });
const now = new Date("2026-12-01");
const item = (tmdbId: number, mediaType: "movie" | "tv", ...genreIds: number[]): ContentItem => ({
  tmdbId,
  mediaType,
  genreIds,
  createdAt: now,
});
const behavior = (partial: Partial<BehaviorData>): BehaviorData => ({
  favorites: [],
  recentlyViewed: [],
  reviews: [],
  playlistItems: [],
  ...partial,
});

describe("preference normalization", () => {
  it("merges equivalent movie and TV genres and drops junk", () => {
    expect(normalizeGenreIds([10759, 28, "18", { $numberInt: "35" }, 999999, null, "abc"])).toEqual([28, 18, 35]);
  });

  it("matches preferences across media types", () => {
    expect(countGenreOverlap([10759], [28], "tv")).toBe(1);
    expect(countGenreOverlap([878], [10765], "movie")).toBe(1);
    expect(countGenreOverlap([99], [10764], "movie", "disliked")).toBe(0);
    expect(countGenreOverlap([9648], [27], "tv", "disliked")).toBe(0);
  });

  it("skips duplicate and unusable discovery genres", () => {
    expect(discoveryGenresFor([10749, 28, 12, 35], "tv", 5)).toEqual([28, 35]);
  });

  it("flags preferences that cannot produce results", () => {
    expect(preferencesProblem({ favoriteGenres: [], dislikedGenres: [], preferredTypes: ["tv"] })).toBeTruthy();
    expect(preferencesProblem({ favoriteGenres: [10749], dislikedGenres: [], preferredTypes: ["tv"] })).toBeTruthy();
    expect(preferencesProblem({ favoriteGenres: [10749], dislikedGenres: [], preferredTypes: ["movie"] })).toBeNull();
  });

  it("only accepts same-site return paths", () => {
    expect(safeReturnPath("/settings?section=preferences")).toBe("/settings?section=preferences");
    for (const bad of ["https://evil.com", "//evil.com", "/\\evil.com", "/onboarding?update=1", "", null]) {
      expect(safeReturnPath(bad)).toBeNull();
    }
    expect(onboardingHref({ update: true, returnTo: "/browse" })).toBe("/onboarding?update=1&returnTo=%2Fbrowse");
  });
});

describe("onboarding choices", () => {
  it("keeps both types when the user likes a mix", () => {
    const prefs = derivePreferencesFromChoices([
      choice(1, "movie", 28),
      choice(2, "movie", 28),
      choice(3, "movie", 35),
      choice(1, "tv", 10759),
    ]);
    expect(prefs.preferredTypes).toEqual(["movie", "tv"]);
    expect(prefs.favoriteGenres).toEqual([28, 35]);
  });

  it("narrows to one type only with enough evidence", () => {
    expect(derivePreferencesFromChoices([choice(1, "tv", 18)]).preferredTypes).toEqual(["tv", "movie"]);
    const three = [1, 2, 3].map((id) => choice(id, "tv", 18));
    expect(derivePreferencesFromChoices(three).preferredTypes).toEqual(["tv"]);
  });

  it("infers dislikes only from a consistent pattern", () => {
    const liked = [choice(1, "movie", 35)];
    const disliked = [2, 3, 4].map((id) => choice(id, "movie", 27, 35));
    const prefs = derivePreferencesFromChoices(liked, disliked);
    expect(prefs.dislikedGenres).toEqual([27]);
    expect(prefs.favoriteGenres).toEqual([35]);
    expect(derivePreferencesFromChoices([], disliked).dislikedGenres).toEqual([]);
  });
});

describe("preferences update parsing", () => {
  it("includes only the provided fields", () => {
    expect(parsePreferencesUpdate({ selectedProviders: [8, 8, 337] })).toEqual({
      ok: true,
      update: { selectedProviders: [8, 337] },
    });
  });

  it("rejects invalid input", () => {
    for (const body of [null, [], {}, { favoriteGenres: "28" }, { favoriteGenres: [1.5] }, { preferredTypes: ["book"] }, { onboardingCompleted: "yes" }, { primaryColor: "pink" }]) {
      expect(parsePreferencesUpdate(body).ok).toBe(false);
    }
  });

  it("keeps liked and disliked genres disjoint", () => {
    expect(resolveGenreConflicts({ favoriteGenres: [28] }, { dislikedGenres: [10759, 27] })).toEqual({
      favoriteGenres: [28],
      dislikedGenres: [27],
    });
    expect(resolveGenreConflicts({ favoriteGenres: [28], dislikedGenres: [28] }, null).dislikedGenres).toEqual([]);
  });
});

describe("behavior-based preferences", () => {
  it("combines movie and TV genres", () => {
    const data = behavior({ favorites: [item(1, "movie", 35), item(2, "movie", 28), item(3, "tv", 10759)] });
    expect(calculateGenrePreferences(data, now)).toEqual([28, 35]);
  });

  it("does not exclude a type after one favorite", () => {
    expect(calculatePreferredTypes(behavior({ favorites: [item(1, "movie", 28)] }), now)).toEqual(["movie", "tv"]);
  });

  it("preserves saved preferences when there is no genre data", () => {
    const saved = { favoriteGenres: [27, 53], preferredTypes: ["tv"] };
    expect(mergePreferences(saved, behavior({ favorites: [item(1, "movie")] }), now)).toEqual(saved);
  });

  it("adds new genres without displacing saved ones or re-adding dislikes", () => {
    const saved = { favoriteGenres: [27, 53], dislikedGenres: [35], preferredTypes: ["movie", "tv"] };
    const merged = mergePreferences(saved, behavior({ favorites: [item(1, "movie", 16, 35)] }), now);
    expect(merged.favoriteGenres).toEqual([27, 53, 16]);
  });

  it("settles on a stable result", () => {
    const data = behavior({
      favorites: [item(1, "movie", 16, 35), item(2, "movie", 16), item(3, "movie", 80), item(4, "tv", 18)],
    });
    let state = { favoriteGenres: [27, 53, 35, 99], preferredTypes: ["movie", "tv"] as string[] };
    for (let i = 0; i < 5; i++) state = mergePreferences(state, data, now);
    expect(mergePreferences(state, data, now)).toEqual(state);
  });

  it("widens a single saved type when activity shows interest in the other", () => {
    const data = behavior({ favorites: [1, 2, 3].map((id) => item(id, "tv", 18)) });
    expect(mergePreferences({ favoriteGenres: [18], preferredTypes: ["movie"] }, data, now).preferredTypes).toEqual([
      "movie",
      "tv",
    ]);
  });
});

it("scores cross-type genre matches", () => {
  const base = { genreIds: [10765], mediaType: "tv" as const, dislikedGenres: [], preferredTypes: [] };
  expect(calculateContentMatchPercent({ ...base, favoriteGenres: [878] })).toBeGreaterThan(
    calculateContentMatchPercent({ ...base, favoriteGenres: [35] })
  );
});

describe("onboarding deck", () => {
  const make = (type: "movie" | "tv", count: number, offset = 0): OnboardingCandidate[] =>
    Array.from({ length: count }, (_, i) => ({
      id: offset + i + 1,
      type,
      genre_ids: [[28, 35, 18, 80, 16, 99][i % 6]],
      poster_path: "/p.jpg",
    }));

  it("balances types and skips seen and duplicate titles", () => {
    const pool = [...make("movie", 20), ...make("movie", 5), ...make("tv", 8)];
    const seen = new Set(["movie-1", "tv-1"]);
    const deck = selectOnboardingDeck(pool, seen);
    expect(deck).toHaveLength(10);
    expect(deck.filter((c) => c.type === "tv")).toHaveLength(5);
    const keys = deck.map((c) => `${c.type}-${c.id}`);
    expect(new Set(keys).size).toBe(10);
    expect(keys.some((k) => seen.has(k))).toBe(false);
  });

  it("fills from the other type when one runs short", () => {
    expect(selectOnboardingDeck([...make("movie", 20), ...make("tv", 2)])).toHaveLength(10);
  });

  it("drops talk shows and titles without posters", () => {
    expect(
      selectOnboardingDeck([
        { id: 1, type: "tv", genre_ids: [10767], poster_path: "/p.jpg" },
        { id: 2, type: "movie", genre_ids: [28], poster_path: null },
      ])
    ).toEqual([]);
  });
});

describe("personalized content", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("mixes genres and types and fetches each query once", async () => {
    const urls: string[] = [];
    vi.stubGlobal("fetch", async (url: string) => {
      urls.push(url);
      const params = new URL(url, "http://x").searchParams;
      const genre = Number(params.get("genre"));
      const isMovie = params.get("type") === "movie";
      const results = [1, 2, 3].map((n) => ({
        id: genre * 10 + n,
        ...(isMovie ? { title: "M" } : { name: "T" }),
        poster_path: "/p.jpg",
        genre_ids: [genre],
        popularity: isMovie ? 1000 : 1,
      }));
      return new Response(JSON.stringify({ results }));
    });
    const items = await fetchPersonalizedContent([28, 12], ["movie", "tv"]);
    expect(urls).toHaveLength(3);
    expect(items.slice(0, 4).map((i) => ("title" in i ? "movie" : "tv"))).toEqual(["movie", "tv", "movie", "tv"]);
    expect(withoutDislikedGenres(items, [12]).every((i) => !i.genre_ids.includes(12))).toBe(true);
  });

  it("throws when every request fails", async () => {
    vi.stubGlobal("fetch", async () => new Response("{}", { status: 502 }));
    await expect(fetchPersonalizedContent([28], ["movie"])).rejects.toThrow();
  });
});

import { NextRequest, NextResponse } from "next/server";
import {
  getPopularMovies,
  getPopularTV,
  getTopRatedMovies,
  getTopRatedTV,
  discoverMovies,
  discoverTV,
  TMDBMovie,
  TMDBSeries,
} from "@/lib/tmdb";
import { dedupeCandidates, interleave, isOnboardingCandidate, ONBOARDING_PHASES } from "@/lib/onboarding-content";

type OnboardingItem = (TMDBMovie & { type: "movie" }) | (TMDBSeries & { type: "tv" });

// Genres that popular and top-rated lists tend to underrepresent.
const DIVERSE_MOVIE_GENRES = [27, 10749, 99, 16, 14, 36, 37, 10402];
const DIVERSE_TV_GENRES = [10765, 9648, 10764, 10751, 80, 10768, 99, 35];

const POOL_PER_TYPE = 30;
const TIMEOUT_MS = 15000;

type Source = Promise<OnboardingItem[]>;

const movies = (request: Promise<{ results: TMDBMovie[] }>, minVotes: number, limit = 20): Source =>
  request.then((res) =>
    (res.results ?? [])
      .map((m) => ({ ...m, type: "movie" as const }))
      .filter((m) => isOnboardingCandidate(m, minVotes))
      .slice(0, limit)
  );

const shows = (request: Promise<{ results: TMDBSeries[] }>, minVotes: number, limit = 20): Source =>
  request.then((res) =>
    (res.results ?? [])
      .map((t) => ({ ...t, type: "tv" as const }))
      .filter((t) => isOnboardingCandidate(t, minVotes))
      .slice(0, limit)
  );

function sourcesFor(phase: number): Source[] {
  if (phase === 1) {
    return [1, 2, 3].flatMap((page) => [
      movies(getPopularMovies(page), 200),
      shows(getPopularTV(page), 100),
    ]);
  }
  if (phase === 2) {
    return [1, 2].flatMap((page) => [
      movies(getTopRatedMovies(page), 1000),
      shows(getTopRatedTV(page), 500),
    ]);
  }
  const discover = { page: 1, sortBy: "popularity.desc", minRating: 6.5 };
  return [
    ...DIVERSE_MOVIE_GENRES.map((genre) =>
      movies(discoverMovies({ ...discover, genre, minVoteCount: 500 }), 500, 6)
    ),
    ...DIVERSE_TV_GENRES.map((genre) =>
      shows(discoverTV({ ...discover, genre, minVoteCount: 150 }), 150, 6)
    ),
  ];
}

/** Takes one title from each source in turn so no single genre fills the pool. */
function roundRobin(groups: OnboardingItem[][]): OnboardingItem[] {
  const longest = Math.max(0, ...groups.map((g) => g.length));
  const result: OnboardingItem[] = [];
  for (let i = 0; i < longest; i++) {
    for (const group of groups) if (group[i]) result.push(group[i]);
  }
  return result;
}

function unavailable() {
  return NextResponse.json(
    { results: [], error: "Could not load titles right now" },
    { status: 503, headers: { "Cache-Control": "no-store" } }
  );
}

export async function GET(request: NextRequest) {
  const phase = Number(request.nextUrl.searchParams.get("phase") || "1");
  if (!Number.isInteger(phase) || phase < 1 || phase > ONBOARDING_PHASES) {
    return NextResponse.json({ error: "Invalid phase" }, { status: 400 });
  }

  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("Request timeout")), TIMEOUT_MS);
    });
    const settled = await Promise.allSettled(sourcesFor(phase).map((source) => Promise.race([source, timeout])));
    const groups = settled.flatMap((s) => (s.status === "fulfilled" ? [s.value] : []));

    const pool = dedupeCandidates(roundRobin(groups));
    const moviePool = pool.filter((item) => item.type === "movie").slice(0, POOL_PER_TYPE);
    const tvPool = pool.filter((item) => item.type === "tv").slice(0, POOL_PER_TYPE);
    const results = interleave<OnboardingItem>(moviePool, tvPool);

    if (results.length === 0) {
      console.error("Onboarding content API: no titles available for phase", phase);
      return unavailable();
    }

    const complete = groups.length === settled.length && moviePool.length > 0 && tvPool.length > 0;
    return NextResponse.json(
      { results },
      {
        headers: {
          "Cache-Control": complete ? "public, s-maxage=3600, stale-while-revalidate=86400" : "no-store",
        },
      }
    );
  } catch (error) {
    console.error("Onboarding content API error:", error);
    return unavailable();
  } finally {
    clearTimeout(timer);
  }
}

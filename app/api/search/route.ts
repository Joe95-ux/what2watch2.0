import { NextRequest, NextResponse } from "next/server";
import {
  searchMovies,
  searchTV,
  searchPerson,
  discoverMovies,
  discoverTV,
  getMovieDetails,
  getTVDetails,
  getMovieWatchProviders,
  getTVWatchProviders,
  TMDBResponse,
  TMDBMovie,
  TMDBSeries,
  TMDBSearchPersonResponse,
} from "@/lib/tmdb";
import { mapGenresForMediaType } from "@/lib/genre-map";

type SearchType = "movie" | "tv" | "person" | "all";
type SearchItem = TMDBMovie | TMDBSeries;

interface ErrorResponse {
  error: string;
}

const TMDB_PAGE_SIZE = 20;
const QUERY_FILTER_SEARCH_PAGES = 5;

function tmdbPagesForLogicalPage(logicalPage: number, resultsPerPage: number): number[] {
  const pagesPerLogical = Math.ceil(resultsPerPage / TMDB_PAGE_SIZE);
  const start = (logicalPage - 1) * pagesPerLogical + 1;
  return Array.from({ length: pagesPerLogical }, (_, i) => start + i);
}

function interleaveMovieAndTv(
  movieResults: TMDBMovie[],
  tvResults: TMDBSeries[],
): SearchItem[] {
  const interleaved: SearchItem[] = [];
  const maxLen = Math.max(movieResults.length, tvResults.length);
  for (let i = 0; i < maxLen; i++) {
    if (i < movieResults.length) interleaved.push(movieResults[i]);
    if (i < tvResults.length) interleaved.push(tvResults[i]);
  }
  return interleaved;
}

function buildPagedResponse(
  items: SearchItem[],
  logicalPage: number,
  resultsPerPage: number,
  totalResults: number,
): TMDBResponse<SearchItem> {
  return {
    page: logicalPage,
    results: items.slice(0, resultsPerPage),
    total_pages: Math.max(1, Math.ceil(totalResults / resultsPerPage)),
    total_results: totalResults,
  };
}

function itemMediaType(item: SearchItem): "movie" | "tv" {
  return "title" in item ? "movie" : "tv";
}

function itemKey(item: SearchItem) {
  return `${itemMediaType(item)}-${item.id}`;
}

function itemYear(item: SearchItem) {
  const date = "release_date" in item ? item.release_date : item.first_air_date;
  if (!date) return null;
  const year = Number(date.slice(0, 4));
  return Number.isFinite(year) ? year : null;
}

function parseYearParam(yearParam: string | null) {
  let year: number | undefined;
  let yearFrom: number | undefined;
  let yearTo: number | undefined;
  if (!yearParam) return { year, yearFrom, yearTo };

  if (yearParam.includes("-")) {
    const [fromRaw, toRaw] = yearParam.split("-");
    const from = parseInt((fromRaw || "").trim(), 10);
    const to = parseInt((toRaw || "").trim(), 10);
    if (!isNaN(from)) yearFrom = from;
    if (!isNaN(to)) yearTo = to;
  } else {
    const parsedYear = parseInt(yearParam, 10);
    if (!isNaN(parsedYear)) year = parsedYear;
  }
  return { year, yearFrom, yearTo };
}

function matchesYear(
  item: SearchItem,
  year?: number,
  yearFrom?: number,
  yearTo?: number
) {
  const value = itemYear(item);
  if (value == null) return false;
  if (year != null) return value === year;
  if (yearFrom != null && value < yearFrom) return false;
  if (yearTo != null && value > yearTo) return false;
  return true;
}

function matchesGenre(item: SearchItem, genreIds: number[] | null) {
  if (!genreIds || genreIds.length === 0) return true;
  const mapped = mapGenresForMediaType(genreIds, itemMediaType(item));
  if (mapped.length === 0) return false;
  return (item.genre_ids || []).some((id) => mapped.includes(id));
}

function sortItems(items: SearchItem[], sortBy: string) {
  const sorted = [...items];
  sorted.sort((a, b) => {
    if (sortBy === "popularity.desc") {
      return (b.popularity || 0) - (a.popularity || 0);
    }
    if (sortBy === "vote_average.desc") {
      return (b.vote_average || 0) - (a.vote_average || 0);
    }
    if (sortBy === "release_date.desc" || sortBy === "first_air_date.desc") {
      const aDate = "release_date" in a ? a.release_date : a.first_air_date;
      const bDate = "release_date" in b ? b.release_date : b.first_air_date;
      return (bDate || "").localeCompare(aDate || "");
    }
    if (sortBy === "release_date.asc" || sortBy === "first_air_date.asc") {
      const aDate = "release_date" in a ? a.release_date : a.first_air_date;
      const bDate = "release_date" in b ? b.release_date : b.first_air_date;
      return (aDate || "").localeCompare(bDate || "");
    }
    return 0;
  });
  return sorted;
}

async function itemRuntime(item: SearchItem) {
  if (itemMediaType(item) === "movie") {
    const details = await getMovieDetails(item.id);
    return details.runtime || 0;
  }
  const details = await getTVDetails(item.id);
  const episodeRuntime = details.episode_run_time?.[0];
  return episodeRuntime || 0;
}

async function itemHasWatchProvider(item: SearchItem, providerId: number, region: string) {
  const data =
    itemMediaType(item) === "movie"
      ? await getMovieWatchProviders(item.id)
      : await getTVWatchProviders(item.id);
  const regionData = data.results?.[region];
  if (!regionData) return false;
  const offers = [
    ...(regionData.flatrate || []),
    ...(regionData.rent || []),
    ...(regionData.buy || []),
    ...(((regionData as { free?: typeof regionData.flatrate; ads?: typeof regionData.flatrate }).free) || []),
    ...(((regionData as { free?: typeof regionData.flatrate; ads?: typeof regionData.flatrate }).ads) || []),
  ];
  return offers.some((provider) => provider.provider_id === providerId);
}

async function mapInBatches<T, R>(items: T[], batchSize: number, mapper: (item: T) => Promise<R>) {
  const results: R[] = [];
  for (let i = 0; i < items.length; i += batchSize) {
    const batch = items.slice(i, i + batchSize);
    results.push(...(await Promise.all(batch.map(mapper))));
  }
  return results;
}

export async function GET(request: NextRequest): Promise<NextResponse<TMDBResponse<SearchItem> | TMDBSearchPersonResponse | ErrorResponse>> {
  try {
    const searchParams = request.nextUrl.searchParams;
    const query = searchParams.get("query");
    const type = (searchParams.get("type") || "all") as SearchType;
    const pageParam = searchParams.get("page");
    const page = pageParam ? parseInt(pageParam, 10) : 1;
    const genreParam = searchParams.get("genre");
    const genre = genreParam
      ? genreParam.split(",").map(id => parseInt(id, 10)).filter(id => !isNaN(id))
      : null;
    const { year, yearFrom, yearTo } = parseYearParam(searchParams.get("year"));
    const minRating = searchParams.get("minRating");
    const sortBy = searchParams.get("sortBy") || "popularity.desc";
    const runtimeMinParam = searchParams.get("runtimeMin");
    const runtimeMaxParam = searchParams.get("runtimeMax");
    const runtimeMin = runtimeMinParam ? parseInt(runtimeMinParam, 10) : undefined;
    const runtimeMax = runtimeMaxParam ? parseInt(runtimeMaxParam, 10) : undefined;
    const withOriginCountry = searchParams.get("withOriginCountry") || undefined;
    const watchProviderParam = searchParams.get("watchProvider");
    const watchProvider = watchProviderParam ? parseInt(watchProviderParam, 10) : undefined;
    const watchRegion = searchParams.get("watchRegion") || "US";
    const pageSizeParam = searchParams.get("pageSize");
    const parsedPageSize = pageSizeParam ? parseInt(pageSizeParam, 10) : 30;
    const RESULTS_PER_PAGE =
      Number.isFinite(parsedPageSize) && parsedPageSize > 0
        ? Math.min(parsedPageSize, 60)
        : 30;

    const hasQuery = !!(query && query.trim().length > 0);
    const hasWatchProvider = watchProvider !== undefined && !isNaN(watchProvider);
    const hasFilters = !!(
      (genre && genre.length > 0) ||
      year ||
      yearFrom ||
      yearTo ||
      minRating ||
      runtimeMin !== undefined ||
      runtimeMax !== undefined ||
      withOriginCountry ||
      hasWatchProvider
    );
    const hasSortBy = !!(sortBy && sortBy !== "popularity.desc");

    if (isNaN(page) || page < 1) {
      return NextResponse.json(
        { error: "Invalid page parameter" },
        { status: 400 }
      );
    }

    const timeoutPromise = new Promise<never>((_, reject) => {
      setTimeout(() => reject(new Error("Request timeout")), 20000);
    });

    let results: TMDBResponse<SearchItem> | TMDBSearchPersonResponse;

    try {
      if (type === "person" && query) {
        results = await Promise.race([searchPerson(query, page), timeoutPromise]);
      } else if (hasQuery && (hasFilters || hasSortBy)) {
        const tmdbPages = Array.from({ length: QUERY_FILTER_SEARCH_PAGES }, (_, i) => i + 1);
        let searched: SearchItem[] = [];

        if (type === "movie") {
          const moviePages = await Promise.race([
            Promise.all(tmdbPages.map((tmdbPage) => searchMovies(query!, tmdbPage))),
            timeoutPromise,
          ]);
          searched = moviePages.flatMap((res) => res.results || []);
        } else if (type === "tv") {
          const tvPages = await Promise.race([
            Promise.all(tmdbPages.map((tmdbPage) => searchTV(query!, tmdbPage))),
            timeoutPromise,
          ]);
          searched = tvPages.flatMap((res) => res.results || []);
        } else {
          const [moviePages, tvPages] = await Promise.race([
            Promise.all([
              Promise.all(tmdbPages.map((tmdbPage) => searchMovies(query!, tmdbPage))),
              Promise.all(tmdbPages.map((tmdbPage) => searchTV(query!, tmdbPage))),
            ]),
            timeoutPromise,
          ]);
          searched = interleaveMovieAndTv(
            moviePages.flatMap((res) => res.results || []),
            tvPages.flatMap((res) => res.results || []),
          );
        }

        const seen = new Set<string>();
        let filtered = searched.filter((item) => {
          const key = itemKey(item);
          if (seen.has(key)) return false;
          seen.add(key);
          if (!matchesGenre(item, genre)) return false;
          if ((year || yearFrom || yearTo) && !matchesYear(item, year, yearFrom, yearTo)) return false;
          if (minRating && (item.vote_average || 0) < parseFloat(minRating)) return false;
          if ((sortBy === "release_date.desc" || sortBy === "release_date.asc") && (item.vote_count || 0) < 50) return false;
          if (withOriginCountry) {
            const origin = (item as { origin_country?: string[] }).origin_country;
            if (origin && !origin.includes(withOriginCountry)) return false;
          }
          return true;
        });

        if (runtimeMin !== undefined || runtimeMax !== undefined) {
          const runtimeChecks = await Promise.race([
            mapInBatches(filtered, 8, async (item) => {
              const runtime = await itemRuntime(item);
              if (!runtime) return null;
              if (runtimeMin !== undefined && runtime < runtimeMin) return null;
              if (runtimeMax !== undefined && runtime > runtimeMax) return null;
              return item;
            }),
            timeoutPromise,
          ]);
          filtered = runtimeChecks.filter((item): item is SearchItem => item != null);
        }

        if (hasWatchProvider) {
          const providerChecks = await Promise.race([
            mapInBatches(filtered, 8, async (item) =>
              (await itemHasWatchProvider(item, watchProvider!, watchRegion)) ? item : null
            ),
            timeoutPromise,
          ]);
          filtered = providerChecks.filter((item): item is SearchItem => item != null);
        }

        if (hasSortBy) {
          filtered = sortItems(filtered, sortBy);
        }

        const startIndex = (page - 1) * RESULTS_PER_PAGE;
        results = {
          page,
          results: filtered.slice(startIndex, startIndex + RESULTS_PER_PAGE),
          total_pages: Math.max(1, Math.ceil(filtered.length / RESULTS_PER_PAGE)),
          total_results: filtered.length,
        };
      } else if (hasQuery) {
        const tmdbPages = tmdbPagesForLogicalPage(page, RESULTS_PER_PAGE);
        if (type === "movie") {
          const moviePages = await Promise.race([
            Promise.all(tmdbPages.map((tmdbPage) => searchMovies(query!, tmdbPage))),
            timeoutPromise,
          ]);
          const merged = moviePages.flatMap((res) => res.results || []);
          const total = moviePages[0]?.total_results ?? 0;
          results = buildPagedResponse(merged, page, RESULTS_PER_PAGE, total);
        } else if (type === "tv") {
          const tvPages = await Promise.race([
            Promise.all(tmdbPages.map((tmdbPage) => searchTV(query!, tmdbPage))),
            timeoutPromise,
          ]);
          const merged = tvPages.flatMap((res) => res.results || []);
          const total = tvPages[0]?.total_results ?? 0;
          results = buildPagedResponse(merged, page, RESULTS_PER_PAGE, total);
        } else {
          const [moviePages, tvPages] = await Promise.race([
            Promise.all([
              Promise.all(tmdbPages.map((tmdbPage) => searchMovies(query!, tmdbPage))),
              Promise.all(tmdbPages.map((tmdbPage) => searchTV(query!, tmdbPage))),
            ]),
            timeoutPromise,
          ]);
          const movieResults = moviePages.flatMap((res) => res.results || []);
          const tvResults = tvPages.flatMap((res) => res.results || []);
          const total = (moviePages[0]?.total_results ?? 0) + (tvPages[0]?.total_results ?? 0);
          results = buildPagedResponse(
            interleaveMovieAndTv(movieResults, tvResults),
            page,
            RESULTS_PER_PAGE,
            total,
          );
        }
      } else {
        const dateSort = sortBy === "release_date.desc" || sortBy === "release_date.asc" || sortBy === "first_air_date.desc" || sortBy === "first_air_date.asc";
        const baseFilterProps = {
          ...(genre && genre.length === 1 && { genre: genre[0] }),
          ...(year && { year }),
          ...(yearFrom && { yearFrom }),
          ...(yearTo && { yearTo }),
          ...(minRating && { minRating: parseFloat(minRating) }),
          ...(runtimeMin !== undefined && { runtimeMin }),
          ...(runtimeMax !== undefined && { runtimeMax }),
          ...(withOriginCountry && { withOriginCountry }),
          ...(hasWatchProvider && { with_watch_providers: String(watchProvider), watch_region: watchRegion }),
          ...(dateSort && { minVoteCount: 50 }),
          sortBy,
        };

        if (genre && genre.length > 1) {
          const pagesToFetch = Math.min(5, Math.max(2, page + 1));
          const genrePages = Array.from({ length: pagesToFetch }, (_, i) => i + 1);
          const genreSearches = genre.flatMap((genreId) =>
            genrePages.map((genrePage) => {
              const filters = { ...baseFilterProps, genre: genreId, page: genrePage };
              if (type === "movie") return discoverMovies(filters);
              if (type === "tv") return discoverTV(filters);
              return Promise.all([discoverMovies(filters), discoverTV(filters)]);
            })
          );

          const allResults = await Promise.race([
            Promise.all(genreSearches),
            timeoutPromise,
          ]);

          const seenIds = new Set<string>();
          const combinedResults: SearchItem[] = [];

          for (const result of allResults) {
            const items = Array.isArray(result)
              ? [...result[0].results, ...result[1].results]
              : result.results;
            items.forEach((item) => {
              const key = itemKey(item);
              if (!seenIds.has(key)) {
                seenIds.add(key);
                combinedResults.push(item);
              }
            });
          }

          const sorted = sortItems(combinedResults, sortBy);
          const startIndex = (page - 1) * RESULTS_PER_PAGE;
          results = {
            page,
            results: sorted.slice(startIndex, startIndex + RESULTS_PER_PAGE),
            total_pages: Math.max(1, Math.ceil(sorted.length / RESULTS_PER_PAGE)),
            total_results: sorted.length,
          };
        } else if (RESULTS_PER_PAGE > 20) {
          const tmdbPagesPerLogicalPage = Math.ceil(RESULTS_PER_PAGE / 20);
          const tmdbStartPage = (page - 1) * tmdbPagesPerLogicalPage + 1;
          const tmdbPages = Array.from({ length: tmdbPagesPerLogicalPage }, (_, i) => tmdbStartPage + i);
          if (type === "movie") {
            const moviePages = await Promise.race([
              Promise.all(tmdbPages.map((tmdbPage) => discoverMovies({ ...baseFilterProps, page: tmdbPage }))),
              timeoutPromise,
            ]);
            const merged = moviePages.flatMap((res) => res.results || []);
            const total = moviePages[0]?.total_results ?? 0;
            results = {
              page,
              results: merged.slice(0, RESULTS_PER_PAGE),
              total_pages: Math.ceil(total / RESULTS_PER_PAGE) || 1,
              total_results: total,
            };
          } else if (type === "tv") {
            const tvPages = await Promise.race([
              Promise.all(tmdbPages.map((tmdbPage) => discoverTV({ ...baseFilterProps, page: tmdbPage }))),
              timeoutPromise,
            ]);
            const merged = tvPages.flatMap((res) => res.results || []);
            const total = tvPages[0]?.total_results ?? 0;
            results = {
              page,
              results: merged.slice(0, RESULTS_PER_PAGE),
              total_pages: Math.ceil(total / RESULTS_PER_PAGE) || 1,
              total_results: total,
            };
          } else {
            const [moviePages, tvPages] = await Promise.race([
              Promise.all([
                Promise.all(tmdbPages.map((tmdbPage) => discoverMovies({ ...baseFilterProps, page: tmdbPage }))),
                Promise.all(tmdbPages.map((tmdbPage) => discoverTV({ ...baseFilterProps, page: tmdbPage }))),
              ]),
              timeoutPromise,
            ]);
            const movieResults = moviePages.flatMap((res) => res.results || []);
            const tvResults = tvPages.flatMap((res) => res.results || []);
            const total = (moviePages[0]?.total_results ?? 0) + (tvPages[0]?.total_results ?? 0);
            results = buildPagedResponse(
              interleaveMovieAndTv(movieResults, tvResults),
              page,
              RESULTS_PER_PAGE,
              total,
            );
          }
        } else {
          const filters = { page, ...baseFilterProps };
          if (type === "movie") {
            const movieResults = await Promise.race([discoverMovies(filters), timeoutPromise]);
            results = {
              ...movieResults,
              page,
              results: (movieResults.results || []).slice(0, RESULTS_PER_PAGE),
            };
          } else if (type === "tv") {
            const tvResults = await Promise.race([discoverTV(filters), timeoutPromise]);
            results = {
              ...tvResults,
              page,
              results: (tvResults.results || []).slice(0, RESULTS_PER_PAGE),
            };
          } else {
            const [movies, tv] = await Promise.race([
              Promise.all([discoverMovies(filters), discoverTV(filters)]),
              timeoutPromise,
            ]);
            const total = movies.total_results + tv.total_results;
            results = buildPagedResponse(
              interleaveMovieAndTv(movies.results, tv.results),
              page,
              RESULTS_PER_PAGE,
              total,
            );
          }
        }
      }
    } catch (error) {
      const isTimeout = error instanceof Error && (
        error.message.includes("timeout") ||
        error.message.includes("Request timeout") ||
        error.message.includes("ETIMEDOUT") ||
        error.name === "AbortError"
      );

      console.warn(`Search API ${isTimeout ? "timeout" : "error"}:`, error);
      return NextResponse.json(
        { error: isTimeout ? "Search timed out" : "Search failed" },
        { status: isTimeout ? 504 : 502 }
      );
    }

    return NextResponse.json(results, {
      headers: {
        "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=86400",
      },
    });
  } catch (error) {
    console.error("Search API error:", error);
    return NextResponse.json({ error: "Search failed" }, { status: 500 });
  }
}

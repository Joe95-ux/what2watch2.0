import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { db } from "@/lib/db";
import { getContentGenreIds } from "@/lib/tmdb";
import { mergePreferences, type BehaviorData, type ContentItem } from "@/lib/preferences-calculator";
import { isMediaType, type PreferredMediaType } from "@/lib/user-preferences";

const FETCH_CONCURRENCY = 8;
const FETCH_BUDGET_MS = 15000;
const GENRE_CACHE_LIMIT = 5000;
const genreCache = new Map<string, number[]>();

type Row = { tmdbId: number; mediaType: string; createdAt: Date; rating?: number };

const rowKey = (row: { tmdbId: number; mediaType: string }) => `${row.mediaType}-${row.tmdbId}`;

async function lookupGenres(mediaType: PreferredMediaType, tmdbId: number): Promise<number[]> {
  const key = rowKey({ tmdbId, mediaType });
  const cached = genreCache.get(key);
  if (cached) return cached;
  const genres = await getContentGenreIds(mediaType, tmdbId);
  if (genreCache.size >= GENRE_CACHE_LIMIT) {
    const oldest = genreCache.keys().next().value;
    if (oldest !== undefined) genreCache.delete(oldest);
  }
  genreCache.set(key, genres);
  return genres;
}

/**
 * Recalculate user preferences based on their recent behavior.
 * Called in the background after a favorite is added.
 */
export async function POST(): Promise<NextResponse<{ success: boolean; preferences?: unknown } | { error: string }>> {
  try {
    const { userId } = await auth();

    if (!userId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const user = await db.user.findUnique({
      where: { clerkId: userId },
      select: { id: true },
    });

    if (!user) {
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    }

    const select = { tmdbId: true, mediaType: true, createdAt: true } as const;
    const orderBy = { createdAt: "desc" } as const;
    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

    const [favorites, reviews, playlistItems, viewed] = await Promise.all([
      db.favorite.findMany({ where: { userId: user.id }, select, orderBy, take: 30 }),
      db.review.findMany({
        where: { userId: user.id, rating: { gte: 7 } },
        select: { ...select, rating: true },
        orderBy,
        take: 15,
      }),
      db.playlistItem.findMany({ where: { playlist: { userId: user.id } }, select, orderBy, take: 15 }),
      db.recentlyViewed.findMany({
        where: { userId: user.id, viewedAt: { gte: thirtyDaysAgo } },
        select: { tmdbId: true, mediaType: true, viewedAt: true },
        orderBy: { viewedAt: "desc" },
        take: 15,
      }),
    ]);
    const recentlyViewed: Row[] = viewed.map((v) => ({
      tmdbId: v.tmdbId,
      mediaType: v.mediaType,
      createdAt: v.viewedAt,
    }));

    // Strongest signals first, so they are covered if the time budget runs out.
    const queue = new Map<string, Row>();
    for (const row of [...favorites, ...reviews, ...playlistItems, ...recentlyViewed] as Row[]) {
      if (isMediaType(row.mediaType) && !queue.has(rowKey(row))) queue.set(rowKey(row), row);
    }
    const pending = Array.from(queue.values());
    const genresByKey = new Map<string, number[]>();
    const deadline = Date.now() + FETCH_BUDGET_MS;
    let cursor = 0;

    const worker = async () => {
      while (cursor < pending.length && Date.now() < deadline) {
        const row = pending[cursor++];
        try {
          genresByKey.set(rowKey(row), await lookupGenres(row.mediaType as PreferredMediaType, row.tmdbId));
        } catch (error) {
          console.error(`Error fetching genres for ${row.mediaType} ${row.tmdbId}:`, error);
        }
      }
    };
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([
      Promise.all(Array.from({ length: Math.min(FETCH_CONCURRENCY, pending.length) }, worker)),
      new Promise((resolve) => {
        timer = setTimeout(resolve, FETCH_BUDGET_MS);
      }),
    ]);
    clearTimeout(timer);
    cursor = pending.length;

    if (pending.length > 0 && genresByKey.size === 0) {
      return NextResponse.json({ error: "Could not load genre data" }, { status: 502 });
    }

    const enrich = (rows: Row[]): ContentItem[] =>
      rows
        .filter((row) => isMediaType(row.mediaType))
        .map((row) => ({
          tmdbId: row.tmdbId,
          mediaType: row.mediaType as PreferredMediaType,
          genreIds: genresByKey.get(rowKey(row)) ?? [],
          createdAt: row.createdAt,
          rating: row.rating,
        }));

    const behavior: BehaviorData = {
      favorites: enrich(favorites),
      reviews: enrich(reviews),
      playlistItems: enrich(playlistItems),
      recentlyViewed: enrich(recentlyViewed),
    };

    // Read after the lookups so an edit made meanwhile is respected.
    const existing = await db.userPreferences.findUnique({ where: { userId: user.id } });
    const next = mergePreferences(existing, behavior);

    const unchanged =
      existing &&
      next.favoriteGenres.join() === (existing.favoriteGenres ?? []).join() &&
      next.preferredTypes.join() === (existing.preferredTypes ?? []).join();
    if (unchanged || (!existing && next.favoriteGenres.length === 0)) {
      return NextResponse.json({ success: true, preferences: existing });
    }

    const preferences = await db.userPreferences.upsert({
      where: { userId: user.id },
      create: { userId: user.id, ...next },
      update: { ...next, updatedAt: new Date() },
    });

    return NextResponse.json({ success: true, preferences });
  } catch (error) {
    console.error("Recalculate preferences API error:", error);
    return NextResponse.json({ error: "Failed to recalculate preferences" }, { status: 500 });
  }
}

import { NextRequest, NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { db } from "@/lib/db";
import { getMovieDetails, getTVDetails } from "@/lib/tmdb";
import { canCustomizeTitleArtwork, isTmdbImagePath } from "@/lib/title-artwork";

async function getAdminUser() {
  const { userId: clerkUserId } = await auth();
  if (!clerkUserId) return null;

  const user = await db.user.findUnique({
    where: { clerkId: clerkUserId },
    select: { id: true, role: true, isForumAdmin: true },
  });

  if (!user || !canCustomizeTitleArtwork(user)) return null;
  return user;
}

function parseTitle(tmdbIdRaw: string | null, mediaTypeRaw: string | null) {
  const tmdbId = Number(tmdbIdRaw);
  if (!Number.isInteger(tmdbId) || tmdbId <= 0) return null;
  if (mediaTypeRaw !== "movie" && mediaTypeRaw !== "tv") return null;
  return { tmdbId, mediaType: mediaTypeRaw };
}

async function titleImagePaths(tmdbId: number, mediaType: "movie" | "tv") {
  const details =
    mediaType === "movie" ? await getMovieDetails(tmdbId) : await getTVDetails(tmdbId);
  const images = (details as {
    poster_path?: string | null;
    backdrop_path?: string | null;
    images?: {
      posters?: Array<{ file_path?: string | null }>;
      backdrops?: Array<{ file_path?: string | null }>;
    };
  });

  const posters = new Set<string>();
  const backdrops = new Set<string>();
  if (images.poster_path) posters.add(images.poster_path);
  if (images.backdrop_path) backdrops.add(images.backdrop_path);
  for (const image of images.images?.posters ?? []) {
    if (image.file_path) posters.add(image.file_path);
  }
  for (const image of images.images?.backdrops ?? []) {
    if (image.file_path) backdrops.add(image.file_path);
  }
  return { posters, backdrops };
}

export async function GET(request: NextRequest) {
  const user = await getAdminUser();
  if (!user) {
    return NextResponse.json({ posterPath: null, backdropPath: null });
  }

  const title = parseTitle(
    request.nextUrl.searchParams.get("tmdbId"),
    request.nextUrl.searchParams.get("mediaType")
  );
  if (!title) {
    return NextResponse.json({ error: "Invalid title" }, { status: 400 });
  }

  const saved = await db.titleArtworkPreference.findUnique({
    where: {
      userId_tmdbId_mediaType: {
        userId: user.id,
        tmdbId: title.tmdbId,
        mediaType: title.mediaType,
      },
    },
    select: { posterPath: true, backdropPath: true },
  });

  return NextResponse.json({
    posterPath: saved?.posterPath ?? null,
    backdropPath: saved?.backdropPath ?? null,
  });
}

export async function PUT(request: NextRequest) {
  const user = await getAdminUser();
  if (!user) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = await request.json().catch(() => null);
  const title = parseTitle(
    body?.tmdbId != null ? String(body.tmdbId) : null,
    typeof body?.mediaType === "string" ? body.mediaType : null
  );
  if (!title) {
    return NextResponse.json({ error: "Invalid title" }, { status: 400 });
  }

  const nextPoster = body?.posterPath;
  const nextBackdrop = body?.backdropPath;
  if (nextPoster !== undefined && nextPoster !== null && !isTmdbImagePath(nextPoster)) {
    return NextResponse.json({ error: "Invalid poster" }, { status: 400 });
  }
  if (nextBackdrop !== undefined && nextBackdrop !== null && !isTmdbImagePath(nextBackdrop)) {
    return NextResponse.json({ error: "Invalid backdrop" }, { status: 400 });
  }
  if (nextPoster === undefined && nextBackdrop === undefined) {
    return NextResponse.json({ error: "Nothing to save" }, { status: 400 });
  }

  const allowed = await titleImagePaths(title.tmdbId, title.mediaType);
  if (typeof nextPoster === "string" && !allowed.posters.has(nextPoster)) {
    return NextResponse.json({ error: "Poster is not available for this title" }, { status: 400 });
  }
  if (typeof nextBackdrop === "string" && !allowed.backdrops.has(nextBackdrop)) {
    return NextResponse.json({ error: "Backdrop is not available for this title" }, { status: 400 });
  }

  const saved = await db.titleArtworkPreference.upsert({
    where: {
      userId_tmdbId_mediaType: {
        userId: user.id,
        tmdbId: title.tmdbId,
        mediaType: title.mediaType,
      },
    },
    create: {
      userId: user.id,
      tmdbId: title.tmdbId,
      mediaType: title.mediaType,
      posterPath: nextPoster === undefined ? null : nextPoster,
      backdropPath: nextBackdrop === undefined ? null : nextBackdrop,
    },
    update: {
      ...(nextPoster !== undefined ? { posterPath: nextPoster } : {}),
      ...(nextBackdrop !== undefined ? { backdropPath: nextBackdrop } : {}),
    },
    select: { posterPath: true, backdropPath: true },
  });

  return NextResponse.json(saved);
}

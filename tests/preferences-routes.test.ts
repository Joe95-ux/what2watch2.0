import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  revalidateTag: vi.fn(),
  getContentGenreIds: vi.fn(),
  tmdbList: vi.fn(),
  db: {
    user: { findUnique: vi.fn(), create: vi.fn() },
    userPreferences: { upsert: vi.fn(), findUnique: vi.fn() },
    favorite: { findMany: vi.fn() },
    review: { findMany: vi.fn() },
    playlistItem: { findMany: vi.fn() },
    recentlyViewed: { findMany: vi.fn() },
  },
}));

vi.mock("@clerk/nextjs/server", () => ({ auth: mocks.auth }));
vi.mock("next/cache", () => ({ revalidateTag: mocks.revalidateTag }));
vi.mock("@/lib/db", () => ({ db: mocks.db }));
vi.mock("@/lib/tmdb", () => ({
  getContentGenreIds: mocks.getContentGenreIds,
  getPopularMovies: mocks.tmdbList,
  getPopularTV: mocks.tmdbList,
  getTopRatedMovies: mocks.tmdbList,
  getTopRatedTV: mocks.tmdbList,
  discoverMovies: mocks.tmdbList,
  discoverTV: mocks.tmdbList,
}));

import { POST as savePreferences } from "@/app/api/user/preferences/route";
import { POST as recalculate } from "@/app/api/user/preferences/recalculate/route";
import { GET as onboardingContent } from "@/app/api/onboarding/content/route";

const post = (body: unknown) =>
  savePreferences(
    new NextRequest("http://localhost/api/user/preferences", { method: "POST", body: JSON.stringify(body) })
  );

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  mocks.auth.mockResolvedValue({ userId: "clerk_1" });
  mocks.db.user.findUnique.mockResolvedValue({
    id: "u1",
    preferences: { favoriteGenres: [28], dislikedGenres: [], onboardingCompleted: true },
  });
  mocks.db.userPreferences.upsert.mockImplementation(async (args) => ({ ...args.update }));
  for (const model of [mocks.db.favorite, mocks.db.review, mocks.db.playlistItem, mocks.db.recentlyViewed]) {
    model.findMany.mockResolvedValue([]);
  }
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("POST /api/user/preferences", () => {
  it("leaves untouched fields alone", async () => {
    const res = await post({ primaryColor: "red" });
    expect(res.status).toBe(200);
    const { update } = mocks.db.userPreferences.upsert.mock.calls[0][0];
    expect(Object.keys(update).sort()).toEqual(["primaryColor", "updatedAt"]);
    expect(mocks.revalidateTag).not.toHaveBeenCalled();
  });

  it("saves taste and refreshes cached picks", async () => {
    const res = await post({ favoriteGenres: [10759, 35], dislikedGenres: [27], preferredTypes: ["movie", "tv"] });
    const body = await res.json();
    expect(body.preferences.favoriteGenres).toEqual([28, 35]);
    expect(mocks.revalidateTag).toHaveBeenCalledOnce();
  });

  it("rejects invalid bodies", async () => {
    expect((await post({ preferredTypes: "movie" })).status).toBe(400);
    expect(mocks.db.userPreferences.upsert).not.toHaveBeenCalled();
  });

  it("recovers when the webhook creates the user first", async () => {
    mocks.db.user.findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: "u2", preferences: null });
    mocks.db.user.create.mockRejectedValueOnce({ code: "P2002" });
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ first_name: "Ada" })));
    expect((await post({ onboardingCompleted: true })).status).toBe(200);
    expect(mocks.db.userPreferences.upsert.mock.calls[0][0].where).toEqual({ userId: "u2" });
  });

  it("does not create a user when Clerk fails", async () => {
    mocks.db.user.findUnique.mockResolvedValueOnce(null);
    vi.stubGlobal("fetch", async () => new Response("{}", { status: 500 }));
    expect((await post({ onboardingCompleted: true })).status).toBe(502);
    expect(mocks.db.user.create).not.toHaveBeenCalled();
  });
});

describe("POST /api/user/preferences/recalculate", () => {
  const favorite = { tmdbId: 101, mediaType: "movie", createdAt: new Date() };

  it("keeps preferences when TMDB is unavailable", async () => {
    mocks.db.favorite.findMany.mockResolvedValue([{ ...favorite, tmdbId: 999 }]);
    mocks.getContentGenreIds.mockRejectedValue(new Error("down"));
    expect((await recalculate()).status).toBe(502);
    expect(mocks.db.userPreferences.upsert).not.toHaveBeenCalled();
  });

  it("merges into saved preferences and looks up each title once", async () => {
    mocks.db.favorite.findMany.mockResolvedValue([favorite]);
    mocks.db.playlistItem.findMany.mockResolvedValue([favorite]);
    mocks.getContentGenreIds.mockResolvedValue([35]);
    mocks.db.userPreferences.findUnique.mockResolvedValue({
      favoriteGenres: [27],
      dislikedGenres: [],
      preferredTypes: ["movie", "tv"],
    });
    const body = await (await recalculate()).json();
    expect(body.preferences.favoriteGenres).toEqual([27, 35]);
    expect(mocks.getContentGenreIds).toHaveBeenCalledOnce();
  });

  it("does not mark onboarding complete", async () => {
    mocks.db.favorite.findMany.mockResolvedValue([{ ...favorite, tmdbId: 202 }]);
    mocks.getContentGenreIds.mockResolvedValue([35]);
    mocks.db.userPreferences.findUnique.mockResolvedValue(null);
    await recalculate();
    expect(mocks.db.userPreferences.upsert.mock.calls[0][0].create.onboardingCompleted).toBeUndefined();
  });
});

describe("GET /api/onboarding/content", () => {
  const get = (phase: string) => onboardingContent(new NextRequest(`http://localhost/api/onboarding/content?phase=${phase}`));

  it("dedupes results", async () => {
    mocks.tmdbList.mockImplementation(async () => ({
      results: [1, 2].map((id) => ({ id, poster_path: "/p.jpg", genre_ids: [35], vote_count: 5000 })),
    }));
    const res = await get("3");
    const body = await res.json();
    expect(body.results).toHaveLength(4);
    expect(res.headers.get("Cache-Control")).toContain("s-maxage");
  });

  it("does not cache failures", async () => {
    mocks.tmdbList.mockImplementation(async () => {
      throw new Error("down");
    });
    const res = await get("1");
    expect(res.status).toBe(503);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
  });

  it("rejects unknown phases", async () => {
    expect((await get("9")).status).toBe(400);
  });
});

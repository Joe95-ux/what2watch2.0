"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { MouseEvent, ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { ArrowLeft, Bookmark, Check, Heart, MoreVertical, ThumbsUp } from "lucide-react";
import { RxCheck } from "react-icons/rx";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { SheetLoadingDots } from "@/components/ui/sheet-loading-dots";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PickForTonightConfidenceRow } from "@/components/dashboard/pick-for-tonight-confidence-row";
import { useUser, useClerk } from "@clerk/nextjs";
import { toast } from "sonner";
import type { PickForTonightCandidate, PickForTonightResponse } from "@/lib/pick-for-tonight-types";
import type { DashboardPickDefaults } from "@/lib/dashboard-layout";
import { getPickForTonightBucket, PICK_FOR_TONIGHT_STORAGE_KEY } from "@/lib/pick-for-tonight-bucket";
import { applyPickPoolRerank, type RerankMode } from "@/lib/pick-for-tonight-scoring";
import { cn } from "@/lib/utils";
import { useIsWatched, useQuickWatch, useUnwatch } from "@/hooks/use-viewing-logs";
import { useToggleFavorite } from "@/hooks/use-favorites";
import { useLikeContent, useContentReactions } from "@/hooks/use-content-reactions";
import { useToggleWatchlist } from "@/hooks/use-watchlist";
import type { TMDBMovie, TMDBSeries } from "@/lib/tmdb";
import { getPosterUrl } from "@/lib/tmdb";
type ApiPicks = Extract<PickForTonightResponse, { picks: PickForTonightCandidate[] }>;
type ExploreViewMode = "cards" | "table";
function moodRerankOpts(
  displayedPick: PickForTonightCandidate | null,
  mode: RerankMode | null,
  options?: { avoidTmdbId?: number }
) {
  const avoidLeadGenre =
    mode === "different" || mode === "thoughtful"
      ? (displayedPick?.genreNames?.[0] ?? null)
      : null;
  return {
    avoidTmdbId:
      options?.avoidTmdbId ??
      (mode === "different" ? displayedPick?.tmdbId : undefined),
    avoidLeadGenre,
    previousTmdbId: displayedPick?.tmdbId,
  };
}
const PICK_CACHE_KEY = PICK_FOR_TONIGHT_STORAGE_KEY;

type PickCachePayload = {
  dayKey: string;
  onlyUnseen: boolean;
  trendingToday: boolean;
  data: ApiPicks | null;
  insufficientMessage: string | null;
};

function readPickCacheFromStorage(): PickCachePayload | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(PICK_CACHE_KEY);
    if (!raw) return null;
    const cached = JSON.parse(raw) as PickCachePayload;
    if (cached.dayKey !== getPickForTonightBucket()) return null;
    return cached;
  } catch {
    return null;
  }
}

function writePickCacheToStorage(payload: PickCachePayload): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(PICK_CACHE_KEY, JSON.stringify(payload));
  } catch {
    // ignore quota / private mode
  }
}

export function usePickForTonight(savedDefaults?: DashboardPickDefaults, defaultsReady = true) {
  const initialCache = readPickCacheFromStorage();
  const initialCacheRef = useRef(initialCache);
  const [showRow, setShowRow] = useState(() =>
    Boolean(initialCache?.data?.picks?.length || initialCache?.insufficientMessage)
  );
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState<ApiPicks | null>(() => initialCache?.data ?? null);
  const [insufficientMessage, setInsufficientMessage] = useState<string | null>(
    () => initialCache?.insufficientMessage ?? null
  );
  const [picksHidden, setPicksHidden] = useState(false);
  /** Default on: “tonight” picks should not surface titles already logged as watched. */
  const [onlyUnseen, setOnlyUnseen] = useState(() => initialCache?.onlyUnseen ?? true);
  const [trendingToday, setTrendingToday] = useState(() => initialCache?.trendingToday ?? false);
  const pickInFlightRef = useRef(false);
  const hydratedFromCache = initialCache != null;
  const [refreshGeneration, setRefreshGeneration] = useState(0);
  const defaultsKey = savedDefaults
    ? `${savedDefaults.picksHidden ? 1 : 0}${savedDefaults.onlyUnseen ? 1 : 0}${savedDefaults.trendingToday ? 1 : 0}`
    : "";
  const [appliedDefaultsKey, setAppliedDefaultsKey] = useState<string | null>(null);
  if (defaultsReady && savedDefaults && appliedDefaultsKey !== defaultsKey) {
    const firstApply = appliedDefaultsKey === null;
    setAppliedDefaultsKey(defaultsKey);
    setPicksHidden(savedDefaults.picksHidden);
    if (!(firstApply && initialCacheRef.current)) {
      setOnlyUnseen(savedDefaults.onlyUnseen);
      setTrendingToday(savedDefaults.trendingToday);
    }
  }

  const runPick = useCallback(
    async (options?: {
      onlyUnseen?: boolean;
      trendingToday?: boolean;
      rerankMode?: RerankMode;
      avoidTmdbId?: number;
      avoidLeadGenre?: string | null;
      previousTmdbId?: number;
      forceRefresh?: boolean;
    }) => {
      if (pickInFlightRef.current) return;
      const unseenFlag = options?.onlyUnseen !== undefined ? options.onlyUnseen : onlyUnseen;
      const trendingFlag = options?.trendingToday !== undefined ? options.trendingToday : trendingToday;
      const hasRerank = typeof options?.rerankMode === "string";
      const forceRefresh = options?.forceRefresh === true;

      if (hasRerank && !forceRefresh && data?.pool?.length) {
        setShowRow(true);
        const picks = applyPickPoolRerank(data.pool, options?.rerankMode ?? null, {
          avoidTmdbId: options?.avoidTmdbId,
          avoidLeadGenre: options?.avoidLeadGenre,
          previousTmdbId: options?.previousTmdbId,
        });
        if (picks.length > 0) {
          const nextData = { picks, pool: data.pool };
          setData(nextData);
          writePickCacheToStorage({
            dayKey: getPickForTonightBucket(),
            onlyUnseen: unseenFlag,
            trendingToday: trendingFlag,
            data: nextData,
            insufficientMessage: null,
          });
        }
        return;
      }

      if (!forceRefresh && !hasRerank && typeof window !== "undefined") {
        try {
          const raw = window.localStorage.getItem(PICK_CACHE_KEY);
          if (raw) {
            const cached = JSON.parse(raw) as PickCachePayload;
            if (
              cached.dayKey === getPickForTonightBucket() &&
              cached.onlyUnseen === unseenFlag &&
              cached.trendingToday === trendingFlag &&
              (cached.data?.picks?.length || cached.insufficientMessage)
            ) {
              setShowRow(true);
              setLoading(false);
              setData(cached.data);
              setInsufficientMessage(cached.insufficientMessage);
              return;
            }
          }
        } catch {
          // ignore stale/invalid cache payload
        }
      }
      pickInFlightRef.current = true;
      setShowRow(true);
      setLoading(true);
      setData(null);
      setInsufficientMessage(null);
      try {
        const res = await fetch("/api/ai/pick-for-tonight/cards", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            onlyUnseen: unseenFlag,
            trendingToday: trendingFlag,
            rerankMode: options?.rerankMode,
            avoidTmdbId: options?.avoidTmdbId,
            avoidLeadGenre: options?.avoidLeadGenre,
            forceRefresh,
          }),
        });
        const json = await res.json();

        if (res.status === 403) {
          if (json.error === "BETA_ADMIN_ONLY") {
            toast.error(json.message || "This beta is currently admin-only");
          } else {
            toast.error(json.message || json.error || "Request blocked");
          }
          return;
        }

        if (!res.ok) {
          toast.error(json.error || "Something went wrong");
          return;
        }

        if (json.insufficientContext) {
          const nextMessage = json.message || "Add titles to your library first.";
          setInsufficientMessage(nextMessage);
          writePickCacheToStorage({
            dayKey: getPickForTonightBucket(),
            onlyUnseen: unseenFlag,
            trendingToday: trendingFlag,
            data: null,
            insufficientMessage: nextMessage,
          });
          return;
        }

        if (json.picks) {
          const nextData = json as ApiPicks;
          setData(nextData);
          if (forceRefresh) setRefreshGeneration((g) => g + 1);
          writePickCacheToStorage({
            dayKey: getPickForTonightBucket(),
            onlyUnseen: unseenFlag,
            trendingToday: trendingFlag,
            data: nextData,
            insufficientMessage: null,
          });
          return;
        }

        toast.error("Unexpected response");
      } catch {
        toast.error("Network error");
      } finally {
        setLoading(false);
        pickInFlightRef.current = false;
      }
    },
    [onlyUnseen, trendingToday, data]
  );

  const replacePickData = useCallback(
    (nextData: ApiPicks | null, nextInsufficientMessage: string | null = null) => {
      setData(nextData);
      setInsufficientMessage(nextInsufficientMessage);
      if (nextData || nextInsufficientMessage) {
        setShowRow(true);
      }
      writePickCacheToStorage({
        dayKey: getPickForTonightBucket(),
        onlyUnseen,
        trendingToday,
        data: nextData,
        insufficientMessage: nextInsufficientMessage,
      });
    },
    [onlyUnseen, trendingToday]
  );

  return {
    showRow,
    loading,
    data,
    insufficientMessage,
    runPick,
    replacePickData,
    picksHidden,
    setPicksHidden,
    onlyUnseen,
    setOnlyUnseen,
    trendingToday,
    setTrendingToday,
    hydratedFromCache,
    refreshGeneration,
  };
}

export function PickForTonightButton({
  onClick,
  disabled,
}: {
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <Button
      type="button"
      variant="ghost"
      disabled={disabled}
      className="cursor-pointer border border-primary/15 px-3 text-sm font-medium hover:bg-primary/5 disabled:cursor-not-allowed disabled:opacity-60"
      onClick={onClick}
    >
      {disabled ? "Picking…" : "Pick for tonight"}
    </Button>
  );
}

export function PickForTonightActionsMenu({
  picksHidden,
  onPicksHiddenChange,
  onlyUnseen,
  onOnlyUnseenChange,
  trendingToday,
  onTrendingTodayChange,
  showRow,
  runPick,
  loading,
}: {
  picksHidden: boolean;
  onPicksHiddenChange: (hidden: boolean) => void;
  onlyUnseen: boolean;
  onOnlyUnseenChange: (value: boolean) => void;
  trendingToday: boolean;
  onTrendingTodayChange: (value: boolean) => void;
  showRow: boolean;
  runPick: (options?: {
    onlyUnseen?: boolean;
    trendingToday?: boolean;
    rerankMode?: RerankMode;
    avoidTmdbId?: number;
    forceRefresh?: boolean;
  }) => Promise<void>;
  loading: boolean;
}) {
  if (!showRow) return null;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          disabled={loading}
          className="h-9 w-9 shrink-0 cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
          aria-label="Pick for tonight options"
        >
          <MoreVertical className="h-4 w-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52">
        <DropdownMenuItem
          className="cursor-pointer"
          onSelect={(e) => {
            e.preventDefault();
            if (showRow) void runPick({ forceRefresh: true, onlyUnseen, trendingToday });
          }}
        >
          Refresh tonight
        </DropdownMenuItem>
        <DropdownMenuItem
          className="cursor-pointer gap-2.5 py-2 pl-2 pr-2"
          onSelect={(e) => {
            e.preventDefault();
            const next = !trendingToday;
            onTrendingTodayChange(next);
            if (showRow) void runPick({ trendingToday: next, onlyUnseen, forceRefresh: true });
          }}
        >
          <span
            className={cn(
              "flex h-4 w-4 shrink-0 items-center justify-center rounded border border-muted-foreground/50 bg-background",
              trendingToday && "border-primary bg-primary/15 text-primary"
            )}
            aria-hidden
          >
            {trendingToday ? <Check className="h-3 w-3" strokeWidth={2.5} /> : null}
          </span>
          <span className="text-sm text-foreground">Trending today</span>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          className="cursor-pointer"
          onClick={() => onPicksHiddenChange(!picksHidden)}
        >
          {picksHidden ? "Show picks" : "Hide picks"}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function PickForTonightResultsRow({
  showRow,
  loading,
  data,
  insufficientMessage,
}: {
  showRow: boolean;
  loading: boolean;
  data: ApiPicks | null;
  insufficientMessage: string | null;
}) {
  if (!showRow) return null;

  return (
    <div className="mt-4 w-full">
      {loading && <SheetLoadingDots className="min-h-[10rem] py-2" />}

      {!loading && insufficientMessage && (
        <div className="space-y-3">
          <p className="text-sm text-muted-foreground leading-relaxed">{insufficientMessage}</p>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" asChild>
              <Link href="/dashboard/my-list">Watchlist</Link>
            </Button>
            <Button variant="outline" size="sm" asChild>
              <Link href="/dashboard/lists">Lists</Link>
            </Button>
            <Button variant="outline" size="sm" asChild>
              <Link href="/dashboard/playlists">Playlists</Link>
            </Button>
          </div>
        </div>
      )}

      {!loading && data?.picks?.length ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {data.picks.map((pick) => (
            <PickCardItem key={pick.id} item={pick} />
          ))}
        </div>
      ) : null}
    </div>
  );
}

function detailHref(pick: PickForTonightCandidate): string {
  return pick.mediaType === "tv" ? `/tv/${pick.tmdbId}` : `/movie/${pick.tmdbId}`;
}

function truncateToWords(text: string, maxWords: number): string {
  const words = text.trim().split(/\s+/).filter(Boolean);
  return words.slice(0, maxWords).join(" ");
}

/** Trim and collapse whitespace so length limits apply to “real” words, not padding. */
function normalizeLabelWhitespace(text: string): string {
  return text.trim().replace(/\s+/g, " ");
}

/** At most `max` characters after normalizing spaces; ellipsis counts as one character. */
function truncateToMaxChars(text: string, max: number): string {
  const normalized = normalizeLabelWhitespace(text);
  if (normalized.length <= max) return normalized;
  if (max <= 1) return "…";
  let body = normalized.slice(0, max - 1);
  body = body.replace(/\s+$/, "");
  if (!body) return "…";
  return `${body}…`;
}

/** e.g. "watch on netflix" → CSS `capitalize` yields "Watch On Netflix" */
function providerWatchLabel(provider: NonNullable<PickForTonightCandidate["provider"]>): string {
  const name = truncateToWords(provider.providerName?.trim() || "Provider", 3);
  const t = provider.monetizationType;
  if (t === "buy") return `buy on ${name}`;
  if (t === "rent") return `rent on ${name}`;
  return `watch on ${name}`;
}

function resolveProviderLink(
  pick: PickForTonightCandidate,
  provider: NonNullable<PickForTonightCandidate["provider"]>
): { href: string; external: boolean } {
  const direct = provider.deepLinkUrl ?? provider.standardWebUrl;
  if (direct) return { href: direct, external: true };
  if (pick.justwatchRankUrl) return { href: pick.justwatchRankUrl, external: true };
  return { href: detailHref(pick), external: false };
}

function PickProviderBadge({
  pick,
  provider,
  className,
  mobileLabel,
  desktopLabel,
  onClick,
}: {
  pick: PickForTonightCandidate;
  provider: NonNullable<PickForTonightCandidate["provider"]>;
  className?: string;
  mobileLabel?: string;
  desktopLabel?: string;
  onClick?: (e: MouseEvent) => void;
}) {
  const { href, external } = resolveProviderLink(pick, provider);
  const fullLabel = normalizeLabelWhitespace(providerWatchLabel(provider));
  const mobile = mobileLabel ?? truncateToWords(fullLabel, 3);
  const desktop = desktopLabel ?? truncateToMaxChars(fullLabel, 18);
  const sharedClassName = cn(
    "inline-flex h-8 w-fit max-w-max items-stretch overflow-hidden rounded-md border border-border/60 bg-muted capitalize text-[14px] font-medium leading-none transition-colors hover:bg-muted/80",
    className
  );
  const inner = (
    <>
      {provider.iconUrl ? (
        <>
          <Image
            src={provider.iconUrl}
            alt={provider.providerName}
            width={32}
            height={32}
            className="h-8 w-8 shrink-0 object-contain"
            unoptimized
          />
          {mobileLabel != null || desktopLabel != null ? (
            <>
              <span className="flex min-w-0 flex-1 items-center truncate px-2.5 sm:hidden">{mobile}</span>
              <span className="hidden min-w-0 flex-1 items-center truncate px-2.5 sm:flex">{desktop}</span>
            </>
          ) : (
            <span className="flex min-w-0 items-center truncate px-2">{desktop}</span>
          )}
        </>
      ) : mobileLabel != null || desktopLabel != null ? (
        <>
          <span className="flex min-w-0 flex-1 items-center truncate px-2.5 sm:hidden">{mobile}</span>
          <span className="hidden min-w-0 flex-1 items-center truncate px-2.5 sm:flex">{desktop}</span>
        </>
      ) : (
        <span className="flex min-w-0 items-center truncate px-2">{desktop}</span>
      )}
    </>
  );

  if (external) {
    return (
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        title={fullLabel}
        onClick={onClick}
        className={sharedClassName}
      >
        {inner}
      </a>
    );
  }

  return (
    <Link href={href} title={fullLabel} onClick={onClick} className={sharedClassName}>
      {inner}
    </Link>
  );
}

function pickIntentFallback(item: PickForTonightCandidate): string {
  const hints = item.hints?.filter(Boolean) ?? [];
  if (hints.length >= 2) {
    return `Why tonight: It keeps showing up from ${hints[0].toLowerCase()} and ${hints[1].toLowerCase()}.`;
  }
  if (hints.length === 1) {
    return `Why tonight: It keeps surfacing from ${hints[0].toLowerCase()}.`;
  }
  return "Why tonight: It bubbled up from your library signals—worth a look tonight.";
}

function whyTonightDisplay(item: PickForTonightCandidate): string {
  const w = item.whyTonight?.trim();
  if (w) return w;
  return pickIntentFallback(item);
}

function adjustedIntentCopy(mode: RerankMode, item?: PickForTonightCandidate): string {
  const genre = item?.genreNames?.[0]?.toLowerCase();
  const runtime = item?.runtimeText;
  if (mode === "lighter") {
    return "Adjusted for feel-good mood: Comedy, romance, and lighter ratings ranked above heavy or mature picks.";
  }
  if (mode === "shorter") {
    return runtime
      ? `Adjusted for quick watch: Shorter runtimes like ${runtime} ranked first.`
      : "Adjusted for quick watch: Shorter commitments ranked first.";
  }
  if (mode === "intense") {
    return "Adjusted for gripping mood: Thriller, crime, and high-stakes picks ranked above lighter comfort watches.";
  }
  if (mode === "thoughtful") {
    return "Adjusted for thought-provoking mood: Drama, sci-fi, and documentary-leaning picks with more weight than easy comedies.";
  }
  return "Adjusted for something different: A deliberate pivot away from your last pick's genre lane.";
}

function matchPercentTone(p: number): string {
  if (p >= 90) return "text-emerald-600 bg-emerald-500/10 border-emerald-500/30";
  if (p >= 75) return "text-amber-600 bg-amber-500/10 border-amber-500/30";
  return "text-muted-foreground bg-muted border-border/60";
}

function providerActionLabel(provider: PickForTonightCandidate["provider"]): string {
  if (!provider) return "N/A";
  const t = provider.monetizationType;
  if (t === "buy") return "Buy";
  if (t === "rent") return "Rent";
  if (t === "flatrate") return "Watch";
  return "Open";
}

function WhyTonightBlurb({ text, label = "Why tonight:" }: { text: string; label?: string | null }) {
  const prefix = "Why tonight:";
  const body = text.startsWith(prefix) ? text.slice(prefix.length).trim() : text;
  return (
    <p className="mt-1.5 rounded-md border-l-2 border-primary/30 bg-muted px-2.5 py-2 text-[12px] leading-snug text-foreground/80 dark:border-primary/40 dark:bg-muted/40 dark:text-muted-foreground">
      {label ? <span className="font-semibold not-italic text-foreground dark:text-foreground">{label}</span> : null}
      {body ? (
        <>
          {label ? " " : ""}
          <span className="italic">{body}</span>
        </>
      ) : null}
    </p>
  );
}

function toTMDBShape(item: PickForTonightCandidate): TMDBMovie | TMDBSeries {
  if (item.mediaType === "movie") {
    return {
      id: item.tmdbId,
      title: item.title,
      original_title: item.title,
      overview: item.overview ?? "",
      poster_path: item.posterPath,
      backdrop_path: item.backdropPath,
      release_date: item.releaseDate ?? "",
      vote_average: item.imdbRating ?? 0,
      vote_count: 0,
      genre_ids: [],
      popularity: 0,
      adult: false,
      original_language: "en",
    };
  }
  return {
    id: item.tmdbId,
    name: item.title,
    original_name: item.title,
    overview: item.overview ?? "",
    poster_path: item.posterPath,
    backdrop_path: item.backdropPath,
    first_air_date: item.firstAirDate ?? "",
    vote_average: item.imdbRating ?? 0,
    vote_count: 0,
    genre_ids: [],
    popularity: 0,
    original_language: "en",
  };
}

const iconActiveClass = "text-yellow-400 fill-yellow-400 stroke-yellow-400";

function PosterActionButton({
  onClick,
  title,
  children,
  className,
  disabled,
}: {
  onClick: () => void;
  title: string;
  children: ReactNode;
  className?: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation();
        e.preventDefault();
        onClick();
      }}
      title={title}
      className={cn(
        "inline-flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-full border-0 transition-colors",
        "bg-black/55 text-white hover:bg-black/70",
        "ring-0 outline-none focus-visible:ring-0 focus-visible:ring-offset-0",
        "disabled:pointer-events-none disabled:opacity-50",
        className
      )}
    >
      {children}
    </button>
  );
}

function PickCardSkeleton() {
  return (
    <div className="relative flex w-full min-w-0 flex-row items-stretch overflow-hidden rounded-lg border border-border bg-card">
      <div className="relative z-0 w-[135px] shrink-0 self-stretch overflow-hidden bg-muted">
        <Skeleton className="h-full min-h-[203px] w-full rounded-none" />
      </div>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden border-l border-border bg-muted/35 p-4 dark:bg-transparent">
        <div className="space-y-2">
          <Skeleton className="h-5 w-3/4" />
          <Skeleton className="h-3 w-1/2" />
          <Skeleton className="h-14 w-full" />
          <Skeleton className="h-4 w-2/3" />
          <Skeleton className="h-8 w-40" />
        </div>
      </div>
    </div>
  );
}

function PickExploreTable({
  picks,
  activeChip,
}: {
  picks: PickForTonightCandidate[];
  activeChip: RerankMode | null;
}) {
  return (
    <div className="w-full overflow-hidden rounded-lg border border-border/70 bg-card">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Title</TableHead>
            <TableHead className="hidden lg:table-cell">Intent</TableHead>
            <TableHead className="hidden sm:table-cell">Provider</TableHead>
            <TableHead className="text-right">Match</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {picks.map((pick) => {
            const meta = [pick.releaseYear, pick.rated, pick.runtimeText].filter(Boolean).join(" • ") || "—";
            const provider = pick.provider;
            return (
              <TableRow key={`row-${pick.id}`}>
                <TableCell className="max-w-[280px]">
                  <div className="flex items-center gap-2.5">
                    <div className="relative h-12 w-8 shrink-0 overflow-hidden rounded-sm bg-muted">
                      {pick.posterPath ? (
                        <Image
                          src={getPosterUrl(pick.posterPath, "w200")}
                          alt={pick.title}
                          fill
                          className="object-cover"
                          sizes="32px"
                          unoptimized
                        />
                      ) : null}
                    </div>
                    <div className="min-w-0">
                      <Link
                        href={detailHref(pick)}
                        className="line-clamp-1 text-sm font-medium text-foreground hover:text-primary"
                      >
                        {pick.title}
                      </Link>
                      <p className="line-clamp-1 text-[11px] text-muted-foreground">{meta}</p>
                    </div>
                  </div>
                </TableCell>
                <TableCell className="hidden max-w-[360px] text-xs text-muted-foreground lg:table-cell">
                  <p className="line-clamp-2 whitespace-normal">
                    {activeChip ? adjustedIntentCopy(activeChip, pick) : whyTonightDisplay(pick)}
                  </p>
                </TableCell>
                <TableCell className="hidden text-xs sm:table-cell">
                  {provider ? (
                    <PickProviderBadge
                      pick={pick}
                      provider={provider}
                      className="max-w-[240px] cursor-pointer text-[12px]"
                      desktopLabel={truncateToMaxChars(normalizeLabelWhitespace(providerWatchLabel(provider)), 22)}
                      mobileLabel={truncateToMaxChars(normalizeLabelWhitespace(providerWatchLabel(provider)), 22)}
                    />
                  ) : (
                    <span className="text-muted-foreground">Unavailable</span>
                  )}
                </TableCell>
                <TableCell className="text-right">
                  <span
                    className={cn(
                      "inline-flex rounded-full border px-2 py-0.5 text-[11px] font-semibold leading-none",
                      matchPercentTone(pick.matchPercent)
                    )}
                  >
                    {pick.matchPercent}%
                  </span>
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}

function PickCardItem({
  item,
  rationaleMode = "primary",
  rerankMode,
  showMatchPercent = false,
}: {
  item: PickForTonightCandidate;
  rationaleMode?: "primary" | "adjusted";
  rerankMode?: RerankMode | null;
  showMatchPercent?: boolean;
}) {
  const { isSignedIn } = useUser();
  const { openSignIn } = useClerk();

  const toggleFavorite = useToggleFavorite();
  const toggleWatchlist = useToggleWatchlist();
  const likeContent = useLikeContent();
  const { data: reactionData } = useContentReactions(item.tmdbId, item.mediaType, isSignedIn);
  const { data: watchedData } = useIsWatched(item.tmdbId, item.mediaType, isSignedIn);
  const quickWatch = useQuickWatch();
  const unwatch = useUnwatch();

  const isWatched = watchedData?.isWatched ?? false;
  const watchedLogId = watchedData?.logId ?? null;
  const isLiked = reactionData?.isLiked ?? false;
  const inWatchlist = toggleWatchlist.isInWatchlist(item.tmdbId, item.mediaType);
  const isFavorite = toggleFavorite.isFavorite(item.tmdbId, item.mediaType);

  const mediaItem = useMemo(() => toTMDBShape(item), [item]);

  const promptSignIn = () => {
    toast.info("Sign in to use quick actions.");
    openSignIn?.({
      afterSignInUrl: typeof window !== "undefined" ? window.location.href : undefined,
    });
  };

  const handleToggleWatched = async () => {
    if (!isSignedIn) return promptSignIn();
    try {
      if (isWatched && watchedLogId) {
        await unwatch.mutateAsync(watchedLogId);
      } else {
        await quickWatch.mutateAsync({
          tmdbId: item.tmdbId,
          mediaType: item.mediaType,
          title: item.title,
          posterPath: item.posterPath,
          backdropPath: item.backdropPath,
          releaseDate: item.releaseDate,
          firstAirDate: item.firstAirDate,
        });
      }
    } catch {
      toast.error("Failed to update seen status");
    }
  };

  const handleToggleFavorite = async () => {
    if (!isSignedIn) return promptSignIn();
    try {
      await toggleFavorite.toggle(mediaItem, item.mediaType);
    } catch {
      toast.error("Failed to update favorites");
    }
  };

  const handleLike = async () => {
    if (!isSignedIn) return promptSignIn();
    try {
      await likeContent.mutateAsync({ tmdbId: item.tmdbId, mediaType: item.mediaType });
    } catch {
      toast.error("Failed to update like");
    }
  };

  const handleToggleWatchlist = async () => {
    if (!isSignedIn) return promptSignIn();
    try {
      await toggleWatchlist.toggle(mediaItem, item.mediaType);
    } catch {
      toast.error("Failed to update watchlist");
    }
  };

  const metadata = [item.releaseYear, item.rated, item.runtimeText].filter(Boolean).join(" • ");
  const provider = item.provider;

  const providerLinkLabels = useMemo(() => {
    if (!provider) return null;
    const full = normalizeLabelWhitespace(providerWatchLabel(provider));
    return {
      full,
      mobile: truncateToWords(full, 3),
      desktop: truncateToMaxChars(full, 18),
    };
  }, [provider]);

  const isActionPending =
    quickWatch.isPending || unwatch.isPending || toggleFavorite.isLoading || likeContent.isPending || toggleWatchlist.isLoading;

  const posterUrl = item.posterPath
    ? getPosterUrl(item.posterPath, "w500")
    : null;
  const rationaleText =
    rationaleMode === "adjusted" && rerankMode ? adjustedIntentCopy(rerankMode, item) : whyTonightDisplay(item);
  const rationaleLabel = rationaleMode === "adjusted" ? null : "Why tonight:";

  return (
    <div className="relative flex w-full min-w-0 flex-row items-stretch overflow-hidden rounded-lg border border-border bg-card">
      {/*
        Do not use h-full on the poster column on mobile: the card only sets min-height, so
        percentage height is indefinite and can collapse to 0. The image lives in an absolute
        inset-0 link, so it does not establish intrinsic height—flex stretch fixes the column.
      */}
      <div className="relative z-0 w-[135px] sm:w-[150px] shrink-0 self-stretch overflow-hidden bg-muted">
        <div className="group/poster relative h-full min-h-[203px] w-full">
          <Link
            href={detailHref(item)}
            className="absolute inset-0 z-0 block"
            onClick={(e) => e.stopPropagation()}
          >
            {posterUrl ? (
              <Image
                src={posterUrl}
                alt={item.title}
                fill
                className="object-cover"
                sizes="135px"
                unoptimized
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center text-xs text-muted-foreground">No image</div>
            )}
          </Link>

          <div
            className={cn(
              "absolute inset-x-0 top-0 z-20 flex items-start justify-between p-2 transition-opacity duration-200",
              "opacity-100 lg:opacity-0 lg:pointer-events-none lg:group-hover/poster:pointer-events-auto lg:group-hover/poster:opacity-100"
            )}
            onClick={(e) => e.stopPropagation()}
          >
            <PosterActionButton
              onClick={handleToggleWatched}
              title={isWatched ? "Marked as seen" : "Mark as seen"}
              disabled={isActionPending}
            >
              {isWatched ? (
                <Check className={cn("h-3.5 w-3.5", iconActiveClass)} strokeWidth={2.5} />
              ) : (
                <RxCheck className="h-3.5 w-3.5 text-white" />
              )}
            </PosterActionButton>
            <PosterActionButton onClick={handleToggleFavorite} title="Favorite" disabled={isActionPending}>
              <Heart className={cn("h-3.5 w-3.5 text-white", isFavorite && iconActiveClass)} />
            </PosterActionButton>
            <PosterActionButton onClick={handleLike} title="Like" disabled={likeContent.isPending}>
              <ThumbsUp className={cn("h-3.5 w-3.5 text-white", isLiked && iconActiveClass)} />
            </PosterActionButton>
            <PosterActionButton onClick={handleToggleWatchlist} title="Watchlist" disabled={isActionPending}>
              <Bookmark className={cn("h-3.5 w-3.5 text-white", inWatchlist && iconActiveClass)} />
            </PosterActionButton>
          </div>
        </div>
      </div>

      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden border-l border-border bg-muted/35 dark:bg-transparent">
        <div className="flex min-h-0 min-w-0 flex-1 flex-col justify-between overflow-y-auto p-4">
          <div className="mb-1.5">
            <Link
              href={detailHref(item)}
              className="line-clamp-1 text-base font-semibold text-foreground hover:text-primary"
              onClick={(e) => e.stopPropagation()}
            >
              {item.title}
            </Link>
          </div>

          {metadata ? (
            <div className="flex items-center justify-between gap-2">
              <p className="truncate text-xs text-muted-foreground">{metadata}</p>
              {showMatchPercent ? (
                <span
                  className={cn(
                    "shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-semibold leading-none",
                    matchPercentTone(item.matchPercent)
                  )}
                >
                  {item.matchPercent}% match
                </span>
              ) : null}
            </div>
          ) : showMatchPercent ? (
            <div className="flex items-center justify-end">
              <span
                className={cn(
                  "shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-semibold leading-none",
                  matchPercentTone(item.matchPercent)
                )}
              >
                {item.matchPercent}% match
              </span>
            </div>
          ) : null}

          <WhyTonightBlurb text={rationaleText} label={rationaleLabel} />

          <PickForTonightConfidenceRow
            justwatchRank24h={item.justwatchRank24h}
            justwatchRankDelta24h={item.justwatchRankDelta24h}
            justwatchRankUrl={item.justwatchRankUrl}
            imdbRating={item.imdbRating}
          />

          {provider && providerLinkLabels ? (
            <PickProviderBadge
              pick={item}
              provider={provider}
              className="mt-2"
              mobileLabel={providerLinkLabels.mobile}
              desktopLabel={providerLinkLabels.desktop}
              onClick={(e) => e.stopPropagation()}
            />
          ) : (
            <span className="mt-2 text-[11px] text-muted-foreground">Provider info unavailable</span>
          )}
        </div>
      </div>
    </div>
  );
}

const RERANK_CHIPS: Array<{ id: RerankMode | "more"; label: string }> = [
  { id: "lighter", label: "Something lighter" },
  { id: "shorter", label: "Shorter runtime" },
  { id: "intense", label: "More intense" },
  { id: "different", label: "Totally different" },
  { id: "more", label: "See more picks" },
];
const RERANK_MODE_CHIPS: Array<{ id: RerankMode; label: string }> = RERANK_CHIPS.filter(
  (chip): chip is { id: RerankMode; label: string } => chip.id !== "more"
);
const EXPLORE_MOOD_CHIPS: Array<{ id: RerankMode | null; label: string }> = [
  { id: null, label: "For you" },
  { id: "intense", label: "Gripping thriller" },
  { id: "lighter", label: "Feel-good" },
  { id: "thoughtful", label: "Thought-provoking" },
  { id: "shorter", label: "Quick watch" },
];

export function PickForTonightSilentSurface({
  loading,
  data,
  insufficientMessage,
  runPick,
  replacePickData,
  onlyUnseen,
  onOnlyUnseenChange,
  trendingToday,
  skipAutoload = false,
  refreshGeneration = 0,
}: {
  loading: boolean;
  data: ApiPicks | null;
  insufficientMessage: string | null;
  runPick: (options?: {
    onlyUnseen?: boolean;
    trendingToday?: boolean;
    rerankMode?: RerankMode;
    avoidTmdbId?: number;
    avoidLeadGenre?: string | null;
    previousTmdbId?: number;
    forceRefresh?: boolean;
  }) => Promise<void>;
  replacePickData: (nextData: ApiPicks | null, nextInsufficientMessage?: string | null) => void;
  onlyUnseen: boolean;
  onOnlyUnseenChange: (onlyUnseen: boolean) => void;
  trendingToday: boolean;
  /** True when picks were restored from localStorage for this 6h bucket — skip network autoload. */
  skipAutoload?: boolean;
  /** Bumps after a successful force-refresh so the hero pick can resync. */
  refreshGeneration?: number;
}) {
  const didAutoloadRef = useRef(false);
  const [activeChip, setActiveChip] = useState<RerankMode | null>(null);
  const [isExploreMode, setIsExploreMode] = useState(false);
  const [exploreView, setExploreView] = useState<ExploreViewMode>("cards");
  const [displayedPick, setDisplayedPick] = useState<PickForTonightCandidate | null>(null);
  const [previousPick, setPreviousPick] = useState<PickForTonightCandidate | null>(null);
  const [dismissing, setDismissing] = useState(false);
  const prevDataRef = useRef<ApiPicks | null>(null);

  useEffect(() => {
    if (refreshGeneration === 0) return;
    setActiveChip(null);
    setIsExploreMode(false);
    setPreviousPick(null);
  }, [refreshGeneration]);

  useEffect(() => {
    if (loading && !data) {
      setActiveChip(null);
      setIsExploreMode(false);
    }
  }, [loading, data]);

  useEffect(() => {
    if (didAutoloadRef.current) return;
    if (skipAutoload && (data?.picks?.length || insufficientMessage)) return;
    didAutoloadRef.current = true;
    void runPick();
  }, [runPick, skipAutoload, data?.picks?.length, insufficientMessage]);

  useEffect(() => {
    if (!data?.picks?.length) return;
    const nextPrimary = data.picks[0] ?? null;
    const dataChanged = prevDataRef.current !== data;
    prevDataRef.current = data;

    if (activeChip) {
      setDisplayedPick(nextPrimary);
      return;
    }

    if (dataChanged) {
      setDisplayedPick(nextPrimary);
      return;
    }

    if (!displayedPick) setDisplayedPick(nextPrimary);
  }, [activeChip, data, displayedPick]);

  const handleRerank = async (mode: RerankMode) => {
    if (loading || dismissing) return;
    setPreviousPick(displayedPick);
    setActiveChip(mode);
    const moodOpts = moodRerankOpts(displayedPick, mode);
    await runPick({
      onlyUnseen,
      trendingToday,
      rerankMode: mode,
      ...moodOpts,
    });
  };
  const handleExploreMoodSelect = async (mode: RerankMode | null) => {
    if (loading || dismissing) return;
    setActiveChip(mode);
    const moodOpts = mode ? moodRerankOpts(displayedPick, mode) : {};
    await runPick({
      onlyUnseen,
      trendingToday,
      rerankMode: mode ?? undefined,
      ...moodOpts,
    });
  };

  const handleNotTonight = async () => {
    if (!displayedPick || !data?.pool?.length || loading || dismissing) return;
    const dismissed = displayedPick;
    setDismissing(true);
    try {
      const filteredPool = data.pool.filter((p) => p.tmdbId !== dismissed.tmdbId);
      let nextPicks = activeChip
        ? applyPickPoolRerank(filteredPool, activeChip, moodRerankOpts(dismissed, activeChip))
        : data.picks.filter((p) => p.tmdbId !== dismissed.tmdbId);

      if (nextPicks.length === 0 && filteredPool.length > 0) {
        nextPicks = filteredPool.slice(0, 6);
      }

      if (nextPicks.length === 0) {
        toast.info("No more picks left — fetching fresh ones.");
        void runPick({ forceRefresh: true, onlyUnseen, trendingToday, avoidTmdbId: dismissed.tmdbId });
      } else {
        replacePickData({ picks: nextPicks, pool: filteredPool });
        setDisplayedPick(nextPicks[0] ?? null);
      }

      void fetch("/api/ai/pick-for-tonight/dismiss", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tmdbId: dismissed.tmdbId,
          mediaType: dismissed.mediaType,
        }),
      }).catch(() => {
        toast.error("Could not save dismissal — pick may reappear later.");
      });
    } finally {
      setDismissing(false);
    }
  };

  const goBack = () => {
    setActiveChip(null);
    setIsExploreMode(false);
    if (previousPick) setDisplayedPick(previousPick);
  };

  const includeWatched = !onlyUnseen;

  const handleIncludeWatchedChange = (checked: boolean) => {
    const nextOnlyUnseen = !checked;
    onOnlyUnseenChange(nextOnlyUnseen);
    void runPick({
      onlyUnseen: nextOnlyUnseen,
      trendingToday,
      rerankMode: activeChip ?? undefined,
      ...(activeChip ? moodRerankOpts(displayedPick, activeChip) : {}),
    });
  };
  const enterExploreMode = () => {
    setActiveChip(null);
    setIsExploreMode(true);
    setExploreView("cards");
  };
  const exitExploreMode = () => {
    setIsExploreMode(false);
  };
  const isInitialLoading = loading && !data?.picks?.length && !insufficientMessage;
  const exploreMoodChips = EXPLORE_MOOD_CHIPS;

  return (
    <div className="mt-3 w-full space-y-3">
      <div className="flex max-w-[530px] items-start gap-2 sm:items-center">
        {isExploreMode ? (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={exitExploreMode}
            className="h-8 w-8 shrink-0 cursor-pointer rounded-full border border-border/70"
            aria-label="Back to primary pick"
          >
            <ArrowLeft className="h-4 w-4" />
          </Button>
        ) : null}
        <div className="flex min-w-0 flex-1 flex-col gap-1.5 rounded-lg border border-border/60 bg-muted/25 px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4 dark:border-border/50 dark:bg-muted/15">
          <div className="min-w-0 flex-1 space-y-0.5">
            <Label htmlFor="pick-include-watched" className="cursor-pointer text-sm font-medium leading-snug text-foreground">
              {"Include titles I've already seen"}
            </Label>
            <p className="text-[11px] leading-snug text-muted-foreground">
              Off by default so {"tonight's"} pick stays fresh; turn on for rewatches.
            </p>
          </div>
          <Switch
            id="pick-include-watched"
            checked={includeWatched}
            disabled={loading}
            onCheckedChange={handleIncludeWatchedChange}
            className="shrink-0 cursor-pointer sm:mt-0.5"
            aria-label="Include titles I have already seen"
          />
        </div>
      </div>

      {isInitialLoading && (
        <div className="space-y-3">
          <div className="w-full max-w-[530px]">
            <PickCardSkeleton />
          </div>
          <div className="space-y-2">
            <Skeleton className="h-3 w-28" />
            <div className="flex flex-wrap gap-2">
              <Skeleton className="h-8 w-32 rounded-[20px]" />
              <Skeleton className="h-8 w-28 rounded-[20px]" />
              <Skeleton className="h-8 w-24 rounded-[20px]" />
              <Skeleton className="h-8 w-28 rounded-[20px]" />
              <Skeleton className="h-8 w-28 rounded-[20px]" />
            </div>
          </div>
        </div>
      )}

      {!isInitialLoading && insufficientMessage && (
        <div className="space-y-3">
          <p className="text-sm leading-relaxed text-muted-foreground">{insufficientMessage}</p>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" asChild>
              <Link href="/dashboard/my-list">Watchlist</Link>
            </Button>
            <Button variant="outline" size="sm" asChild>
              <Link href="/dashboard/lists">Lists</Link>
            </Button>
            <Button variant="outline" size="sm" asChild>
              <Link href="/dashboard/playlists">Playlists</Link>
            </Button>
          </div>
        </div>
      )}

      {!isInitialLoading && displayedPick && !isExploreMode && (
        <>
          {activeChip && (
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={goBack}
                className="h-8 w-8 cursor-pointer rounded-full border border-border/70"
                aria-label="Back to previous pick"
              >
                <ArrowLeft className="h-4 w-4" />
              </Button>
              <div className="flex flex-wrap gap-2">
                {RERANK_MODE_CHIPS.map((chip) => (
                  <Button
                    key={chip.id}
                    type="button"
                    variant="ghost"
                    disabled={loading}
                    onClick={() => void handleRerank(chip.id)}
                    className={cn(
                      "h-8 cursor-pointer rounded-[20px] border border-border/60 px-3 text-xs font-medium text-muted-foreground hover:bg-muted",
                      chip.id === activeChip && "border-primary/50 text-foreground"
                    )}
                  >
                    {chip.label}
                  </Button>
                ))}
              </div>
            </div>
          )}

          <div className="w-full max-w-[530px]">
            <PickCardItem
              item={displayedPick}
              rationaleMode={activeChip ? "adjusted" : "primary"}
              rerankMode={activeChip}
            />
          </div>

          <div className="flex max-w-[530px] items-center justify-end">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={loading || dismissing}
              onClick={() => void handleNotTonight()}
              className="h-8 cursor-pointer px-2 text-xs font-medium text-muted-foreground hover:text-foreground disabled:cursor-not-allowed"
            >
              {dismissing ? "Skipping…" : "Not tonight"}
            </Button>
          </div>

          {!activeChip && (
            <div className="space-y-2">
              <p className="text-[11px] font-semibold tracking-wide text-muted-foreground">NOT FEELING IT?</p>
              <div className="flex flex-wrap gap-2">
                {RERANK_CHIPS.map((chip) => (
                  <Button
                    key={chip.id}
                    type="button"
                    variant="ghost"
                    disabled={loading}
                    aria-pressed={chip.id === "more" ? isExploreMode : undefined}
                    onClick={() =>
                      chip.id === "more"
                        ? enterExploreMode()
                        : void handleRerank(chip.id)
                    }
                    className={cn(
                      "h-8 cursor-pointer rounded-[20px] border border-border/60 px-3 text-xs font-medium text-muted-foreground hover:bg-muted",
                      chip.id !== "more" && activeChip === chip.id && "border-primary/50 text-foreground",
                      chip.id === "more" &&
                        isExploreMode &&
                        "border-primary/50 bg-muted/60 text-foreground shadow-sm dark:bg-muted/40"
                    )}
                  >
                    {chip.id === "more" && loading ? "Loading…" : chip.label}
                  </Button>
                ))}
              </div>
            </div>
          )}

        </>
      )}

      {!isInitialLoading && isExploreMode ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-2">
              {exploreMoodChips.map((chip) => (
                <Button
                  key={chip.id ?? "base"}
                  type="button"
                  variant="ghost"
                  disabled={loading}
                  onClick={() => void handleExploreMoodSelect(chip.id)}
                  className={cn(
                    "h-8 cursor-pointer rounded-[20px] border border-border/60 px-3 text-xs font-medium text-muted-foreground hover:bg-muted",
                    chip.id === activeChip && "border-primary/50 bg-muted/60 text-foreground dark:bg-muted/40"
                  )}
                >
                  {chip.label}
                </Button>
              ))}
            </div>
            <div className="inline-flex rounded-md border border-border/70 p-0.5">
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => setExploreView("cards")}
                className={cn(
                  "h-7 cursor-pointer px-2.5 text-xs",
                  exploreView === "cards" && "bg-muted text-foreground"
                )}
              >
                Cards
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => setExploreView("table")}
                className={cn(
                  "h-7 cursor-pointer px-2.5 text-xs",
                  exploreView === "table" && "bg-muted text-foreground"
                )}
              >
                Table
              </Button>
            </div>
          </div>

          {loading ? (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 2xl:grid-cols-3">
              {Array.from({ length: 3 }).map((_, idx) => (
                <PickCardSkeleton key={`pick-skeleton-${idx}`} />
              ))}
            </div>
          ) : data?.picks?.length ? (
            exploreView === "table" ? (
              <PickExploreTable picks={data.picks} activeChip={activeChip} />
            ) : (
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 2xl:grid-cols-3">
                {data.picks.map((pick) => (
                  <PickCardItem
                    key={pick.id}
                    item={pick}
                    showMatchPercent
                    rationaleMode={activeChip ? "adjusted" : "primary"}
                    rerankMode={activeChip}
                  />
                ))}
              </div>
            )
          ) : null}
        </>
      ) : null}
    </div>
  );
}

/** @deprecated use usePickForTonight + PickForTonightButton + PickForTonightResultsRow */
export function PickForTonightCard() {
  const p = usePickForTonight();
  return (
    <div className="flex w-full max-w-md flex-col items-end">
      <div className="flex items-center gap-0.5">
        <PickForTonightButton onClick={() => void p.runPick({ forceRefresh: true })} disabled={p.loading} />
        <PickForTonightActionsMenu
          picksHidden={p.picksHidden}
          onPicksHiddenChange={p.setPicksHidden}
          onlyUnseen={p.onlyUnseen}
          onOnlyUnseenChange={p.setOnlyUnseen}
          trendingToday={p.trendingToday}
          onTrendingTodayChange={p.setTrendingToday}
          showRow={p.showRow}
          runPick={p.runPick}
          loading={p.loading}
        />
      </div>
      {!p.picksHidden && (
        <PickForTonightResultsRow
          showRow={p.showRow}
          loading={p.loading}
          data={p.data}
          insufficientMessage={p.insufficientMessage}
        />
      )}
    </div>
  );
}

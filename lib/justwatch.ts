import "server-only";

const CONTENT_PARTNER_BASE =
  process.env.JUSTWATCH_API_BASE_URL ?? "https://apis.justwatch.com/contentpartner/v2/content";
/** Partner token (query param). Prefer JUSTWATCH_TOKEN; fallback JUSTWATCH_API_KEY for legacy. */
const getToken = () => process.env.JUSTWATCH_TOKEN ?? process.env.JUSTWATCH_API_KEY;

export type JustWatchMonetization =
  | "flatrate"
  | "rent"
  | "buy"
  | "ads"
  | "free"
  | "cinema"
  | "other";

export interface JustWatchOffer {
  providerId: number;
  providerName: string;
  iconUrl: string | null;
  monetizationType: JustWatchMonetization;
  retailPrice?: number | null;
  currency?: string | null;
  presentationType?: string | null;
  standardWebUrl?: string | null;
  deepLinkUrl?: string | null;
}

/** Streaming chart rank for a time window (1d, 7d, 30d). */
export interface JustWatchRankWindow {
  rank: number;
  delta: number;
}

/** Upcoming release when a title has no offers yet. See JustWatch Upcoming Release Dates. */
export interface JustWatchUpcomingRelease {
  country: string;
  providerId: number;
  providerName: string;
  iconUrl: string | null;
  releaseWindowFrom: string;
  releaseWindowTo: string;
  releaseType: "digital" | "re_release" | "theatrical" | string;
  /** Human-readable label: exact date, month, season, year, or TBA. */
  label: string;
}

/** Content leaving a platform soon. */
export interface JustWatchLeavingSoon {
  providerId: number;
  providerName: string;
  iconUrl: string | null;
  expiresAt: string; // ISO date
  /** Human-readable label: "Leaving in X days" or "Leaving on [date]" */
  label: string;
}

/** Why to Watch recommendation from JustWatch. */
export interface JustWatchRecommendation {
  id: string;
  text: string;
  author?: string;
  authorRole?: string; // e.g., "Editor", "Celebrity"
  imageUrl?: string;
  profileUrl?: string;
  source?: string;
}

export interface JustWatchAvailabilityResponse {
  country: string;
  lastSyncedAt?: string | null;
  offersByType: Record<JustWatchMonetization, JustWatchOffer[]>;
  allOffers: JustWatchOffer[];
  /** Upcoming release dates when there are no offers. */
  upcoming?: JustWatchUpcomingRelease[];
  /** Content leaving platforms soon. */
  leavingSoon?: JustWatchLeavingSoon[];
  /** Streaming chart ranks when available. Link to JustWatch with rank as anchor per attribution. */
  ranks?: {
    "1d"?: JustWatchRankWindow;
    "7d"?: JustWatchRankWindow;
    "30d"?: JustWatchRankWindow;
  } | null;
  /** JustWatch full_path for this title (e.g. /us/movie/notting-hill) for attribution link. */
  fullPath?: string | null;
  credits: {
    text: string;
    logoUrl: string;
    url: string;
  };
}

interface JustWatchProviderResponse {
  id: number;
  clear_name: string;
  icon_url: string | null;
}

/** Raw upcoming item from JustWatch API (when offers is null/empty). */
interface JustWatchUpcomingApiItem {
  country: string;
  provider_id: number;
  release_window_from: string;
  release_window_to: string;
  release_type: string;
}

/** Content Partner API: offers response (Movie/Show Offers by ID). Includes upcoming when no offers. */
interface JustWatchOffersApiResponse {
  offers?: Array<{
    monetization_type: JustWatchMonetization;
    provider_id: number;
    presentation_type?: string;
    retail_price?: number;
    currency?: string;
    urls?: { standard_web?: string; deeplink?: string };
    // Additional fields that may be available but not currently used:
    package_short_name?: string; // e.g., "netflix_basic", "netflix_premium"
    package_id?: number;
    expires_at?: string; // ISO date when content leaves platform
    valid_until?: string; // Alternative field for expiration
    element_count?: number; // Number of episodes/seasons
    hd_price?: number; // Separate HD pricing
    sd_price?: number; // Separate SD pricing
    uhd_price?: number; // Separate 4K pricing
    quality?: string; // Quality/resolution info
    audio_qualities?: string[]; // Audio format (e.g., "dolby_atmos")
    subtitle_languages?: string[]; // Available subtitle languages
    audio_languages?: string[]; // Available audio tracks
    retail_price_type?: string; // Price type (SD/HD/4K)
    [key: string]: any; // Allow for other fields we haven't discovered yet
  }>;
  full_path?: string;
  ranks?: {
    "1d"?: { rank: number; delta: number };
    "7d"?: { rank: number; delta: number };
    "30d"?: { rank: number; delta: number };
  };
  upcoming?: JustWatchUpcomingApiItem[];
  // Additional top-level fields that may be available:
  leaving?: Array<{
    provider_id: number;
    expires_at: string;
    country: string;
  }>; // Content leaving platforms soon
  [key: string]: any; // Allow for other top-level fields
}

function buildImageUrl(path?: string | null) {
  if (!path) return null;
  if (path.startsWith("http://") || path.startsWith("https://")) return path;
  const sanitized = path.replace("{profile}", "s100");
  return `https://images.justwatch.com${sanitized}`;
}

/** Format release window per JustWatch docs: Exact Date (+ weeks left), Year, Season, Month, or TBA. */
function formatUpcomingReleaseLabel(from: string, to: string): string {
  const fromDate = new Date(from);
  const toDate = new Date(to);
  if (Number.isNaN(fromDate.getTime()) || Number.isNaN(toDate.getTime())) return "TBA";

  const fromDay = fromDate.getUTCDate();
  const fromMonth = fromDate.getUTCMonth();
  const fromYear = fromDate.getUTCFullYear();
  const toDay = toDate.getUTCDate();
  const toMonth = toDate.getUTCMonth();
  const toYear = toDate.getUTCFullYear();

  const isSameDay = fromYear === toYear && fromMonth === toMonth && fromDay === toDay;
  if (isSameDay) {
    const options: Intl.DateTimeFormatOptions = { month: "long", day: "numeric", year: "numeric" };
    const formatted = fromDate.toLocaleDateString(undefined, options);
    const now = new Date();
    const weeksLeft = Math.max(0, Math.ceil((fromDate.getTime() - now.getTime()) / (7 * 24 * 60 * 60 * 1000)));
    return weeksLeft > 0 ? `${formatted} (${weeksLeft} week${weeksLeft === 1 ? "" : "s"} left)` : formatted;
  }

  const months = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const monthLabel = months[fromMonth];

  if (fromDay === 1 && toDay >= 28 && fromMonth === toMonth && fromYear === toYear) {
    return monthLabel;
  }
  if (fromDay === 1 && fromMonth === 0 && toDay === 31 && toMonth === 11 && fromYear === toYear) {
    return String(fromYear);
  }
  if (fromDay === 1 && fromMonth === 8 && toDay === 30 && toMonth === 10) return "Autumn";
  if (fromDay === 1 && fromMonth === 11 && toDay === 28 && toMonth === 1) return "Winter";
  if (fromDay === 1 && fromMonth === 2 && toDay === 31 && toMonth === 4) return "Spring";
  if (fromDay === 1 && fromMonth === 5 && toDay === 30 && toMonth === 7) return "Summer";
  if (fromDay === 1 && toDay >= 28 && fromMonth === toMonth && fromYear === toYear) return monthLabel;
  if (fromDay === 1 && fromMonth === 0 && (toDay === 31 || toDay === 30 || toDay === 28) && toMonth === 11 && fromYear === toYear) return String(fromYear);

  return "TBA";
}

/** Map country code to JustWatch locale (e.g. US -> en_US). */
function countryToLocale(country: string): string {
  const upper = country.toUpperCase().slice(0, 2);
  const map: Record<string, string> = {
    US: "en_US",
    GB: "en_GB",
    CA: "en_CA",
    AU: "en_AU",
    DE: "de_DE",
    FR: "fr_FR",
    ES: "es_ES",
    IT: "it_IT",
    BR: "pt_BR",
    MX: "es_MX",
    IN: "en_IN",
    JP: "ja_JP",
    KR: "ko_KR",
  };
  return map[upper] ?? "en_US";
}

async function fetchFromJustWatch(path: string, searchParams?: Record<string, string>) {
  const token = getToken();
  if (!token) {
    throw new Error("JUSTWATCH_TOKEN (or JUSTWATCH_API_KEY) is not configured");
  }

  const url = new URL(CONTENT_PARTNER_BASE + path);
  url.searchParams.set("token", token);
  if (searchParams) {
    Object.entries(searchParams).forEach(([k, v]) => url.searchParams.set(k, v));
  }

  const response = await fetch(url.toString(), {
    headers: { "Content-Type": "application/json" },
    next: { revalidate: 60 * 30 },
  });

  if (!response.ok) {
    const errorText = await response.text().catch(() => response.statusText);
    const normalizedErrorText = errorText?.trim?.() ? errorText.trim() : response.statusText;
    const message = `JustWatch request failed: ${response.status} ${response.statusText}${normalizedErrorText ? ` - ${normalizedErrorText}` : ""}`;
    if (response.status === 403 && normalizedErrorText.toLowerCase().includes("endpoint permission not granted")) {
      console.info(`[JustWatch] Request failed: ${response.status} ${response.statusText}`, normalizedErrorText);
    } else {
      console.error(`[JustWatch] Request failed: ${response.status} ${response.statusText}`, normalizedErrorText);
    }
    throw new Error(message);
  }

  return response.json();
}

function emptyGroupedOffers(): Record<JustWatchMonetization, JustWatchOffer[]> {
  return {
    flatrate: [],
    rent: [],
    buy: [],
    ads: [],
    free: [],
    cinema: [],
    other: [],
  };
}

/** Country option for dropdown (from JustWatch Active Countries). */
export interface JustWatchCountry {
  code: string;
  name: string;
}

/**
 * Fetch active countries supported by the JustWatch API.
 * @see https://apis.justwatch.com/docs/api/
 */
export async function getJustWatchCountries(): Promise<JustWatchCountry[]> {
  try {
    const token = getToken();
    if (!token) return [];
    const data = (await fetchFromJustWatch("/countries")) as Array<{
      url_part: string;
      country: string;
      status?: string;
    }>;
    if (!Array.isArray(data)) return [];
    return data
      .filter((c) => c.status !== "inactive")
      .map((c) => ({ code: (c.url_part ?? "").toUpperCase().slice(0, 2), name: c.country ?? c.url_part ?? "" }))
      .filter((c) => c.code && c.name)
      .sort((a, b) => a.name.localeCompare(b.name));
  } catch (error) {
    console.error("[JustWatch] Failed to load countries", error);
    return [];
  }
}

/**
 * Fetch Where to Watch + Streaming Chart ranks using the JustWatch Content Partner API.
 * @see https://apis.justwatch.com/docs/api/
 */
export async function getJustWatchAvailability(
  type: "movie" | "tv",
  tmdbId: number,
  country: string = "US"
): Promise<JustWatchAvailabilityResponse | null> {
  try {
    const locale = countryToLocale(country);
    const objectType = type === "movie" ? "movie" : "show";

    const token = getToken();
    if (!token) return null;

    const offersPath = `/offers/object_type/${objectType}/id_type/tmdb/locale/${locale}`;
    const [rawOffersData, providersData] = await Promise.all([
      fetchFromJustWatch(offersPath, { id: String(tmdbId) }),
      fetchFromJustWatch(`/providers/all/locale/${locale}`),
    ]);

    const offersData = rawOffersData as JustWatchOffersApiResponse;
    const offers = offersData?.offers ?? [];

    // DEBUG: Log raw response structure in development to identify unused fields
    if (process.env.NODE_ENV === "development" && offers.length > 0) {
      console.log("[JustWatch DEBUG] Sample offer structure:", JSON.stringify(offers[0], null, 2));
      console.log("[JustWatch DEBUG] Full response keys:", Object.keys(offersData));
      if (offersData && typeof offersData === "object") {
        const allKeys = new Set<string>();
        offers.forEach((offer: any) => {
          if (offer && typeof offer === "object") {
            Object.keys(offer).forEach(k => allKeys.add(k));
          }
        });
        console.log("[JustWatch DEBUG] All offer field keys found:", Array.from(allKeys).sort());
      }
    }

    // Build provider map first (needed for leavingSoon extraction and offer normalization)
    const providerMap = new Map<number, JustWatchProviderResponse>();
    (providersData as JustWatchProviderResponse[]).forEach((p) => providerMap.set(p.id, p));

    // Extract leaving soon offers
    // Check both: 1) top-level "leaving" array, 2) individual offers with expires_at/valid_until
    const leavingSoon: JustWatchLeavingSoon[] = [];
    const now = new Date();
    const processedProviderIds = new Set<number>(); // Avoid duplicates
    
    // First, check top-level "leaving" array if available
    if (offersData?.leaving && Array.isArray(offersData.leaving)) {
      offersData.leaving.forEach((leavingItem: any) => {
        if (leavingItem.provider_id && leavingItem.expires_at) {
          const expireDate = new Date(leavingItem.expires_at);
          if (!Number.isNaN(expireDate.getTime()) && expireDate > now) {
            const providerId = leavingItem.provider_id;
            if (!processedProviderIds.has(providerId)) {
              const provider = providerMap.get(providerId);
              const daysLeft = Math.ceil((expireDate.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
              const label = daysLeft === 1 
                ? "Leaving tomorrow"
                : daysLeft <= 7
                ? `Leaving in ${daysLeft} days`
                : expireDate.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
              
              leavingSoon.push({
                providerId: providerId,
                providerName: provider?.clear_name ?? `Provider ${providerId}`,
                iconUrl: buildImageUrl(provider?.icon_url),
                expiresAt: leavingItem.expires_at,
                label: label,
              });
              processedProviderIds.add(providerId);
            }
          }
        }
      });
    }
    
    // Also check individual offers for expires_at or valid_until
    offers.forEach((offer: any) => {
      const expiresAt = offer.expires_at || offer.valid_until;
      if (expiresAt && !processedProviderIds.has(offer.provider_id)) {
        const expireDate = new Date(expiresAt);
        if (!Number.isNaN(expireDate.getTime()) && expireDate > now) {
          const provider = providerMap.get(offer.provider_id);
          const daysLeft = Math.ceil((expireDate.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
          const label = daysLeft === 1 
            ? "Leaving tomorrow"
            : daysLeft <= 7
            ? `Leaving in ${daysLeft} days`
            : expireDate.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
          
          leavingSoon.push({
            providerId: offer.provider_id,
            providerName: provider?.clear_name ?? `Provider ${offer.provider_id}`,
            iconUrl: buildImageUrl(provider?.icon_url),
            expiresAt: expiresAt,
            label: label,
          });
          processedProviderIds.add(offer.provider_id);
        }
      }
    });
    
    // Sort by expiration date (soonest first)
    leavingSoon.sort((a, b) => new Date(a.expiresAt).getTime() - new Date(b.expiresAt).getTime());
    
    // Note: The JustWatch Content Partner API doesn't currently provide leaving soon data
    // (no expires_at/valid_until in offers, no top-level "leaving" array)
    // This code is kept for future API support but will gracefully return empty array

    const grouped = emptyGroupedOffers();
    const normalized: JustWatchOffer[] = [];

    for (const offer of offers) {
      const provider = providerMap.get(offer.provider_id);
      const normalizedOffer: JustWatchOffer = {
        providerId: offer.provider_id,
        providerName: provider?.clear_name ?? `Provider ${offer.provider_id}`,
        iconUrl: buildImageUrl(provider?.icon_url),
        monetizationType: offer.monetization_type ?? "other",
        retailPrice: offer.retail_price ?? null,
        currency: offer.currency ?? null,
        presentationType: offer.presentation_type ?? null,
        standardWebUrl: offer.urls?.standard_web ?? null,
        deepLinkUrl: offer.urls?.deeplink ?? null,
      };
      normalized.push(normalizedOffer);
      const key = normalizedOffer.monetizationType;
      if (!grouped[key]) grouped[key] = [];
      grouped[key].push(normalizedOffer);
    }

    (Object.keys(grouped) as JustWatchMonetization[]).forEach((key) => {
      grouped[key] = grouped[key] || [];
    });

    const ranks = offersData?.ranks
      ? {
          "1d": offersData.ranks["1d"],
          "7d": offersData.ranks["7d"],
          "30d": offersData.ranks["30d"],
        }
      : null;

    const countryUpper = country.toUpperCase();
    const upcoming: JustWatchUpcomingRelease[] = (offersData?.upcoming ?? [])
      .filter((u) => u.country === countryUpper)
      .map((u) => {
        const provider = providerMap.get(u.provider_id);
        return {
          country: u.country,
          providerId: u.provider_id,
          providerName: provider?.clear_name ?? `Provider ${u.provider_id}`,
          iconUrl: buildImageUrl(provider?.icon_url ?? null),
          releaseWindowFrom: u.release_window_from,
          releaseWindowTo: u.release_window_to,
          releaseType: u.release_type,
          label: formatUpcomingReleaseLabel(u.release_window_from, u.release_window_to),
        };
      });

    return {
      country: countryUpper,
      lastSyncedAt: null,
      offersByType: grouped,
      allOffers: normalized,
      upcoming: upcoming.length > 0 ? upcoming : undefined,
      leavingSoon: leavingSoon.length > 0 ? leavingSoon : undefined,
      ranks: ranks ?? undefined,
      fullPath: offersData?.full_path ?? null,
      credits: {
        text: "Data powered by JustWatch",
        logoUrl: "https://widget.justwatch.com/assets/JW_logo_color_10px.svg",
        url: "https://www.justwatch.com",
      },
    };
  } catch (error) {
    console.error("[JustWatch] Failed to load availability", error);
    if (error instanceof Error) {
      console.error("[JustWatch] Error message:", error.message);
    }
    return null;
  }
}

/**
 * Fetch Where to Watch for a specific TV season.
 * Uses the season dropdown value (season number); see JustWatch API:
 * https://apis.justwatch.com/docs/api/
 * Route: GET /offers/object_type/show/id_type/tmdb/season_number/{season_number}/locale/{locale}?id={showId}
 */
export async function getJustWatchSeasonAvailability(
  showTmdbId: number,
  seasonNumber: number,
  country: string = "US"
): Promise<JustWatchAvailabilityResponse | null> {
  try {
    const locale = countryToLocale(country);
    const token = getToken();
    if (!token) return null;

    const path = `/offers/object_type/show/id_type/tmdb/season_number/${seasonNumber}/locale/${locale}`;
    const [rawData, providersData] = await Promise.all([
      fetchFromJustWatch(path, { id: String(showTmdbId) }),
      fetchFromJustWatch(`/providers/all/locale/${locale}`),
    ]);

    const seasonData = rawData as JustWatchOffersApiResponse;
    const offers = seasonData?.offers ?? [];
    const providerMap = new Map<number, JustWatchProviderResponse>();
    (providersData as JustWatchProviderResponse[]).forEach((p) => providerMap.set(p.id, p));

    const grouped = emptyGroupedOffers();
    const normalized: JustWatchOffer[] = [];

    for (const offer of offers) {
      const provider = providerMap.get(offer.provider_id);
      const no: JustWatchOffer = {
        providerId: offer.provider_id,
        providerName: provider?.clear_name ?? `Provider ${offer.provider_id}`,
        iconUrl: buildImageUrl(provider?.icon_url),
        monetizationType: offer.monetization_type ?? "other",
        retailPrice: offer.retail_price ?? null,
        currency: offer.currency ?? null,
        presentationType: offer.presentation_type ?? null,
        standardWebUrl: offer.urls?.standard_web ?? null,
        deepLinkUrl: offer.urls?.deeplink ?? null,
      };
      normalized.push(no);
      const k = no.monetizationType;
      if (!grouped[k]) grouped[k] = [];
      grouped[k].push(no);
    }

    (Object.keys(grouped) as JustWatchMonetization[]).forEach((k) => {
      grouped[k] = grouped[k] || [];
    });

    const countryUpper = country.toUpperCase();
    const seasonUpcoming: JustWatchUpcomingRelease[] = (seasonData?.upcoming ?? [])
      .filter((u) => u.country === countryUpper)
      .map((u) => {
        const provider = providerMap.get(u.provider_id);
        return {
          country: u.country,
          providerId: u.provider_id,
          providerName: provider?.clear_name ?? `Provider ${u.provider_id}`,
          iconUrl: buildImageUrl(provider?.icon_url ?? null),
          releaseWindowFrom: u.release_window_from,
          releaseWindowTo: u.release_window_to,
          releaseType: u.release_type,
          label: formatUpcomingReleaseLabel(u.release_window_from, u.release_window_to),
        };
      });

    // Extract leaving soon for season offers
    // Check both: 1) top-level "leaving" array, 2) individual offers with expires_at/valid_until
    const seasonLeavingSoon: JustWatchLeavingSoon[] = [];
    const now = new Date();
    const processedProviderIds = new Set<number>(); // Avoid duplicates
    
    // First, check top-level "leaving" array if available
    if (seasonData?.leaving && Array.isArray(seasonData.leaving)) {
      seasonData.leaving.forEach((leavingItem: any) => {
        if (leavingItem.provider_id && leavingItem.expires_at) {
          const expireDate = new Date(leavingItem.expires_at);
          if (!Number.isNaN(expireDate.getTime()) && expireDate > now) {
            const providerId = leavingItem.provider_id;
            if (!processedProviderIds.has(providerId)) {
              const provider = providerMap.get(providerId);
              const daysLeft = Math.ceil((expireDate.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
              const label = daysLeft === 1 
                ? "Leaving tomorrow"
                : daysLeft <= 7
                ? `Leaving in ${daysLeft} days`
                : expireDate.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
              
              seasonLeavingSoon.push({
                providerId: providerId,
                providerName: provider?.clear_name ?? `Provider ${providerId}`,
                iconUrl: buildImageUrl(provider?.icon_url),
                expiresAt: leavingItem.expires_at,
                label: label,
              });
              processedProviderIds.add(providerId);
            }
          }
        }
      });
    }
    
    // Also check individual offers for expires_at or valid_until
    offers.forEach((offer: any) => {
      const expiresAt = offer.expires_at || offer.valid_until;
      if (expiresAt && !processedProviderIds.has(offer.provider_id)) {
        const expireDate = new Date(expiresAt);
        if (!Number.isNaN(expireDate.getTime()) && expireDate > now) {
          const provider = providerMap.get(offer.provider_id);
          const daysLeft = Math.ceil((expireDate.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
          const label = daysLeft === 1 
            ? "Leaving tomorrow"
            : daysLeft <= 7
            ? `Leaving in ${daysLeft} days`
            : expireDate.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
          
          seasonLeavingSoon.push({
            providerId: offer.provider_id,
            providerName: provider?.clear_name ?? `Provider ${offer.provider_id}`,
            iconUrl: buildImageUrl(provider?.icon_url),
            expiresAt: expiresAt,
            label: label,
          });
          processedProviderIds.add(offer.provider_id);
        }
      }
    });
    seasonLeavingSoon.sort((a, b) => new Date(a.expiresAt).getTime() - new Date(b.expiresAt).getTime());

    return {
      country: countryUpper,
      lastSyncedAt: null,
      offersByType: grouped,
      allOffers: normalized,
      upcoming: seasonUpcoming.length > 0 ? seasonUpcoming : undefined,
      leavingSoon: seasonLeavingSoon.length > 0 ? seasonLeavingSoon : undefined,
      fullPath: seasonData?.full_path ?? null,
      credits: {
        text: "Data powered by JustWatch",
        logoUrl: "https://widget.justwatch.com/assets/JW_logo_color_10px.svg",
        url: "https://www.justwatch.com",
      },
    };
  } catch (error) {
    console.error("[JustWatch] Failed to load season availability", error);
    return null;
  }
}

/**
 * Fetch "Why to Watch" recommendations from JustWatch.
 * @see https://apis.justwatch.com/docs/api/
 * Route: GET /recommendations/object_type/{object_type}/id_type/tmdb/locale/{locale}?id={tmdbId}
 */
export async function getJustWatchRecommendations(
  type: "movie" | "tv",
  tmdbId: number,
  country: string = "US",
  seasonNumber?: number | null
): Promise<JustWatchRecommendation[]> {
  try {
    const locale = countryToLocale(country);
    const objectType = type === "movie" ? "movie" : "show";
    const token = getToken();
    if (!token) return [];

    const hasSeasonNumber = type === "tv" && Number.isInteger(seasonNumber) && Number(seasonNumber) > 0;
    // TV recommendations route (season-specific per docs):
    // GET /whytowatch/recommendations/object_type/show/id_type/{id_type}/season_number/{season_number}/locale/{locale}?id={id}
    const seasonPath = hasSeasonNumber
      ? `/whytowatch/recommendations/object_type/show/id_type/tmdb/season_number/${seasonNumber}/locale/${locale}`
      : null;
    // Movie route (and TV fallback when season endpoint unavailable):
    // GET /whytowatch/recommendations/object_type/{object_type}/id_type/{id_type}/locale/{locale}?id={id}
    const titlePath = `/whytowatch/recommendations/object_type/${objectType}/id_type/tmdb/locale/${locale}`;
    const pathsToTry = seasonPath ? [seasonPath, titlePath] : [titlePath];

    let data: Record<string, unknown> | null = null;
    let lastError: Error | null = null;

    const readLists = (payload: Record<string, unknown>) => {
      const pick = (snake: string, camel: string) => {
        const value = payload[snake] ?? payload[camel];
        return Array.isArray(value) ? (value as Array<Record<string, unknown>>) : [];
      };
      return [
        ...pick("celebrity_recommendations", "celebrityrecommendations"),
        ...pick("editor_recommendations", "editorrecommendations"),
      ];
    };

    for (const path of pathsToTry) {
      const tryId = async (id: string) => {
        const payload = (await fetchFromJustWatch(path, { id })) as Record<string, unknown>;
        return { payload, count: readLists(payload).length };
      };
      try {
        const numeric = await tryId(String(tmdbId));
        if (numeric.count > 0) {
          data = numeric.payload;
          break;
        }
        // Season routes often 200 with empty lists. Keep going so the title route can fill in.
        data = data ?? numeric.payload;
      } catch (err) {
        const is404 = err instanceof Error && err.message.includes("404");
        if (!is404) {
          lastError = err instanceof Error ? err : new Error(String(err));
          continue;
        }
        try {
          const prefixed = await tryId(`tm${tmdbId}`);
          if (prefixed.count > 0) {
            data = prefixed.payload;
            break;
          }
          data = data ?? prefixed.payload;
        } catch (prefixedError) {
          lastError = prefixedError instanceof Error ? prefixedError : new Error(String(prefixedError));
        }
      }
    }

    if (!data) {
      if (lastError) throw lastError;
      return [];
    }

    const stringFrom = (value: unknown): string | null => {
      if (typeof value === "string" && value.trim().length > 0) return value;
      return null;
    };

    const pickList = (snake: string, camel: string) => {
      const value = (data as Record<string, unknown>)[snake] ?? (data as Record<string, unknown>)[camel];
      return Array.isArray(value) ? (value as Array<Record<string, unknown>>) : [];
    };
    const merged = [
      ...pickList("celebrity_recommendations", "celebrityrecommendations"),
      ...pickList("editor_recommendations", "editorrecommendations"),
    ];
    if (!merged.length) return [];

    const roleLabel = (value: string | null) => {
      if (!value) return undefined;
      const known: Record<string, string> = {
        JW_EDITOR: "Editor",
        EDITOR: "Editor",
        WRITER: "Writer",
        CELEBRITY: "Celebrity",
      };
      return known[value] ?? value.replace(/_/g, " ").toLowerCase().replace(/\b\w/g, (char) => char.toUpperCase());
    };
    const absoluteUrl = (value: string | null) => {
      if (!value) return undefined;
      if (value.startsWith("http://") || value.startsWith("https://")) return value;
      if (value.startsWith("/")) return `https://www.justwatch.com${value}`;
      return value;
    };

    return merged
      .slice(0, 40)
      .map((rec, idx): JustWatchRecommendation | null => {
        const title = stringFrom(rec.title);
        const content = stringFrom(rec.content);
        const text = [title, content].filter(Boolean).join(" — ").trim();
        if (!text) return null;

        const firstName = stringFrom(rec.first_name) ?? stringFrom(rec.firstName);
        const lastName = stringFrom(rec.last_name) ?? stringFrom(rec.lastName);
        const author = [firstName, lastName].filter(Boolean).join(" ").trim() || undefined;
        const authorRole = roleLabel(stringFrom(rec.type));
        const imageUrl = absoluteUrl(stringFrom(rec.image_url) ?? stringFrom(rec.imageUrl));
        const profileUrl = absoluteUrl(stringFrom(rec.url) ?? stringFrom(rec.profileUrl));

        const recommendation: JustWatchRecommendation = {
          id: `${tmdbId}-whytowatch-${idx}`,
          text,
          source: "JustWatch",
        };
        if (author) recommendation.author = author;
        if (authorRole) recommendation.authorRole = authorRole;
        if (imageUrl) recommendation.imageUrl = imageUrl;
        if (profileUrl) recommendation.profileUrl = profileUrl;
        return recommendation;
      })
      .filter((r): r is JustWatchRecommendation => r !== null);
  } catch (error) {
    // Some locales/titles legitimately have no recommendations endpoint data.
    // Treat upstream 404 as "no recommendations" instead of a noisy error.
    if (error instanceof Error && (error.message.includes("404") || error.message.includes("403 Forbidden"))) {
      if (process.env.NODE_ENV === "development") {
        console.info("[JustWatch] Recommendations unavailable (404/403). Returning empty list.", {
          type,
          tmdbId,
          seasonNumber,
          country,
        });
      }
      return [];
    }
    console.error("[JustWatch] Failed to load recommendations", error);
    return [];
  }
}

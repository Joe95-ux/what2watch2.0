import { normalizeDashboardLayout, type DashboardLayout } from "@/lib/dashboard-layout";
import {
  isMediaType,
  normalizeGenreIds,
  normalizePreferredTypes,
  parseId,
  type PreferredMediaType,
} from "@/lib/user-preferences";

const PRIMARY_COLORS = ["neutral", "emerald", "red", "blue"];
const MAX_GENRE_INPUT = 50;
const MAX_PROVIDERS = 1000;

export type PreferencesUpdate = {
  favoriteGenres?: number[];
  dislikedGenres?: number[];
  preferredTypes?: PreferredMediaType[];
  onboardingCompleted?: boolean;
  selectedProviders?: number[];
  primaryColor?: string;
  dashboardLayout?: DashboardLayout;
};

export type ParsedPreferencesUpdate =
  | { ok: true; update: PreferencesUpdate }
  | { ok: false; error: string };

function readIds(value: unknown, field: string, max: number): number[] {
  if (!Array.isArray(value)) throw new Error(`${field} must be an array`);
  if (value.length > max) throw new Error(`${field} has too many entries`);
  const ids = value.map(parseId);
  if (ids.some((id) => id == null || id > 2147483647)) {
    throw new Error(`${field} must contain positive integer IDs`);
  }
  return Array.from(new Set(ids as number[]));
}

/** Validates a partial update. Fields that are absent are left untouched. */
export function parsePreferencesUpdate(body: unknown): ParsedPreferencesUpdate {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { ok: false, error: "Request body must be an object" };
  }
  const input = body as Record<string, unknown>;
  const has = (field: string) => input[field] !== undefined;
  const update: PreferencesUpdate = {};

  try {
    if (has("favoriteGenres")) {
      update.favoriteGenres = normalizeGenreIds(readIds(input.favoriteGenres, "favoriteGenres", MAX_GENRE_INPUT));
    }
    if (has("dislikedGenres")) {
      update.dislikedGenres = normalizeGenreIds(readIds(input.dislikedGenres, "dislikedGenres", MAX_GENRE_INPUT));
    }
    if (has("preferredTypes")) {
      const types = input.preferredTypes;
      if (!Array.isArray(types) || !types.every(isMediaType)) {
        throw new Error('preferredTypes must only contain "movie" or "tv"');
      }
      update.preferredTypes = normalizePreferredTypes(types);
    }
    if (has("onboardingCompleted")) {
      if (typeof input.onboardingCompleted !== "boolean") {
        throw new Error("onboardingCompleted must be a boolean");
      }
      update.onboardingCompleted = input.onboardingCompleted;
    }
    if (has("selectedProviders")) {
      update.selectedProviders = readIds(input.selectedProviders, "selectedProviders", MAX_PROVIDERS);
    }
    if (has("primaryColor")) {
      if (typeof input.primaryColor !== "string" || !PRIMARY_COLORS.includes(input.primaryColor)) {
        throw new Error("primaryColor is not supported");
      }
      update.primaryColor = input.primaryColor;
    }
    if (has("dashboardLayout")) {
      const layout = input.dashboardLayout;
      if (!layout || typeof layout !== "object" || Array.isArray(layout)) {
        throw new Error("dashboardLayout must be an object");
      }
      update.dashboardLayout = normalizeDashboardLayout(layout);
    }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Invalid preferences" };
  }

  if (Object.keys(update).length === 0) {
    return { ok: false, error: "No preferences provided" };
  }
  return { ok: true, update };
}

export function touchesTaste(update: PreferencesUpdate): boolean {
  return (
    update.favoriteGenres !== undefined ||
    update.dislikedGenres !== undefined ||
    update.preferredTypes !== undefined
  );
}

/** Keeps a genre from being both liked and disliked. The field being updated wins. */
export function resolveGenreConflicts(
  update: PreferencesUpdate,
  existing: { favoriteGenres?: unknown; dislikedGenres?: unknown } | null | undefined
): PreferencesUpdate {
  const { favoriteGenres, dislikedGenres } = update;
  if (favoriteGenres && dislikedGenres) {
    return { ...update, dislikedGenres: dislikedGenres.filter((id) => !favoriteGenres.includes(id)) };
  }
  if (favoriteGenres) {
    const current = normalizeGenreIds(existing?.dislikedGenres);
    const kept = current.filter((id) => !favoriteGenres.includes(id));
    return kept.length === current.length ? update : { ...update, dislikedGenres: kept };
  }
  if (dislikedGenres) {
    const current = normalizeGenreIds(existing?.favoriteGenres);
    const kept = current.filter((id) => !dislikedGenres.includes(id));
    return kept.length === current.length ? update : { ...update, favoriteGenres: kept };
  }
  return update;
}

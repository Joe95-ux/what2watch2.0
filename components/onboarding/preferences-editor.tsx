"use client";

import { useState } from "react";
import { Check, ChevronDown, Film, Tv, X } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  genreAppliesTo,
  genreName,
  MAX_DISLIKED_GENRES,
  MAX_FAVORITE_GENRES,
  PREFERENCE_GENRES,
  preferencesProblem,
  type ContentPreferences,
  type PreferredMediaType,
} from "@/lib/user-preferences";

interface PreferencesEditorProps {
  value: ContentPreferences;
  onChange: (value: ContentPreferences) => void;
  disabled?: boolean;
  /** Use the onboarding teal instead of the app's primary color. */
  tone?: "primary" | "teal";
}

const TYPE_OPTIONS: { id: string; label: string; types: PreferredMediaType[] }[] = [
  { id: "both", label: "Both", types: ["movie", "tv"] },
  { id: "movie", label: "Movies", types: ["movie"] },
  { id: "tv", label: "TV shows", types: ["tv"] },
];

const chip =
  "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
const idleChip = "border-border text-foreground hover:bg-accent";

function optionsFor(selected: number[], types: PreferredMediaType[]) {
  const options = PREFERENCE_GENRES.filter((g) => selected.includes(g.id) || genreAppliesTo(g.id, types));
  const extra = selected
    .filter((id) => !options.some((g) => g.id === id))
    .map((id) => ({ id, name: genreName(id) ?? "" }))
    .filter((g) => g.name);
  return [...options, ...extra];
}

export default function PreferencesEditor({ value, onChange, disabled, tone = "primary" }: PreferencesEditorProps) {
  const { favoriteGenres, dislikedGenres, preferredTypes } = value;
  const [showDislikes, setShowDislikes] = useState(dislikedGenres.length > 0);
  const activeChip =
    tone === "teal"
      ? "border-transparent bg-gradient-to-r from-[#066f72] to-[#0d9488] text-white"
      : "border-primary bg-primary text-primary-foreground";
  const problem = preferencesProblem(value);
  const activeType = preferredTypes.length === 1 ? preferredTypes[0] : "both";

  const selectType = (types: PreferredMediaType[]) => {
    // Keep the user's leading type first when both are chosen.
    const next = types.length > 1 && preferredTypes[0] === "tv" ? (["tv", "movie"] as PreferredMediaType[]) : types;
    onChange({ ...value, preferredTypes: next });
  };

  const toggleFavorite = (id: number) => {
    if (favoriteGenres.includes(id)) {
      onChange({ ...value, favoriteGenres: favoriteGenres.filter((g) => g !== id) });
    } else if (favoriteGenres.length < MAX_FAVORITE_GENRES) {
      onChange({
        ...value,
        favoriteGenres: [...favoriteGenres, id],
        dislikedGenres: dislikedGenres.filter((g) => g !== id),
      });
    }
  };

  const toggleDislike = (id: number) => {
    if (dislikedGenres.includes(id)) {
      onChange({ ...value, dislikedGenres: dislikedGenres.filter((g) => g !== id) });
    } else if (dislikedGenres.length < MAX_DISLIKED_GENRES) {
      onChange({ ...value, dislikedGenres: [...dislikedGenres, id] });
    }
  };

  const dislikeOptions = optionsFor(dislikedGenres, preferredTypes).filter((g) => !favoriteGenres.includes(g.id));

  return (
    <div className="space-y-6 text-left">
      <fieldset className="space-y-3" disabled={disabled}>
        <legend className="text-sm font-medium mb-3">What do you watch?</legend>
        <div className="flex flex-wrap gap-2">
          {TYPE_OPTIONS.map((option) => {
            const active = activeType === option.id;
            return (
              <button
                key={option.id}
                type="button"
                aria-pressed={active}
                onClick={() => selectType(option.types)}
                className={cn(chip, "px-4 py-2", active ? activeChip : idleChip)}
              >
                {option.types.includes("movie") && <Film className="h-4 w-4" />}
                {option.types.includes("tv") && <Tv className="h-4 w-4" />}
                {option.label}
              </button>
            );
          })}
        </div>
      </fieldset>

      <fieldset className="space-y-3" disabled={disabled}>
        <legend className="text-sm font-medium mb-1">
          Favorite genres{" "}
          <span className="font-normal text-muted-foreground">
            ({favoriteGenres.length}/{MAX_FAVORITE_GENRES})
          </span>
        </legend>
        <p className="text-xs text-muted-foreground">
          Pick up to {MAX_FAVORITE_GENRES}. The first five you choose shape most of your recommendations.
        </p>
        <div className="flex flex-wrap gap-2">
          {optionsFor(favoriteGenres, preferredTypes).map((genre) => {
            const rank = favoriteGenres.indexOf(genre.id);
            const active = rank >= 0;
            return (
              <button
                key={genre.id}
                type="button"
                aria-pressed={active}
                disabled={!active && favoriteGenres.length >= MAX_FAVORITE_GENRES}
                onClick={() => toggleFavorite(genre.id)}
                className={cn(chip, active ? activeChip : idleChip)}
              >
                {active &&
                  (rank < 5 ? (
                    <span className="text-xs font-semibold tabular-nums opacity-80">{rank + 1}</span>
                  ) : (
                    <Check className="h-3.5 w-3.5" />
                  ))}
                {genre.name}
              </button>
            );
          })}
        </div>
        {problem && favoriteGenres.length > 0 && (
          <p role="alert" className="text-xs text-destructive">{problem}</p>
        )}
      </fieldset>

      <div className="space-y-3">
        <button
          type="button"
          aria-expanded={showDislikes}
          onClick={() => setShowDislikes((open) => !open)}
          className="inline-flex items-center gap-1.5 text-sm font-medium cursor-pointer"
        >
          Genres to avoid
          {dislikedGenres.length > 0 && (
            <span className="font-normal text-muted-foreground">({dislikedGenres.length})</span>
          )}
          <ChevronDown className={cn("h-4 w-4 transition-transform", showDislikes && "rotate-180")} />
        </button>
        {showDislikes && (
          <fieldset className="space-y-3" disabled={disabled}>
            <legend className="sr-only">Genres to avoid</legend>
            <p className="text-xs text-muted-foreground">
              Optional. We&apos;ll keep these out of your recommendations.
            </p>
            <div className="flex flex-wrap gap-2">
              {dislikeOptions.map((genre) => {
                const active = dislikedGenres.includes(genre.id);
                return (
                  <button
                    key={genre.id}
                    type="button"
                    aria-pressed={active}
                    disabled={!active && dislikedGenres.length >= MAX_DISLIKED_GENRES}
                    onClick={() => toggleDislike(genre.id)}
                    className={cn(
                      chip,
                      active ? "border-destructive bg-destructive/10 text-destructive" : idleChip
                    )}
                  >
                    {active && <X className="h-3.5 w-3.5" />}
                    {genre.name}
                  </button>
                );
              })}
            </div>
          </fieldset>
        )}
      </div>
    </div>
  );
}

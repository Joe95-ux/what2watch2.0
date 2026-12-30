"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useQueryClient } from "@tanstack/react-query";
import { Loader2, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import PreferencesEditor from "@/components/onboarding/preferences-editor";
import { saveUserPreferences, useUserPreferences } from "@/hooks/use-user-preferences";
import {
  normalizeContentPreferences,
  onboardingHref,
  preferencesProblem,
  type ContentPreferences,
} from "@/lib/user-preferences";

export type SettingsPreferences = {
  favoriteGenres: number[];
  dislikedGenres?: number[];
  preferredTypes?: string[];
  onboardingCompleted: boolean;
};

const signature = (prefs: ContentPreferences) =>
  [prefs.favoriteGenres.join(), [...prefs.dislikedGenres].sort().join(), prefs.preferredTypes.join()].join("|");

export function SettingsPreferencesSection({ initial }: { initial: SettingsPreferences | null }) {
  const queryClient = useQueryClient();
  const { data: live } = useUserPreferences();
  const source: SettingsPreferences | null = live ?? initial;
  const saved = useMemo(() => normalizeContentPreferences(source), [source]);
  const completed = source?.onboardingCompleted === true;

  // Null means "show what's saved", so background updates appear until the user edits.
  const [draft, setDraft] = useState<ContentPreferences | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const value = draft ?? saved;
  const isDirty = draft !== null && signature(draft) !== signature(saved);
  const problem = preferencesProblem(value);

  const handleSave = async () => {
    if (problem || isSaving) return;
    setIsSaving(true);
    try {
      await saveUserPreferences(queryClient, { ...value, onboardingCompleted: true });
      setDraft(null);
      toast.success("Preferences saved");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to save preferences");
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-semibold mb-2">Preferences</h2>
        <p className="text-muted-foreground">Customize your content recommendations and experience</p>
      </div>
      <Separator />

      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 rounded-lg border border-border p-4">
        <div className="space-y-1">
          <p className="text-sm font-medium">Taste quiz</p>
          <p className="text-sm text-muted-foreground">
            {completed
              ? "Rate a few titles again to refresh the genres below."
              : "Rate a few titles and we'll work out your genres for you."}
          </p>
        </div>
        <Button asChild variant={completed ? "outline" : "default"} className="shrink-0 cursor-pointer">
          <Link href={onboardingHref({ update: completed, returnTo: "/settings?section=preferences" })}>
            <Sparkles className="h-4 w-4 mr-2" />
            {completed ? "Retake quiz" : "Start onboarding"}
          </Link>
        </Button>
      </div>

      <PreferencesEditor value={value} onChange={setDraft} disabled={isSaving} />

      <div className="flex flex-wrap items-center gap-3">
        <Button onClick={handleSave} disabled={!isDirty || isSaving || problem !== null} className="cursor-pointer">
          {isSaving && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
          Save preferences
        </Button>
        {isDirty && (
          <Button variant="ghost" onClick={() => setDraft(null)} disabled={isSaving} className="cursor-pointer">
            Discard changes
          </Button>
        )}
        {isDirty && problem && value.favoriteGenres.length === 0 && (
          <p className="text-sm text-muted-foreground">{problem}</p>
        )}
      </div>

      <p className="text-xs text-muted-foreground">
        Your genres also adapt over time as you add titles to your list.
      </p>
    </div>
  );
}

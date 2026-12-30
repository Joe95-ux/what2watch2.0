"use client";

import { useState, useEffect, useRef, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useUser } from "@clerk/nextjs";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Check } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import OnboardingStepIndicator from "@/components/onboarding/step-indicator";
import ContentSelection, { type OnboardingVerdict } from "@/components/onboarding/content-selection";
import LoadingScreen from "@/components/onboarding/loading-screen";
import PreferencesEditor from "@/components/onboarding/preferences-editor";
import {
  saveUserPreferences,
  useUserPreferences,
  type UserPreferences,
  type UserPreferencesUpdate,
} from "@/hooks/use-user-preferences";
import { ONBOARDING_PHASES } from "@/lib/onboarding-content";
import {
  ALL_MEDIA_TYPES,
  contentKey,
  derivePreferencesFromChoices,
  normalizeContentPreferences,
  preferencesProblem,
  safeReturnPath,
  type ContentPreferences,
  type OnboardingChoice,
} from "@/lib/user-preferences";

type OnboardingStep = "signup" | "welcome" | "content" | "review";

const steps: OnboardingStep[] = ["welcome", "content", "review"];
const NEW_ACCOUNT_WINDOW_MS = 15 * 60 * 1000;
const SETTINGS_HREF = "/settings?section=preferences";
const PRIMARY_BUTTON =
  "bg-gradient-to-r from-[#066f72] to-[#0d9488] hover:from-[#055a5d] hover:to-[#0a7a6e] text-white h-11 text-base cursor-pointer";

const PHASE_COPY: Record<number, string> = {
  1: "Let's start with some popular titles",
  2: "Now let's see some top-rated content",
  3: "Finally, let's explore diverse genres",
};

type Recorded = OnboardingChoice & { verdict: OnboardingVerdict };

function PreparingScreen() {
  return <LoadingScreen title="Getting things ready..." subtitle={null} />;
}

function OnboardingContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, isLoaded } = useUser();
  const preferencesQuery = useUserPreferences();
  // Captured once, so saving at the end doesn't flip the flow into update mode.
  const [initial, setInitial] = useState<{ preferences: UserPreferences | null; isNewAccount: boolean } | null>(null);

  useEffect(() => {
    if (isLoaded && !user) router.replace("/sign-in");
  }, [isLoaded, user, router]);

  if (!initial && user && preferencesQuery.isFetchedAfterMount && preferencesQuery.isSuccess) {
    const createdAt = user.createdAt ? new Date(user.createdAt).getTime() : 0;
    setInitial({
      preferences: preferencesQuery.data ?? null,
      isNewAccount: Date.now() - createdAt < NEW_ACCOUNT_WINDOW_MS,
    });
  }

  const { refetch } = preferencesQuery;
  const needsFreshData = Boolean(user) && !initial;
  useEffect(() => {
    // The shared cache may predate this visit, so always confirm with the server.
    if (needsFreshData) void refetch({ cancelRefetch: false });
  }, [needsFreshData, refetch]);

  if (initial) {
    return (
      <OnboardingFlow
        existing={initial.preferences}
        isNewAccount={initial.isNewAccount}
        returnTo={safeReturnPath(searchParams.get("returnTo"))}
      />
    );
  }

  if (user && preferencesQuery.isError && !preferencesQuery.isFetching) {
    return (
      <div className="min-h-full bg-background flex flex-col items-center justify-center gap-4 p-6 text-center">
        <div className="space-y-1">
          <h1 className="text-xl font-semibold">We couldn&apos;t load your preferences</h1>
          <p className="text-muted-foreground">Check your connection and try again.</p>
        </div>
        <div className="flex gap-2">
          <Button className="cursor-pointer" onClick={() => void refetch()}>
            Try again
          </Button>
          <Button variant="outline" className="cursor-pointer" onClick={() => router.replace("/browse")}>
            Go to Browse
          </Button>
        </div>
      </div>
    );
  }

  return <PreparingScreen />;
}

function OnboardingFlow({
  existing,
  isNewAccount,
  returnTo,
}: {
  existing: UserPreferences | null;
  isNewAccount: boolean;
  returnTo: string | null;
}) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const isUpdateMode = existing?.onboardingCompleted === true;
  const saved = normalizeContentPreferences(existing);
  const exitHref = returnTo ?? (isUpdateMode ? SETTINGS_HREF : "/browse");

  const [currentStep, setCurrentStep] = useState<OnboardingStep>(
    isUpdateMode ? "content" : isNewAccount ? "signup" : "welcome"
  );
  const [currentPhase, setCurrentPhase] = useState(1);
  const [seen, setSeen] = useState<Set<string>>(new Set());
  const [choices, setChoices] = useState<Recorded[]>([]);
  // Mirrors `choices` so the last card of a round is counted in the same tick.
  const choicesRef = useRef<Recorded[]>([]);
  const [draft, setDraft] = useState<ContentPreferences>(saved);
  const [draftFromChoices, setDraftFromChoices] = useState(false);
  const [saving, setSaving] = useState<"save" | "skip" | null>(null);
  const savingRef = useRef(false);

  useEffect(() => {
    if (currentStep !== "signup") return;
    const timer = setTimeout(() => setCurrentStep("welcome"), 1500);
    return () => clearTimeout(timer);
  }, [currentStep]);

  const goTo = (step: OnboardingStep) => {
    setCurrentStep(step);
    window.scrollTo({ top: 0 });
  };

  const leave = () => router.replace(exitHref);

  const persist = async (update: UserPreferencesUpdate, mode: "save" | "skip") => {
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(mode);
    try {
      await Promise.all([
        saveUserPreferences(queryClient, { ...update, onboardingCompleted: true }),
        new Promise((resolve) => setTimeout(resolve, mode === "save" ? 1200 : 0)),
      ]);
      if (mode === "save") toast.success("Preferences saved");
      leave();
    } catch (error) {
      console.error("Error saving onboarding preferences:", error);
      toast.error(error instanceof Error ? error.message : "Failed to save preferences");
      savingRef.current = false;
      setSaving(null);
    }
  };

  const handleSkip = () => {
    if (isUpdateMode) {
      leave();
      return;
    }
    // Only mark onboarding done, keeping anything already learned from activity.
    void persist(existing?.preferredTypes?.length ? {} : { preferredTypes: ALL_MEDIA_TYPES }, "skip");
  };

  const recordChoices = (next: Recorded[]) => {
    choicesRef.current = next;
    setChoices(next);
  };

  const handleChoice = (content: OnboardingChoice, verdict: OnboardingVerdict) => {
    const key = contentKey(content);
    recordChoices([...choicesRef.current.filter((c) => contentKey(c) !== key), { ...content, verdict }]);
  };

  const handleUndo = (content: OnboardingChoice) => {
    const key = contentKey(content);
    recordChoices(choicesRef.current.filter((c) => contentKey(c) !== key));
  };

  const openReview = () => {
    const liked = choicesRef.current.filter((c) => c.verdict === "like");
    const disliked = choicesRef.current.filter((c) => c.verdict === "dislike");
    const derived = derivePreferencesFromChoices(liked, disliked);
    const hasSignal = derived.favoriteGenres.length > 0;
    setDraftFromChoices(hasSignal);
    setDraft(
      hasSignal
        ? {
            ...derived,
            dislikedGenres: Array.from(new Set([...derived.dislikedGenres, ...saved.dislikedGenres])).filter(
              (id) => !derived.favoriteGenres.includes(id)
            ),
          }
        : saved
    );
    goTo("review");
  };

  const handlePhaseComplete = (shown: string[]) => {
    setSeen((prev) => new Set([...Array.from(prev), ...shown]));
    if (currentPhase < ONBOARDING_PHASES) {
      setCurrentPhase(currentPhase + 1);
      window.scrollTo({ top: 0 });
    } else {
      openReview();
    }
  };

  const likedCount = choices.filter((c) => c.verdict === "like").length;
  const problem = preferencesProblem(draft);

  return (
    <div className="min-h-full bg-background flex flex-col">
      {saving &&
        (saving === "save" ? <LoadingScreen /> : <LoadingScreen title="One moment..." subtitle={null} />)}

      {!isUpdateMode && (
        <OnboardingStepIndicator
          currentStep={Math.max(steps.indexOf(currentStep), 0) + 1}
          totalSteps={steps.length}
        />
      )}

      <main
        className={cn(
          "flex flex-1 flex-col justify-center w-full max-w-2xl mx-auto px-4 sm:px-6 pb-10",
          isUpdateMode ? "pt-10" : "pt-28"
        )}
      >
        {currentStep === "signup" && (
          <div className="space-y-6 text-center animate-in fade-in-50 duration-500">
            <div className="space-y-4">
              <div className="flex justify-center">
                <div className="relative">
                  <div className="absolute inset-0 rounded-full bg-primary/20 animate-ping"></div>
                  <div className="relative rounded-full bg-primary/10 p-6">
                    <Check className="h-12 w-12 text-primary animate-in zoom-in duration-300" />
                  </div>
                </div>
              </div>
              <h1 className="text-4xl sm:text-5xl font-semibold tracking-tight">Account Created!</h1>
              <p className="text-lg text-muted-foreground">
                You&apos;ve successfully signed up. Let&apos;s set up your personalized experience.
              </p>
            </div>
            <div className="flex items-center justify-center gap-2 text-sm text-muted-foreground pt-4">
              <div className="animate-spin rounded-full h-4 w-4 border-2 border-primary border-t-transparent"></div>
              <span>Preparing your workspace...</span>
            </div>
          </div>
        )}

        {currentStep === "welcome" && (
          <div className="space-y-6 text-center animate-in fade-in-50 duration-500">
            <div className="space-y-4">
              <h1 className="text-4xl sm:text-5xl font-semibold tracking-tight">Welcome to What2Watch</h1>
              <p className="text-lg text-muted-foreground">
                Let&apos;s personalize your experience. Tell us what movies and TV shows you love.
              </p>
            </div>
            <div className="flex flex-col sm:flex-row gap-3 justify-center pt-4">
              <Button size="lg" onClick={() => goTo("content")} className={PRIMARY_BUTTON}>
                Get Started
              </Button>
              <Button
                size="lg"
                variant="outline"
                onClick={handleSkip}
                disabled={saving !== null}
                className="h-11 text-base cursor-pointer"
              >
                Skip for Now
              </Button>
            </div>
            <button
              type="button"
              onClick={openReview}
              className="text-sm text-muted-foreground underline-offset-4 hover:underline hover:text-foreground cursor-pointer"
            >
              Or choose genres yourself
            </button>
          </div>
        )}

        {currentStep === "content" && (
          <div className="space-y-6 animate-in fade-in-50 slide-in-from-bottom-4 duration-500">
            <div className="space-y-2 text-center">
              <h1 className="text-[22px] font-semibold tracking-tight">
                {isUpdateMode ? "Refresh your taste" : "What movies and TV shows do you love?"}
              </h1>
              <p className="text-[1rem] text-muted-foreground">{PHASE_COPY[currentPhase]}</p>

              <div
                className="flex items-center justify-center gap-2 mt-4"
                role="img"
                aria-label={`Round ${currentPhase} of ${ONBOARDING_PHASES}`}
              >
                {Array.from({ length: ONBOARDING_PHASES }, (_, i) => i + 1).map((phaseNum) => (
                  <div key={phaseNum} className="flex items-center gap-2">
                    <div
                      className={cn(
                        "h-2 w-8 rounded-full transition-all duration-300",
                        phaseNum <= currentPhase
                          ? "bg-gradient-to-r from-[#066f72] to-[#0d9488]"
                          : "bg-transparent border-2 border-dashed border-muted-foreground/40"
                      )}
                    />
                    {phaseNum < ONBOARDING_PHASES && (
                      <div
                        className={cn(
                          "w-6 transition-all duration-300",
                          phaseNum < currentPhase
                            ? "h-0.5 bg-gradient-to-r from-[#066f72] to-[#0d9488]"
                            : "h-px border-t border-dashed border-muted-foreground/40"
                        )}
                      />
                    )}
                  </div>
                ))}
              </div>
            </div>

            <ContentSelection
              key={currentPhase}
              phase={currentPhase}
              seen={seen}
              onChoice={handleChoice}
              onUndo={handleUndo}
              onPhaseComplete={handlePhaseComplete}
              onChooseManually={openReview}
            />

            <div className="flex justify-center">
              {likedCount > 0 ? (
                <Button size="lg" variant="outline" onClick={openReview} className="h-11 text-base cursor-pointer">
                  Finish with {likedCount} like{likedCount !== 1 ? "s" : ""}
                </Button>
              ) : (
                <Button
                  size="lg"
                  variant="outline"
                  onClick={handleSkip}
                  disabled={saving !== null}
                  className="h-11 text-base cursor-pointer"
                >
                  {isUpdateMode ? "Cancel" : "Skip for now"}
                </Button>
              )}
            </div>
          </div>
        )}

        {currentStep === "review" && (
          <div className="space-y-8 animate-in fade-in-50 slide-in-from-bottom-4 duration-500">
            <div className="space-y-2 text-center">
              <h1 className="text-2xl font-semibold tracking-tight">
                {draftFromChoices ? "Here's what we think you'll like" : "Choose what you like"}
              </h1>
              <p className="text-muted-foreground">
                {draftFromChoices
                  ? isUpdateMode
                    ? "Adjust anything before replacing your current preferences."
                    : "Adjust anything before we build your feed."
                  : "Pick the genres you want to see more of."}
              </p>
            </div>

            <PreferencesEditor value={draft} onChange={setDraft} disabled={saving !== null} tone="teal" />

            <div className="flex flex-col sm:flex-row gap-3 justify-center">
              <Button
                size="lg"
                onClick={() => void persist(draft, "save")}
                disabled={saving !== null || problem !== null}
                className={PRIMARY_BUTTON}
              >
                Save preferences
              </Button>
              {choices.length === 0 && !isUpdateMode && (
                <Button
                  size="lg"
                  variant="outline"
                  onClick={() => goTo("content")}
                  disabled={saving !== null}
                  className="h-11 text-base cursor-pointer"
                >
                  Rate titles instead
                </Button>
              )}
              <Button
                size="lg"
                variant="ghost"
                onClick={handleSkip}
                disabled={saving !== null}
                className="h-11 text-base cursor-pointer"
              >
                {isUpdateMode ? "Cancel" : "Skip for now"}
              </Button>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}

export default function OnboardingPage() {
  return (
    <Suspense fallback={<PreparingScreen />}>
      <OnboardingContent />
    </Suspense>
  );
}

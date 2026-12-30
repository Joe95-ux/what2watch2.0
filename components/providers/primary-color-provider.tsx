"use client";

import { useEffect } from "react";
import { useSyncUserPreferencesWithAuth, useUserPreferences } from "@/hooks/use-user-preferences";

export function PrimaryColorProvider() {
  useSyncUserPreferencesWithAuth();
  const { data: preferences } = useUserPreferences();

  useEffect(() => {
    if (typeof document === "undefined") return;
    
    const primaryColor = preferences?.primaryColor || "emerald";
    document.documentElement.setAttribute("data-primary-color", primaryColor);
  }, [preferences?.primaryColor]);

  return null;
}

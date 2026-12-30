"use client";

import { Loader2 } from "lucide-react";

export default function LoadingScreen({
  title = "Customizing your feed...",
  subtitle = "This will only take a moment",
}: {
  title?: string;
  subtitle?: string | null;
}) {
  return (
    <div role="status" className="fixed inset-0 z-50 flex items-center justify-center bg-background">
      <div className="text-center">
        <Loader2 className="h-12 w-12 animate-spin text-[#066f72] mx-auto mb-4" />
        <p className="text-lg font-medium text-foreground">{title}</p>
        {subtitle && <p className="text-sm text-muted-foreground mt-2">{subtitle}</p>}
      </div>
    </div>
  );
}

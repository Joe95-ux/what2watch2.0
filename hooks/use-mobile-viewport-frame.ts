"use client";

import { useEffect, useState } from "react";

type ViewportFrame = {
  top: number;
  height: number;
};

/**
 * Size a mobile overlay to the visible viewport.
 * 100dvh and safe-area padding still leave the bottom under or above
 * the browser toolbar on iOS and Android.
 */
export function useMobileViewportFrame(enabled: boolean) {
  const [frame, setFrame] = useState<ViewportFrame | null>(null);

  useEffect(() => {
    if (!enabled) {
      setFrame(null);
      return;
    }

    const update = () => {
      const viewport = window.visualViewport;
      setFrame({
        top: viewport?.offsetTop ?? 0,
        height: viewport?.height ?? window.innerHeight,
      });
    };

    update();
    window.visualViewport?.addEventListener("resize", update);
    window.visualViewport?.addEventListener("scroll", update);
    window.addEventListener("resize", update);
    window.addEventListener("orientationchange", update);

    return () => {
      window.visualViewport?.removeEventListener("resize", update);
      window.visualViewport?.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
      window.removeEventListener("orientationchange", update);
    };
  }, [enabled]);

  return frame;
}

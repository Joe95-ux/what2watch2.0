"use client";

import Image from "next/image";
import { getPosterUrl, getBackdropUrl } from "@/lib/tmdb";

interface CollectionBannerProps {
  imageUrl?: string | null;
  fallbackGradient?: boolean;
}

export function CollectionBanner({ imageUrl, fallbackGradient = true }: CollectionBannerProps) {
  return (
    <div className="relative -mt-[65px] h-[30vh] min-h-[200px] max-h-[300px] overflow-hidden bg-[rgb(1,10,15)] sm:h-[40vh] sm:min-h-[250px] md:h-[50vh] md:min-h-[300px]">
      {imageUrl ? (
        <>
          <Image
            src={imageUrl}
            alt="Banner"
            fill
            className="object-cover"
            sizes="100vw"
            unoptimized
          />
          <div className="absolute inset-0 bg-[rgb(1,10,15)]/45" />
          <div className="absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-[rgb(1,10,15)] to-transparent" />
          <div className="absolute inset-x-0 bottom-0 h-[48%] bg-gradient-to-t from-background via-background/75 to-transparent" />
        </>
      ) : fallbackGradient ? (
        <>
          <div className="h-full w-full bg-gradient-to-br from-blue-500/30 via-purple-500/30 to-pink-500/30" />
          <div className="absolute inset-x-0 bottom-0 h-[48%] bg-gradient-to-t from-background via-background/75 to-transparent" />
        </>
      ) : null}
    </div>
  );
}


"use client";

import Image from "next/image";
import { ImageIcon } from "lucide-react";
import { getBackdropUrl, getPosterUrl } from "@/lib/tmdb";
import { cn } from "@/lib/utils";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

export function TitleArtworkPicker({
  kind,
  paths,
  currentPath,
  defaultPath,
  disabled,
  onSelect,
  className,
}: {
  kind: "poster" | "backdrop";
  paths: string[];
  currentPath: string | null;
  defaultPath: string | null;
  disabled?: boolean;
  onSelect: (path: string | null) => void;
  className?: string;
}) {
  const choices = Array.from(new Set([defaultPath, ...paths].filter((path): path is string => !!path)));

  if (choices.length < 2) return null;

  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={kind === "poster" ? "Change poster" : "Change backdrop"}
          disabled={disabled}
          onClick={(event) => event.stopPropagation()}
          className={cn(
            "absolute z-20 flex h-7 w-7 items-center justify-center rounded-full bg-black/35 text-white/60 opacity-0 transition-opacity hover:bg-black/55 hover:text-white focus-visible:opacity-100 group-hover:opacity-100 max-lg:opacity-35",
            className ?? "bottom-2 right-2"
          )}
        >
          <ImageIcon className="h-3.5 w-3.5" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        side="top"
        className="w-[min(18rem,70vw)] border-white/10 bg-black/90 p-2 text-white"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="mb-2 flex items-center justify-between gap-2">
          <p className="text-[11px] text-white/70">{kind === "poster" ? "Poster" : "Backdrop"}</p>
          <button
            type="button"
            className="text-[11px] text-white/60 hover:text-white"
            onClick={() => onSelect(null)}
          >
            Default
          </button>
        </div>
        <div className="flex gap-2 overflow-x-auto pb-1">
          {choices.map((path) => {
            const selected = (currentPath ?? defaultPath) === path;
            return (
              <button
                key={path}
                type="button"
                disabled={disabled}
                onClick={() => onSelect(path === defaultPath ? null : path)}
                className={cn(
                  "relative shrink-0 overflow-hidden rounded-sm border",
                  kind === "poster" ? "h-16 w-11" : "h-12 w-20",
                  selected ? "border-white" : "border-white/15"
                )}
                aria-label={selected ? "Current image" : "Use this image"}
              >
                <Image
                  src={kind === "poster" ? getPosterUrl(path, "w200") : getBackdropUrl(path, "w300")}
                  alt=""
                  fill
                  className="object-cover"
                  unoptimized
                />
              </button>
            );
          })}
        </div>
      </PopoverContent>
    </Popover>
  );
}

"use client";

import { useState } from "react";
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
  const [open, setOpen] = useState(false);
  const choices = Array.from(new Set([defaultPath, ...paths].filter((path): path is string => !!path)));

  if (choices.length < 2) return null;

  const choose = (path: string | null) => {
    onSelect(path);
    setOpen(false);
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={kind === "poster" ? "Change poster" : "Change backdrop"}
          disabled={disabled}
          onClick={(event) => event.stopPropagation()}
          className={cn(
            "absolute z-20 flex h-8 w-8 cursor-pointer items-center justify-center rounded-full bg-black/45 text-white/75 opacity-0 transition-opacity hover:bg-black/65 hover:text-white focus-visible:opacity-100 group-hover:opacity-100 max-lg:opacity-70",
            className ?? "bottom-2 right-2"
          )}
        >
          <ImageIcon className="h-3.5 w-3.5" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        side="top"
        sideOffset={8}
        collisionPadding={12}
        className="w-[min(20rem,calc(100vw-1.5rem))] border-white/10 bg-black/90 p-2 text-white"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="mb-2 flex items-center justify-between gap-2">
          <p className="text-[11px] text-white/70">{kind === "poster" ? "Poster" : "Backdrop"}</p>
          <button
            type="button"
            className="cursor-pointer px-1 py-1 text-[11px] text-white/70 hover:text-white"
            onClick={() => choose(null)}
          >
            Default
          </button>
        </div>
        <div className="flex max-w-full gap-2 overflow-x-auto pb-1">
          {choices.map((path) => {
            const selected = (currentPath ?? defaultPath) === path;
            return (
              <button
                key={path}
                type="button"
                disabled={disabled}
                onClick={() => choose(path === defaultPath ? null : path)}
                className={cn(
                  "relative shrink-0 cursor-pointer overflow-hidden rounded-sm border",
                  kind === "poster" ? "h-20 w-14 sm:h-16 sm:w-11" : "h-14 w-24 sm:h-12 sm:w-20",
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

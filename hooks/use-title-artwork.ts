"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

type Artwork = {
  posterPath: string | null;
  backdropPath: string | null;
};

export function useTitleArtwork(
  tmdbId: number,
  mediaType: "movie" | "tv",
  enabled: boolean
) {
  const queryClient = useQueryClient();
  const queryKey = ["title-artwork", tmdbId, mediaType];

  const query = useQuery({
    queryKey,
    enabled,
    queryFn: async (): Promise<Artwork> => {
      const response = await fetch(
        `/api/content/artwork?tmdbId=${tmdbId}&mediaType=${mediaType}`
      );
      if (!response.ok) return { posterPath: null, backdropPath: null };
      return response.json();
    },
  });

  const mutation = useMutation({
    mutationFn: async (patch: Partial<Artwork>) => {
      const response = await fetch("/api/content/artwork", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tmdbId, mediaType, ...patch }),
      });
      if (!response.ok) {
        throw new Error("Could not save artwork");
      }
      return response.json() as Promise<Artwork>;
    },
    onSuccess: (saved) => {
      queryClient.setQueryData(queryKey, saved);
    },
  });

  return { ...query, saveArtwork: mutation.mutateAsync, isSaving: mutation.isPending };
}

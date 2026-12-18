"use client";

import { useState } from "react";
import Image from "next/image";
import { getImageUrl } from "@/lib/tmdb";
import MediaModal from "@/components/content-detail/media-modal";

interface ImagesSectionProps {
  images: {
    backdrops?: Array<{ file_path: string }>;
    posters?: Array<{ file_path: string }>;
    stills?: Array<{ file_path: string }>;
  };
  title: string;
}

export default function ImagesSection({ images, title }: ImagesSectionProps) {
  const [selectedImageIndex, setSelectedImageIndex] = useState<number | null>(null);

  const photoGroups = [
    { id: "backdrops", label: "Backdrops", items: (images.backdrops || []).filter((img) => img?.file_path) },
    { id: "posters", label: "Posters", items: (images.posters || []).filter((img) => img?.file_path) },
    { id: "stills", label: "Stills", items: (images.stills || []).filter((img) => img?.file_path) },
  ];
  const allImages = photoGroups.flatMap((group) => group.items);

  const selectedLocation = (() => {
    if (selectedImageIndex === null) return null;
    let remaining = selectedImageIndex;
    for (const group of photoGroups) {
      if (remaining < group.items.length) {
        return { groupId: group.id, index: remaining };
      }
      remaining -= group.items.length;
    }
    return { groupId: photoGroups[0]?.id, index: 0 };
  })();

  if (allImages.length === 0) return null;

  return (
    <>
      <div className="space-y-4">
        <h3 className="text-lg font-semibold">Images</h3>
        <div className="overflow-x-auto scrollbar-thin">
          <div className="flex gap-3 pb-2">
            {allImages.map((image, index) => (
              <div
                key={image.file_path}
                className="relative flex-shrink-0 w-32 h-20 sm:w-40 sm:h-24 rounded-lg overflow-hidden bg-muted cursor-pointer group hover:scale-105 transition-transform"
                onClick={() => setSelectedImageIndex(index)}
              >
                <Image
                  src={getImageUrl(image.file_path, "w500")}
                  alt={`${title} - Image ${index + 1}`}
                  fill
                  className="object-cover"
                  unoptimized
                />
              </div>
            ))}
          </div>
        </div>
      </div>

      {selectedLocation && (
        <MediaModal
          photoGroups={photoGroups}
          initialGroupId={selectedLocation.groupId}
          initialIndex={selectedLocation.index}
          isOpen
          onClose={() => setSelectedImageIndex(null)}
          title={title}
        />
      )}
    </>
  );
}

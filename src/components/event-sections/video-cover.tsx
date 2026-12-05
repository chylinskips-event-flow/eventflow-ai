"use client";

import { useState } from "react";
import { Play } from "lucide-react";

/**
 * Okładka filmu z tytułem: miniatura (YouTube) albo kolor wydarzenia (Vimeo), przycisk odtwarzania.
 * Odtwarzacz ładuje się dopiero po kliknięciu (z autostartem).
 */
export function VideoCover({
  embedUrl,
  thumbnailUrl,
  title,
  subtitle,
}: {
  embedUrl: string;
  thumbnailUrl: string | null;
  title: string;
  subtitle?: string;
}) {
  const [playing, setPlaying] = useState(false);

  if (playing) {
    const src = `${embedUrl}${embedUrl.includes("?") ? "&" : "?"}autoplay=1`;
    return (
      <iframe
        src={src}
        title={title}
        className="absolute inset-0 size-full"
        allow="accelerometer; autoplay; encrypted-media; gyroscope; picture-in-picture; fullscreen"
        allowFullScreen
        referrerPolicy="strict-origin-when-cross-origin"
      />
    );
  }

  return (
    <button
      type="button"
      onClick={() => setPlaying(true)}
      className="group absolute inset-0 flex size-full items-end overflow-hidden bg-primary text-left text-white"
      aria-label={`Odtwórz film: ${title}`}
    >
      {thumbnailUrl && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={thumbnailUrl} alt="" className="absolute inset-0 size-full object-cover transition-transform duration-500 group-hover:scale-[1.03]" loading="lazy" />
      )}
      <span className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/20 to-black/5" aria-hidden />
      <span className="absolute top-1/2 left-1/2 flex size-16 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-white/95 text-primary shadow-xl transition-transform group-hover:scale-110 md:size-20">
        <Play className="size-7 translate-x-0.5 fill-current md:size-8" aria-hidden />
      </span>
      <span className="relative flex flex-col gap-1 p-5 md:p-8">
        <span className="font-heading text-xl font-semibold md:text-3xl">{title}</span>
        {subtitle && <span className="text-sm text-white/85 md:text-base">{subtitle}</span>}
      </span>
    </button>
  );
}

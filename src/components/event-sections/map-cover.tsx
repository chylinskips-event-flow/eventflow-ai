"use client";

import { useState } from "react";
import { ExternalLink, MapPin } from "lucide-react";
import { mapLinks } from "@/lib/section-blocks";

/**
 * Blok „Mapa”: adres z linkiem do Map Google; sama mapa (ramka Google) ładuje się dopiero
 * po kliknięciu, żeby strona nie łączyła się z Google bez zgody odwiedzającego.
 */
export function MapCover({ address, label }: { address: string; label?: string }) {
  const [shown, setShown] = useState(false);
  const links = mapLinks(address);

  return (
    <div data-ev-card="" className="overflow-hidden rounded-2xl border bg-card text-left">
      {shown ? (
        <iframe
          src={links.embed}
          title={`Mapa: ${label || address}`}
          className="block aspect-[16/10] w-full border-0"
          loading="lazy"
          referrerPolicy="no-referrer-when-downgrade"
          sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox"
        />
      ) : (
        <button
          type="button"
          onClick={() => setShown(true)}
          className="group relative flex aspect-[16/10] w-full items-center justify-center bg-[radial-gradient(circle_at_30%_30%,color-mix(in_oklab,var(--primary)_14%,transparent),transparent_60%),repeating-linear-gradient(45deg,var(--muted)_0_1px,transparent_1px_14px)]"
          aria-label={`Pokaż mapę: ${label || address}`}
        >
          <span className="flex flex-col items-center gap-2 text-sm font-medium text-foreground">
            <span className="flex size-12 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg transition-transform group-hover:scale-110">
              <MapPin className="size-6" aria-hidden />
            </span>
            Pokaż mapę
          </span>
        </button>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
        <div className="min-w-0">
          {label && <p className="font-semibold leading-tight">{label}</p>}
          <p className="text-sm text-muted-foreground">{address}</p>
        </div>
        <a
          href={links.open}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 text-sm font-medium text-primary underline-offset-4 hover:underline"
        >
          Otwórz w Mapach Google <ExternalLink className="size-3.5" aria-hidden />
        </a>
      </div>
    </div>
  );
}

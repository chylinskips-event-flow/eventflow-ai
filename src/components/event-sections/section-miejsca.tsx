import { SectionTitle } from "./accent-text";
import { MapPin, Navigation } from "lucide-react";
import type { MiejscaContent } from "@/lib/event-sections";

export function SectionMiejsca({ content, eyebrow }: { content: MiejscaContent; eyebrow?: string }) {
  const items = (content.items ?? []).filter((i) => i.name && i.address);
  if (!items.length) return null;

  return (
    <section className="mx-auto w-full max-w-5xl px-4 py-10">
      <SectionTitle heading={content.heading} eyebrow={eyebrow} className="mb-6 text-xl font-semibold" />
      <ul className="grid gap-4 sm:grid-cols-2">
        {items.map((place, i) => (
          <li key={i} data-ev-card="" className="flex flex-col gap-3 rounded-2xl border bg-card p-5 shadow-xs">
            <div className="flex items-start gap-3">
              <MapPin className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden="true" />
              <div>
                <p className="font-semibold">{place.name}</p>
                <p className="text-sm">{place.address}</p>
                {place.note && <p className="mt-1 text-sm text-muted-foreground">{place.note}</p>}
              </div>
            </div>
            <a
              href={place.url || `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(place.address)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-auto inline-flex w-fit items-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm font-medium transition-colors hover:bg-accent"
            >
              <Navigation className="size-4" aria-hidden="true" />
              Pokaż na mapie
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}

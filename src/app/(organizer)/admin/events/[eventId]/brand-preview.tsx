import { CalendarDays, MapPin } from "lucide-react";
import { getEventColorVars } from "@/lib/event-theme";

function initials(name: string) {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0])
      .join("")
      .toUpperCase() || "?"
  );
}

/**
 * Miniatura strony wydarzenia w wybranym kolorze akcentu — te same tokeny co na stronie
 * (getEventColorVars: przycisk, tekst na przycisku, wyróżnienie i tekst wyróżnienia).
 */
export function BrandPagePreview({
  eventName,
  logoUrl,
  color,
  when,
  location,
}: {
  eventName: string;
  logoUrl: string | null;
  color: string;
  when: string | null;
  location: string | null;
}) {
  const vars = getEventColorVars(color);
  return (
    <figure className="flex flex-col gap-2">
      <div
        role="img"
        aria-label="Podgląd strony wydarzenia w wybranym kolorze"
        className="overflow-hidden rounded-xl border bg-white text-[#111] shadow-md"
      >
        <div className="flex items-center gap-1 border-b bg-[#f4f4f5] px-2.5 py-1.5" aria-hidden="true">
          <span className="size-1.5 rounded-full bg-[#d4d4d8]" />
          <span className="size-1.5 rounded-full bg-[#d4d4d8]" />
          <span className="size-1.5 rounded-full bg-[#d4d4d8]" />
        </div>
        <div className="flex items-center gap-2 border-b px-3 py-2">
          {logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element -- logo z publicznego bucketu
            <img src={logoUrl} alt="" className="h-5 max-w-16 object-contain" />
          ) : (
            <span
              className="flex size-5 items-center justify-center rounded text-[8px] font-bold"
              style={{ backgroundColor: vars["--primary"], color: vars["--primary-foreground"] }}
            >
              {initials(eventName)}
            </span>
          )}
          <span className="truncate text-[10px] font-semibold">{eventName}</span>
        </div>
        <div className="flex flex-col gap-2 px-3 py-3">
          <span
            className="w-fit rounded-full px-2 py-0.5 text-[8px] font-semibold"
            style={{ backgroundColor: vars["--accent"], color: vars["--accent-foreground"] }}
          >
            Rejestracja otwarta
          </span>
          <p className="line-clamp-2 text-sm leading-tight font-bold">{eventName}</p>
          <div className="flex flex-col gap-0.5 text-[9px] text-[#555]">
            {when && (
              <span className="flex items-center gap-1">
                <CalendarDays className="size-2.5 shrink-0" style={{ color: vars["--primary"] }} aria-hidden="true" />
                <span className="truncate">{when}</span>
              </span>
            )}
            {location && (
              <span className="flex items-center gap-1">
                <MapPin className="size-2.5 shrink-0" style={{ color: vars["--primary"] }} aria-hidden="true" />
                <span className="truncate">{location}</span>
              </span>
            )}
          </div>
          <div className="flex items-center gap-2 pt-1">
            <span
              className="rounded-md px-2.5 py-1 text-[9px] font-semibold"
              style={{ backgroundColor: vars["--primary"], color: vars["--primary-foreground"] }}
            >
              Zarejestruj się
            </span>
            <span className="text-[9px] font-medium underline underline-offset-2" style={{ color: vars["--primary"] }}>
              Agenda
            </span>
          </div>
        </div>
      </div>
      <figcaption className="text-center text-xs text-muted-foreground">Strona wydarzenia</figcaption>
    </figure>
  );
}

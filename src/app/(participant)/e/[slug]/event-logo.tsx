import { cn } from "@/lib/utils";

/**
 * Logo organizatora na stronach wydarzenia (rejestracja, kasa, powitanie, panel uczestnika),
 * żeby osoba przychodząca ze strony organizatora od razu rozpoznała wydarzenie.
 * Bez logo nic nie renderuje — nazwa wydarzenia jest w nagłówku strony.
 */
export function EventLogo({
  event,
  className,
}: {
  event: { logo_url: string | null; name: string } | null;
  className?: string;
}) {
  if (!event?.logo_url) return null;
  return (
    // eslint-disable-next-line @next/next/no-img-element -- logo z publicznego bucketu, dowolne proporcje
    <img
      src={event.logo_url}
      alt={`Logo ${event.name}`}
      className={cn("h-12 w-auto max-w-[200px] object-contain", className)}
    />
  );
}

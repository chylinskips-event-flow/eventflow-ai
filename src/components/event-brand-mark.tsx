/* eslint-disable @next/next/no-img-element -- logo z Supabase Storage, bez optymalizacji Next */
import { Logo } from "@/components/logo";

/**
 * Znak w nagłówku ekranów dla gości wydarzenia (fotograf, partner). Domyślnie logo Eventro;
 * przy white-label — logo wydarzenia, a bez logo jego nazwa.
 */
export function EventBrandMark({
  hidePlatform,
  event,
  variant = "adaptive",
}: {
  hidePlatform: boolean;
  event: { name: string; logo_url?: string | null };
  variant?: "adaptive" | "default";
}) {
  if (!hidePlatform) return variant === "adaptive" ? <Logo variant="adaptive" /> : <Logo />;
  if (event.logo_url) {
    return <img src={event.logo_url} alt={event.name} className="h-8 w-auto max-w-48 object-contain" />;
  }
  return <span className="truncate text-base font-semibold tracking-tight">{event.name}</span>;
}

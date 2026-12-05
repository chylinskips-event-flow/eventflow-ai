import type { CSSProperties, ReactNode } from "react";
import { getEventThemeStyle } from "@/lib/event-theme";
import { isDarkBackground, sectionAnchor, type SectionStyle } from "@/lib/event-section-style";
import { cn } from "@/lib/utils";

/**
 * Oprawa sekcji dodatkowej: tło, szerokość i wyrównanie z ustawień organizatora oraz kotwica
 * do menu strony. Tło ciemne i zdjęcie przełączają wnętrze na ciemny motyw (jasny tekst,
 * ciemne karty), z zachowaniem koloru wydarzenia.
 */
export function SectionFrame({
  sectionId,
  style,
  primaryColor,
  anchor = true,
  children,
}: {
  /** false = blok stały, który ma już własną kotwicę (#about, #agenda…). */
  anchor?: boolean;
  sectionId: string;
  style: SectionStyle;
  primaryColor: string | null;
  children: ReactNode;
}) {
  const dark = isDarkBackground(style.background);
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  const inline: CSSProperties = {
    ...(dark ? getEventThemeStyle(primaryColor) : undefined),
    ...(style.background === "zdjecie" && style.background_image
      ? {
          backgroundImage: `linear-gradient(rgb(0 0 0 / 0.62), rgb(0 0 0 / 0.62)), url("${supabaseUrl}/storage/v1/object/public/event-sections/${style.background_image}")`,
          backgroundSize: "cover",
          backgroundPosition: "center",
        }
      : undefined),
  };

  return (
    <div
      id={anchor && style.menu_label ? sectionAnchor(sectionId) : undefined}
      data-section-frame=""
      data-section-bg={style.background}
      data-section-width={style.width}
      data-section-align={style.align}
      className={cn(
        "scroll-mt-16",
        style.background === "szare" && "bg-muted/50",
        style.background === "kolor" && "bg-primary/10",
        dark && "dark bg-background text-foreground",
        style.background !== "brak" && "py-4 md:py-6",
      )}
      style={Object.keys(inline).length ? inline : undefined}
    >
      {children}
    </div>
  );
}

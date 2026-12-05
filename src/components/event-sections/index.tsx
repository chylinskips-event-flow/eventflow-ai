import type {
  EventSection,
  OpisContent,
  FaqContent,
  CtaContent,
  DojazdContent,
  NoclegContent,
  GaleriaContent,
  HighlightsContent,
  TekstZdjecieContent,
  WideoContent,
  OdliczanieContent,
  LiczbyContent,
  OpinieContent,
  LogotypyContent,
  MiejscaContent,
} from "@/lib/event-sections";
import { SectionOpis } from "./section-opis";
import { SectionFaq } from "./section-faq";
import { SectionCta } from "./section-cta";
import { SectionDojazd } from "./section-dojazd";
import { SectionNocleg } from "./section-nocleg";
import { SectionGaleria } from "./section-galeria";
import { SectionHighlights } from "./section-highlights";
import { SectionTekstZdjecie } from "./section-tekst-zdjecie";
import { SectionWideo } from "./section-wideo";
import { SectionOdliczanie } from "./section-odliczanie";
import { SectionLiczby } from "./section-liczby";
import { SectionOpinie } from "./section-opinie";
import { SectionLogotypy } from "./section-logotypy";
import { SectionMiejsca } from "./section-miejsca";
import { SectionBloki } from "./section-bloki";

export type SectionEventInfo = { startsAt: string | null; endsAt: string | null };

/** Jedna sekcja dodatkowa strony wydarzenia (bloki stałe renderuje sama strona). */
export function EventSectionBlock({ section, event }: { section: EventSection; event: SectionEventInfo }) {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  const c = section.content as Record<string, unknown>;
  switch (section.type) {
    case "opis":
      return <SectionOpis content={c as unknown as OpisContent} />;
    case "faq":
      return <SectionFaq content={c as unknown as FaqContent} />;
    case "cta":
      return <SectionCta content={c as unknown as CtaContent} />;
    case "dojazd":
      return <SectionDojazd content={c as unknown as DojazdContent} />;
    case "nocleg":
      return <SectionNocleg content={c as unknown as NoclegContent} />;
    case "galeria":
      return <SectionGaleria content={c as unknown as GaleriaContent} supabaseUrl={supabaseUrl} />;
    case "highlights":
      return <SectionHighlights content={c as unknown as HighlightsContent} />;
    case "tekst_zdjecie":
      return <SectionTekstZdjecie content={c as unknown as TekstZdjecieContent} supabaseUrl={supabaseUrl} />;
    case "wideo":
      return <SectionWideo content={c as unknown as WideoContent} />;
    case "odliczanie":
      return <SectionOdliczanie content={c as unknown as OdliczanieContent} startsAt={event.startsAt} endsAt={event.endsAt} />;
    case "liczby":
      return <SectionLiczby content={c as unknown as LiczbyContent} />;
    case "opinie":
      return <SectionOpinie content={c as unknown as OpinieContent} />;
    case "logotypy":
      return <SectionLogotypy content={c as unknown as LogotypyContent} supabaseUrl={supabaseUrl} />;
    case "miejsca":
      return <SectionMiejsca content={c as unknown as MiejscaContent} />;
    case "bloki":
      return <SectionBloki content={c} supabaseUrl={supabaseUrl} />;
    default:
      return null;
  }
}

/** Kilka sekcji po kolei (np. podgląd). */
export function EventSectionsRenderer({ sections, event }: { sections: EventSection[]; event: SectionEventInfo }) {
  if (!sections.length) return null;
  return (
    <>
      {sections.map((section) => (
        <EventSectionBlock key={section.id} section={section} event={event} />
      ))}
    </>
  );
}

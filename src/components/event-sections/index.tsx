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
  FaktyContent,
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
import { SectionFakty } from "./section-fakty";
import { parseSectionStyle } from "@/lib/event-section-style";

export type SectionEventInfo = { startsAt: string | null; endsAt: string | null };

/** Jedna sekcja dodatkowa strony wydarzenia (bloki stałe renderuje sama strona). */
export function EventSectionBlock({ section, event }: { section: EventSection; event: SectionEventInfo }) {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  const c = section.content as Record<string, unknown>;
  const eyebrow = parseSectionStyle(c.style).eyebrow;
  switch (section.type) {
    case "opis":
      return <SectionOpis content={c as unknown as OpisContent} eyebrow={eyebrow} />;
    case "faq":
      return <SectionFaq content={c as unknown as FaqContent} eyebrow={eyebrow} />;
    case "cta":
      return <SectionCta content={c as unknown as CtaContent} eyebrow={eyebrow} />;
    case "dojazd":
      return <SectionDojazd content={c as unknown as DojazdContent} eyebrow={eyebrow} />;
    case "nocleg":
      return <SectionNocleg content={c as unknown as NoclegContent} eyebrow={eyebrow} />;
    case "galeria":
      return <SectionGaleria content={c as unknown as GaleriaContent} eyebrow={eyebrow} supabaseUrl={supabaseUrl} />;
    case "highlights":
      return <SectionHighlights content={c as unknown as HighlightsContent} eyebrow={eyebrow} />;
    case "tekst_zdjecie":
      return <SectionTekstZdjecie content={c as unknown as TekstZdjecieContent} eyebrow={eyebrow} supabaseUrl={supabaseUrl} />;
    case "wideo":
      return <SectionWideo content={c as unknown as WideoContent} eyebrow={eyebrow} />;
    case "odliczanie":
      return <SectionOdliczanie content={c as unknown as OdliczanieContent} eyebrow={eyebrow} startsAt={event.startsAt} endsAt={event.endsAt} />;
    case "liczby":
      return <SectionLiczby content={c as unknown as LiczbyContent} eyebrow={eyebrow} />;
    case "opinie":
      return <SectionOpinie content={c as unknown as OpinieContent} eyebrow={eyebrow} />;
    case "logotypy":
      return <SectionLogotypy content={c as unknown as LogotypyContent} eyebrow={eyebrow} supabaseUrl={supabaseUrl} />;
    case "miejsca":
      return <SectionMiejsca content={c as unknown as MiejscaContent} eyebrow={eyebrow} />;
    case "fakty":
      return <SectionFakty content={c as unknown as FaktyContent} eyebrow={eyebrow} />;
    case "bloki":
      return <SectionBloki content={c} supabaseUrl={supabaseUrl} eyebrow={eyebrow} />;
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

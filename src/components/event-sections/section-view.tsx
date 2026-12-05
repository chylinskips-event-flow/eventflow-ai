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
import type { MarkdownLookup } from "@/lib/section-markdown";

export type SectionEventInfo = { startsAt: string | null; endsAt: string | null };

/**
 * Jedna sekcja dodatkowa strony wydarzenia — wspólna dla strony (serwer) i podglądu w panelu (klient).
 * Markdown przychodzi gotowy przez md(tekst).
 */
export function SectionView({ section, event, md }: { section: EventSection; event: SectionEventInfo; md: MarkdownLookup }) {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  const c = section.content as Record<string, unknown>;
  const eyebrow = parseSectionStyle(c.style).eyebrow;
  switch (section.type) {
    case "opis":
      return <SectionOpis content={c as unknown as OpisContent} eyebrow={eyebrow} md={md} />;
    case "faq":
      return <SectionFaq content={c as unknown as FaqContent} eyebrow={eyebrow} md={md} />;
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
      return <SectionTekstZdjecie content={c as unknown as TekstZdjecieContent} eyebrow={eyebrow} md={md} supabaseUrl={supabaseUrl} />;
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
      return <SectionBloki content={c} supabaseUrl={supabaseUrl} eyebrow={eyebrow} md={md} />;
    default:
      return null;
  }
}


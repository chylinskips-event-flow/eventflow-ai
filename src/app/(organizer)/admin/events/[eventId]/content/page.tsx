import { displaySiteUrl } from "@/lib/external-site";
import Link from "next/link";
import { FileText, Globe, Plus } from "lucide-react";
import { notFound } from "next/navigation";
import { getOwnEvent } from "@/lib/events";
import { getEventContentSections } from "@/lib/event-content";
import { getEventSections } from "@/lib/event-sections";
import { Button } from "@/components/ui/button";
import { EmptyList, SectionIntro } from "@/components/admin-section";
import { BannerUpload } from "./banner-upload";
import { SectionFormDialog } from "./section-form-dialog";
import { SectionCard } from "./section-card";
import { EventSectionsBuilder } from "./event-sections-builder";
import { featureGate } from "@/lib/entitlements";
import { UpgradeNotice } from "@/components/upgrade-notice";
import { PageShell } from "@/components/page-shell";
import { PageTour, TourButton } from "../event-tour";
import { TabbedSections } from "@/components/tabbed-sections";
import { resolveTabKey } from "@/lib/url-tabs";
import { CONTENT_DEFAULT_TAB, CONTENT_TABS, CONTENT_TAB_KEYS } from "@/lib/organizer-tabs";

export default async function EventContentPage({
  params,
  searchParams,
}: {
  params: Promise<{ eventId: string }>;
  searchParams: Promise<{ tab?: string | string[] }>;
}) {
  const [{ eventId }, { tab }] = await Promise.all([params, searchParams]);
  const event = await getOwnEvent(eventId);

  if (!event) {
    notFound();
  }

  const pageBuilderGate = await featureGate(event.organization_id, "page_builder");

  const [sections, eventSections] = await Promise.all([
    getEventContentSections(eventId),
    getEventSections(eventId),
  ]);

  const descriptionPanel = (
    <>
      {event.external_site_url && (
        <p role="note" className="flex items-start gap-2 rounded-xl border bg-muted/40 p-3 text-sm">
          <Globe className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
          <span>
            Masz własną stronę wydarzenia ({displaySiteUrl(event.external_site_url)}). Strona w Eventro działa jako
            aplikacja uczestnika: agenda, prelegenci i partnerzy pokażą się na niej same. Baner, sekcje opisu i wygląd
            są tu opcjonalne.{" "}
            <Link href={`/admin/events/${eventId}/settings?tab=formularz`} className="font-medium text-primary underline-offset-4 hover:underline">
              Ustawienia własnej strony
            </Link>
          </span>
        </p>
      )}
      <BannerUpload eventId={eventId} eventSlug={event.slug} bannerUrl={event.banner_url} />

      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
        <div className="min-w-0 flex-1 basis-60">
          <h2 className="font-semibold">Sekcje opisu</h2>
          <p className="text-sm text-muted-foreground">
            Bloki tekstu w części „O wydarzeniu”, np. dla kogo jest wydarzenie i co zyskasz. Kolejność zmienisz strzałkami, a miejsce całej części na stronie w zakładce „Sekcje strony”.
          </p>
        </div>
        <SectionFormDialog
          eventId={eventId}
          trigger={
            <Button>
              <Plus className="size-4" aria-hidden="true" />
              Dodaj sekcję
            </Button>
          }
        />
      </div>

      {sections.length === 0 ? (
        <EmptyList
          icon={FileText}
          title="Nie masz jeszcze żadnych sekcji opisu tego wydarzenia."
          text="Dodaj choć jedną sekcję. Opis to pierwsze, co uczestnicy czytają na stronie wydarzenia."
        />
      ) : (
        <ol className="flex flex-col gap-2">
          {sections.map((section, index) => (
            <li key={section.id}>
              <SectionCard
                eventId={eventId}
                section={section}
                index={index}
                isFirst={index === 0}
                isLast={index === sections.length - 1}
              />
            </li>
          ))}
        </ol>
      )}
    </>
  );

  return (
    <PageShell
      icon={FileText}
      title="Strona wydarzenia"
      description="Baner, opis i układ publicznej strony wydarzenia."
      actions={<TourButton tour="strona" label="Jak to działa?" />}
    >
      <PageTour id="strona" />
      {!pageBuilderGate.ok && <UpgradeNotice message={pageBuilderGate.message} />}

      <TabbedSections
        tabs={[...CONTENT_TABS]}
        initialTab={resolveTabKey(tab, CONTENT_TAB_KEYS, CONTENT_DEFAULT_TAB)}
        defaultTab={CONTENT_DEFAULT_TAB}
        idPrefix="content"
        ariaLabel="Sekcje treści"
        panels={{
          opis: descriptionPanel,
          strona: (
            <>
              <SectionIntro>
                Tak wygląda strona wydarzenia od góry do dołu (pod nagłówkiem z nazwą i datą). Przeciągnij wiersze, żeby
                zmienić kolejność. Bloki stałe wypełniasz w ich zakładkach i możesz je ukryć; blok jest też pomijany,
                dopóki nie ma w nim treści.
              </SectionIntro>
              <EventSectionsBuilder
                eventId={eventId}
                initialSections={eventSections}
                canArrange={pageBuilderGate.ok}
                previewEvent={{
                  id: eventId,
                  primaryColor: event.primary_color,
                  pageStyle: event.page_style ?? {},
                  startsAt: event.starts_at,
                  endsAt: event.ends_at,
                }}
              />
            </>
          ),
        }}
      />
    </PageShell>
  );
}

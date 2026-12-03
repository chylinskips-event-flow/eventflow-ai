import { notFound } from "next/navigation";
import { CalendarClock, ClipboardCheck, Download, FileSpreadsheet, Package, Printer, Truck } from "lucide-react";
import { SectionIntro, StatTile } from "@/components/admin-section";
import { getOwnEvent } from "@/lib/events";
import { featureGate } from "@/lib/entitlements";
import { ensureDefaultCatalog, getLogisticsData, loadBoothData } from "@/lib/booth-requests";
import { BOOTH_ERROR_HINT_ORGANIZER, BoothLoadError } from "@/components/booth-load-error";
import { getCurrentTimestamp, pluralizePl, toDateTimeLocalValue } from "@/lib/format";
import { FeatureLockedPage } from "@/components/upgrade-notice";
import { Button } from "@/components/ui/button";
import { PageShell } from "@/components/page-shell";
import { TabbedSections } from "@/components/tabbed-sections";
import { resolveTabKey } from "@/lib/url-tabs";
import { LOGISTICS_DEFAULT_TAB, LOGISTICS_TABS, LOGISTICS_TAB_KEYS } from "@/lib/organizer-tabs";
import { CatalogCard, LogisticsSettingsCard } from "./logistics-admin";
import { BoothList, TotalsTable } from "./logistics-tables";

export default async function BoothLogisticsPage({
  params,
  searchParams,
}: {
  params: Promise<{ eventId: string }>;
  searchParams: Promise<{ tab?: string | string[] }>;
}) {
  const [{ eventId }, { tab }] = await Promise.all([params, searchParams]);
  const back = { href: `/admin/events/${eventId}/partners`, label: "Wszyscy partnerzy" };
  const event = await getOwnEvent(eventId);
  if (!event) notFound();
  const gate = await featureGate(event.organization_id, "partner_portal");
  if (!gate.ok) return <FeatureLockedPage title="Logistyka stoisk" message={gate.message} />;

  const data = await loadBoothData(async () => {
    await ensureDefaultCatalog(eventId);
    return getLogisticsData(eventId);
  });
  if (!data.ok) {
    return (
      <PageShell back={back} title="Logistyka stoisk">
        <BoothLoadError title="Nie udało się wczytać logistyki stoisk" hint={BOOTH_ERROR_HINT_ORGANIZER} />
      </PageShell>
    );
  }
  const { settings, catalog, partners, booths, totals } = data.value;
  const tz = event.timezone;
  const base = `/admin/events/${eventId}/partners/logistics`;

  const pendingItems = booths.reduce((n, b) => n + b.request.items.filter((i) => i.status === "pending").length, 0);
  const partnersWaiting = booths.filter((b) => b.request.items.some((i) => i.status === "pending")).length;
  const activeCatalog = catalog.filter((c) => c.active).length;
  const deadlineMs = settings.request_deadline ? new Date(settings.request_deadline).getTime() : null;
  const daysLeft = deadlineMs !== null ? Math.ceil((deadlineMs - getCurrentTimestamp()) / 86_400_000) : null;
  const deadlineHint =
    daysLeft === null
      ? "wnioski bez limitu czasu"
      : daysLeft < 0
        ? "termin minął"
        : daysLeft === 0
          ? "kończy się dziś"
          : `za ${daysLeft} ${pluralizePl(daysLeft, ["dzień", "dni", "dni"])}`;

  const settingsPanel = (
    <div className="flex flex-col gap-8">
      <LogisticsSettingsCard
        eventId={eventId}
        settings={{
          request_deadline: toDateTimeLocalValue(settings.request_deadline, tz),
          setup_windows: settings.setup_windows,
          teardown_windows: settings.teardown_windows,
          slot_step_minutes: settings.slot_step_minutes,
          require_vehicle_plate: settings.require_vehicle_plate,
        }}
      />
      <CatalogCard eventId={eventId} catalog={catalog} />
    </div>
  );

  const totalsPanel = (
    <section className="flex flex-col gap-3">
      <h2 className="sr-only">Zestawienie</h2>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <SectionIntro>Ile łącznie czego zamówić: suma zatwierdzonych ilości (i oczekujących na decyzję) z rozbiciem na partnerów.</SectionIntro>
        <div className="flex flex-wrap gap-1">
          <Button asChild size="sm" variant="outline">
            <a href={`${base}/logistics.csv?view=totals`} download>
              <Download /> CSV: sumy
            </a>
          </Button>
          <Button asChild size="sm" variant="outline">
            <a href={`${base}/logistics.csv?view=booths`} download>
              <FileSpreadsheet /> CSV: stoiska
            </a>
          </Button>
        </div>
      </div>
      <TotalsTable totals={totals} />
    </section>
  );

  const boothsPanel = (
    <section className="flex flex-col gap-3">
      <h2 className="sr-only">Stoiska</h2>
      <SectionIntro>Zatwierdzone pozycje, godziny montażu, rozładunek i liczba osób obsługi — dla każdego partnera, który złożył wniosek.</SectionIntro>
      <BoothList booths={booths} timezone={tz} />
    </section>
  );

  return (
    <PageShell
      back={back}
      icon={Truck}
      title="Logistyka stoisk"
      description="Partnerzy zgłaszają w swoim panelu, czego potrzebują na stoisku, a decyzje podejmujesz w panelu każdego partnera. Tu ustawiasz katalog i terminy oraz widzisz, ile łącznie czego zamówić."
      actions={
        <Button asChild variant="outline">
          <a href={`${base}/print`} target="_blank" rel="noopener noreferrer">
            <Printer /> Do druku
          </a>
        </Button>
      }
    >
      <div className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4">
        <StatTile
          icon={Truck}
          label="Wnioski"
          value={`${booths.length} / ${partners.length}`}
          hint={partners.length > booths.length ? `brak: ${partners.length - booths.length}` : "komplet"}
        />
        <StatTile
          icon={ClipboardCheck}
          label="Do decyzji"
          value={pendingItems}
          hint={pendingItems > 0 ? `u ${partnersWaiting} ${pluralizePl(partnersWaiting, ["partnera", "partnerów", "partnerów"])}` : "rozpatrzone"}
        />
        <StatTile
          icon={CalendarClock}
          label="Termin"
          value={
            settings.request_deadline
              ? new Intl.DateTimeFormat("pl-PL", { day: "numeric", month: "short", timeZone: tz ?? undefined }).format(
                  new Date(settings.request_deadline),
                )
              : "Brak"
          }
          hint={deadlineHint}
        />
        <StatTile icon={Package} label="Katalog" value={activeCatalog} hint={pluralizePl(activeCatalog, ["pozycja", "pozycje", "pozycji"])} />
      </div>

      <TabbedSections
        tabs={[...LOGISTICS_TABS]}
        initialTab={resolveTabKey(tab, LOGISTICS_TAB_KEYS, LOGISTICS_DEFAULT_TAB)}
        defaultTab={LOGISTICS_DEFAULT_TAB}
        idPrefix="logistics"
        ariaLabel="Sekcje logistyki stoisk"
        panels={{ zestawienie: totalsPanel, stoiska: boothsPanel, ustawienia: settingsPanel }}
      />
    </PageShell>
  );
}

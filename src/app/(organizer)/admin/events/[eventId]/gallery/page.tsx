import { Images } from "lucide-react";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { getOwnEvent } from "@/lib/events";
import { featureGate } from "@/lib/entitlements";
import { getOrigin } from "@/lib/request-origin";
import { formatDateTime, getCurrentTimestamp } from "@/lib/format";
import { REPORT_KIND_LABELS, uploadLinkState } from "@/lib/gallery-core";
import { getGallerySettings, getGalleryUsage, listOrganizerPhotos, listUploadLinks } from "@/lib/gallery";
import { listPhotoReports, type PhotoReport } from "@/lib/gallery-participant";
import { resolveTabKey } from "@/lib/url-tabs";
import { GALLERY_DEFAULT_TAB, GALLERY_TABS, GALLERY_TAB_KEYS } from "@/lib/organizer-tabs";
import { FeatureLockedPage } from "@/components/upgrade-notice";
import { PageShell } from "@/components/page-shell";
import { TabbedSections } from "@/components/tabbed-sections";
import { GalleryLinksPanel, GalleryPhotosPanel, GallerySettingsPanel } from "./gallery-admin";

// Przetwarzanie zdjęć (sharp, HEIC) w akcjach tej strony — więcej czasu niż domyślnie.
export const maxDuration = 60;

export default async function GalleryAdminPage({
  params,
  searchParams,
}: {
  params: Promise<{ eventId: string }>;
  searchParams: Promise<{ tab?: string | string[] }>;
}) {
  const [{ eventId }, { tab }] = await Promise.all([params, searchParams]);
  const event = await getOwnEvent(eventId);
  if (!event) notFound();
  const gate = await featureGate(event.organization_id, "event_photos");
  if (!gate.ok) return <FeatureLockedPage title="Galeria" message={gate.message} />;

  const [settings, photos, usage, links, reports, origin] = await Promise.all([
    getGallerySettings(eventId),
    listOrganizerPhotos(eventId),
    getGalleryUsage(eventId),
    listUploadLinks(eventId),
    listPhotoReports(eventId),
    headers().then(getOrigin),
  ]);
  const linkLabel = new Map(links.map((l) => [l.id, l.label]));
  const now = getCurrentTimestamp();
  const tz = event.timezone;
  const reportedIds = new Set(reports.pending.map((r) => r.photoId));
  const reportView = (r: PhotoReport) => ({
    id: r.id,
    photoId: r.photoId,
    kindLabel: REPORT_KIND_LABELS[r.kind] ?? "Zgłoszenie",
    message: r.message,
    reporterName: r.reporterName,
    createdLabel: formatDateTime(r.createdAt, tz) ?? "",
    resolvedLabel: formatDateTime(r.resolvedAt, tz) ?? "",
    status: r.status,
    thumbUrl: r.thumbUrl,
  });
  // Znacznik przy zakładce „Zdjęcia”, gdy są otwarte zgłoszenia.
  const tabs = GALLERY_TABS.map((t) =>
    t.key === "zdjecia" && reports.pending.length > 0
      ? { ...t, mark: { symbol: "●", label: `otwarte zgłoszenia: ${reports.pending.length}`, className: "text-destructive" } }
      : { ...t },
  );

  return (
    <PageShell
      icon={Images}
      wide
      title="Galeria"
      description="Zdjęcia z wydarzenia dla uczestników, którzy na nim byli. Bez publicznej galerii."
    >
      <section aria-labelledby="gallery-how" className="rounded-2xl border bg-card p-5 shadow-xs">
        <h2 id="gallery-how" className="font-semibold">Jak działa galeria</h2>
        <ol className="mt-3 grid gap-3 text-sm sm:grid-cols-3">
          <li className="flex gap-3">
            <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary">1</span>
            <span>
              <span className="font-medium">Zbierasz zdjęcia.</span>{" "}
              <span className="text-muted-foreground">Wgrywasz je sam w zakładce „Zdjęcia” albo dajesz fotografowi link do wgrywania (zakładka „Fotograf”). Fotograf nie musi zakładać konta.</span>
            </span>
          </li>
          <li className="flex gap-3">
            <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary">2</span>
            <span>
              <span className="font-medium">Publikujesz.</span>{" "}
              <span className="text-muted-foreground">W zakładce „Ustawienia” włączasz „Galerię dla uczestników” i klikasz „Opublikuj galerię”. Do tego czasu uczestnicy widzą „Galeria pojawi się wkrótce”.</span>
            </span>
          </li>
          <li className="flex gap-3">
            <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary">3</span>
            <span>
              <span className="font-medium">Uczestnicy oglądają i pobierają.</span>{" "}
              <span className="text-muted-foreground">Tylko osoby, które weszły na wydarzenie (zeskanowany bilet), w swoim panelu. Mogą zgłosić zdjęcie do usunięcia; możesz je ukryć.</span>
            </span>
          </li>
        </ol>
      </section>
      <TabbedSections
        tabs={tabs}
        initialTab={resolveTabKey(tab, GALLERY_TAB_KEYS, GALLERY_DEFAULT_TAB)}
        defaultTab={GALLERY_DEFAULT_TAB}
        idPrefix="gallery"
        ariaLabel="Sekcje galerii"
        panels={{
          zdjecia: (
            <GalleryPhotosPanel
              eventId={eventId}
              photos={photos.map((p) => ({
                id: p.id,
                thumbUrl: p.thumb_url,
                hidden: p.hidden,
                watermarked: p.watermarked,
                source: p.upload_link_id ? `Fotograf: ${linkLabel.get(p.upload_link_id) ?? "link"}` : "Organizator",
                reported: reportedIds.has(p.id),
              }))}
              reports={{ pending: reports.pending.map(reportView), resolved: reports.resolved.map(reportView) }}
              usage={{
                count: usage.count,
                eventBytes: usage.eventBytes,
                budgetUsedBytes: usage.budget.usedBytes,
                budgetBytes: usage.budget.budgetBytes,
                warn: usage.budget.warn,
                blocked: usage.budget.blocked,
              }}
            />
          ),
          fotograf: (
            <GalleryLinksPanel
              eventId={eventId}
              links={links.map((l) => ({
                id: l.id,
                label: l.label,
                url: `${origin}/g/${l.token}`,
                state: uploadLinkState(l, now),
                expiresLabel: formatDateTime(l.expires_at, tz),
                maxPhotos: l.max_photos,
                photoCount: l.photo_count,
              }))}
            />
          ),
          ustawienia: (
            <GallerySettingsPanel
              eventId={eventId}
              hasLogo={!!event.logo_url}
              settings={{
                enabled: settings.enabled,
                watermarkEnabled: settings.watermark_enabled,
                infoText: settings.info_text ?? "",
                publishedLabel: formatDateTime(settings.published_at, tz),
              }}
            />
          ),
        }}
      />
    </PageShell>
  );
}

import Link from "next/link";
import { notFound } from "next/navigation";
import { Ban, CheckCircle2, CopyPlus, Layers, Lock, TriangleAlert } from "lucide-react";
import { getOwnEventOrgWide } from "@/lib/events";
import { hasFeature, upgradeMessage } from "@/lib/entitlements";
import { formatDate, pluralizePl, toDateTimeLocalValue } from "@/lib/format";
import { getEventSeriesInfo, listAttachableEvents } from "@/lib/event-series";
import {
  EDITION_NEVER_COPIED,
  nextEditionDates,
  sortEditions,
  suggestEditionName,
} from "@/lib/event-series-core";
import { PageShell } from "@/components/page-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { AttachEventForm, LeaveSeriesButton, NextEditionForm, SeriesNameForm } from "./edition-forms";

const STATUS_LABELS: Record<string, string> = {
  draft: "Szkic",
  published: "Opublikowane",
  live: "Na żywo",
  completed: "Zakończone",
  archived: "Zarchiwizowane",
};

/** Serie i edycje: kolejna edycja jako kopia, lista edycji z frekwencją, zarządzanie serią. */
export default async function EditionsPage({
  params,
  searchParams,
}: {
  params: Promise<{ eventId: string }>;
  searchParams: Promise<{ utworzono?: string }>;
}) {
  const [{ eventId }, { utworzono }] = await Promise.all([params, searchParams]);
  const event = await getOwnEventOrgWide(eventId);
  if (!event) notFound();

  const allowed = await hasFeature(event.organization_id, "multi_edition");
  const [info, attachable, lockedMessage] = await Promise.all([
    getEventSeriesInfo(event),
    allowed ? listAttachableEvents(event.organization_id, event.id) : Promise.resolve([]),
    allowed ? Promise.resolve(null) : upgradeMessage("multi_edition"),
  ]);
  const editions = sortEditions(info.editions);
  const tz = event.timezone;
  const next = event.starts_at && event.ends_at ? nextEditionDates(event.starts_at, event.ends_at) : null;

  return (
    <PageShell
      icon={Layers}
      title="Edycje"
      description="Kolejne edycje cyklicznego wydarzenia: nowa edycja jako kopia tej, z porównaniem frekwencji."
    >
      {utworzono && (
        <p role="status" className="flex items-start gap-2 rounded-xl border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200">
          <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>
            To jest nowa edycja (szkic). Sprawdź daty w agendzie i przy biletach, a potem opublikuj wydarzenie w
            Ustawieniach.
            {utworzono === "pliki" && " Części plików (logo, zdjęcia galerii) nie udało się skopiować, więc korzystają z plików poprzedniej edycji."}
          </span>
        </p>
      )}

      {!allowed && (
        <section className="flex flex-col gap-3 rounded-2xl border bg-card p-5 shadow-xs sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <Lock className="mt-0.5 size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
            <div>
              <p className="font-medium">{lockedMessage}</p>
              <p className="text-sm text-muted-foreground">
                Kolejne edycje tworzone jednym kliknięciem i porównanie frekwencji między edycjami.
              </p>
            </div>
          </div>
          <Button asChild variant="outline" className="shrink-0">
            <Link href="/admin/billing">Zobacz pakiety</Link>
          </Button>
        </section>
      )}

      <section aria-labelledby="editions-heading" className="flex flex-col gap-4 rounded-2xl border bg-card p-5 shadow-xs sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="editions-heading" className="font-semibold">
            {info.series ? `Seria „${info.series.name}”` : "Seria"}
          </h2>
          {info.series && (
            <Badge variant="secondary">
              {editions.length} {pluralizePl(editions.length, ["edycja", "edycje", "edycji"])}
            </Badge>
          )}
        </div>

        {!info.series ? (
          <p className="text-sm text-muted-foreground">
            To wydarzenie nie należy jeszcze do serii. Seria powstanie przy utworzeniu kolejnej edycji albo po dołączeniu
            istniejącego wydarzenia.
          </p>
        ) : (
          <ol className="flex flex-col divide-y overflow-hidden rounded-xl border">
            {editions.map((e) => {
              const current = e.id === event.id;
              return (
                <li key={e.id} className={cn("flex flex-wrap items-center gap-x-4 gap-y-2 p-3 text-sm", current && "bg-primary/5")}>
                  <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="flex flex-wrap items-center gap-2">
                      {current ? (
                        <span className="font-semibold">{e.name}</span>
                      ) : (
                        <Link href={`/admin/events/${e.id}/edycje`} className="font-semibold underline-offset-4 hover:underline">
                          {e.name}
                        </Link>
                      )}
                      {current && <Badge variant="indigo">To wydarzenie</Badge>}
                      <Badge variant="outline">{STATUS_LABELS[e.status] ?? e.status}</Badge>
                    </span>
                    <span className="text-xs text-muted-foreground">{e.starts_at ? formatDate(e.starts_at, tz) : "Termin nieustalony"}</span>
                  </div>
                  <dl className="flex gap-5 tabular-nums">
                    <div className="flex flex-col-reverse items-end">
                      <dt className="text-xs text-muted-foreground">Zarejestrowani</dt>
                      <dd className="font-semibold">{e.attendees}</dd>
                    </div>
                    <div className="flex flex-col-reverse items-end">
                      <dt className="text-xs text-muted-foreground">Obecni</dt>
                      <dd className="font-semibold">
                        {e.checkedIn}
                        {e.rate != null && <span className="ml-1 font-normal text-muted-foreground">({e.rate}%)</span>}
                      </dd>
                    </div>
                  </dl>
                </li>
              );
            })}
          </ol>
        )}

        {allowed && (
          <div className="flex flex-col gap-4 border-t pt-4">
            {info.series && <SeriesNameForm eventId={event.id} name={info.series.name} />}
            {attachable.length > 0 && (
              <AttachEventForm
                eventId={event.id}
                events={attachable.map((e) => ({
                  id: e.id,
                  name: e.name,
                  label: e.starts_at ? `${e.name} (${formatDate(e.starts_at, tz)})` : e.name,
                }))}
              />
            )}
          </div>
        )}
        {info.series && <LeaveSeriesButton eventId={event.id} />}
      </section>

      {allowed && (
        <section aria-labelledby="next-heading" className="flex flex-col gap-4 rounded-2xl border bg-card p-5 shadow-xs sm:p-6">
          <div className="flex items-start gap-3">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <CopyPlus className="size-4" aria-hidden="true" />
            </span>
            <div>
              <h2 id="next-heading" className="font-semibold">
                Utwórz kolejną edycję
              </h2>
              <p className="text-sm text-muted-foreground">
                Kopia tego wydarzenia z nowym terminem i adresem. Godziny agendy i okna sprzedaży biletów przesuwamy o
                różnicę terminów.
              </p>
            </div>
          </div>

          {next && event.starts_at ? (
            <NextEditionForm
              eventId={event.id}
              defaults={{
                name: suggestEditionName(event.name, event.starts_at, next.startsAt, tz),
                startsAt: toDateTimeLocalValue(next.startsAt, tz),
                endsAt: toDateTimeLocalValue(next.endsAt, tz),
                timezoneLabel: tz ?? "Europe/Warsaw",
              }}
            />
          ) : (
            <p className="flex items-center gap-2 text-sm text-amber-700 dark:text-amber-300">
              <TriangleAlert className="size-4" aria-hidden="true" />
              Ustaw termin tego wydarzenia w Ustawieniach, żeby utworzyć kolejną edycję.
            </p>
          )}

          <div className="flex items-start gap-2 rounded-xl bg-muted/50 p-3 text-xs text-muted-foreground">
            <Ban className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
            <p>Nigdy nie kopiujemy: {EDITION_NEVER_COPIED.join(", ")}.</p>
          </div>
        </section>
      )}
    </PageShell>
  );
}

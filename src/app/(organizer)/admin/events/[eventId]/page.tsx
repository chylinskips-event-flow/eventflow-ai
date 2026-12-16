import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { headers } from "next/headers";
import { after } from "next/server";
import { ensureEventSubdomainThrottled } from "@/lib/event-subdomain";
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  ChevronRight,
  ExternalLink,
  FileUp,
  Globe,
  Handshake,
  LayoutDashboard,
  MapPin,
  Megaphone,
  MessageCircleQuestion,
  ScanLine,
  Settings,
  Target,
  Truck,
  UserCheck,
  Users,
  type LucideIcon,
} from "lucide-react";
import { getOwnEvent } from "@/lib/events";
import { getEventOrderStats, summarizeOrders } from "@/lib/tickets";
import { createAdminClient } from "@/lib/supabase/admin";
import { formatDateTimeRange, pluralizePl } from "@/lib/format";
import { computeChecklist } from "@/lib/event-checklist";
import { computeEventStages } from "@/lib/event-stages";
import { getStageNoticeSummaries } from "@/lib/stage-notice";
import { getPlanExtras } from "@/lib/event-plan-data";
import { suggestSetupProfile } from "@/lib/setup-profile";
import { buildEventApexUrl } from "@/lib/event-url";
import { getOrigin } from "@/lib/request-origin";
import { eventTimingLabel } from "@/lib/event-timing";
import { getPendingReviewCounts } from "@/lib/partner-portal";
import { getPendingQuestionCounts, isPartnerLeadsEnabled } from "@/lib/partner-leads";
import { getBoothRequestStatuses, loadBoothData } from "@/lib/booth-requests";
import { SETTINGS_TAB_KEYS } from "@/lib/organizer-tabs";
import { PageShell } from "@/components/page-shell";
import { StatTile } from "@/components/admin-section";
import { Button } from "@/components/ui/button";
import { EventChecklist } from "./event-checklist";
import { EventOverview } from "./event-overview";
import { cn } from "@/lib/utils";

/** Pulpit wydarzenia: termin i adres, liczby, sprawy do decyzji, checklista startowa i skróty. */
export default async function EventDashboardPage({
  params,
  searchParams,
}: {
  params: Promise<{ eventId: string }>;
  searchParams: Promise<{ tab?: string | string[]; kreator?: string }>;
}) {
  const [{ eventId }, { tab, kreator }] = await Promise.all([params, searchParams]);

  // Dawne linki do Ustawień (`/admin/events/[id]?tab=branding`) — Ustawienia są teraz pod /settings.
  const legacyTab = Array.isArray(tab) ? tab[0] : tab;
  if (legacyTab && (SETTINGS_TAB_KEYS as string[]).includes(legacyTab)) {
    redirect(`/admin/events/${eventId}/settings?tab=${legacyTab}`);
  }

  const event = await getOwnEvent(eventId);
  if (!event) notFound();

  // Samonaprawa subdomeny po wysłaniu strony (nie spowalnia pulpitu), najwyżej raz na 15 minut:
  // gdy opublikowanemu wydarzeniu brakuje subdomeny w projekcie Vercel, dodajemy ją.
  if (event.status === "published" || event.status === "live") {
    after(() =>
      ensureEventSubdomainThrottled(event).catch((err) =>
        console.error("[subdomain] ensure failed:", err instanceof Error ? err.name : "unknown"),
      ),
    );
  }

  const admin = createAdminClient();
  const countFor = (table: "ticket_types" | "sessions" | "speakers" | "partners") =>
    admin.from(table).select("id", { count: "exact", head: true }).eq("event_id", eventId);
  const attendeeCount = (filter?: "pending" | "checked_in") => {
    const q = admin.from("attendees").select("id", { count: "exact", head: true }).eq("event_id", eventId);
    if (filter === "pending") return q.eq("status", "pending");
    if (filter === "checked_in") return q.not("checked_in_at", "is", null);
    return q;
  };
  const leadsV2 = isPartnerLeadsEnabled();

  const [
    { count: attendees },
    { count: pending },
    { count: checkedIn },
    orderStats,
    ticketTypes,
    sessions,
    speakers,
    partners,
    pendingReviews,
    pendingQuestions,
    booth,
    origin,
    extras,
  ] = await Promise.all([
    attendeeCount(),
    attendeeCount("pending"),
    attendeeCount("checked_in"),
    // Komplet zamówień (keyset, wąskie kolumny) — pojedynczy select ucina się na 1000 wierszach.
    // Kafelek przychodu nie może wywrócić całego pulpitu: przy błędzie zera (jak pozostałe kafelki).
    getEventOrderStats(eventId).catch((e: unknown) => {
      console.error("[dashboard] order stats read failed", e instanceof Error ? e.message : "unknown");
      return summarizeOrders([]);
    }),
    countFor("ticket_types"),
    countFor("sessions"),
    countFor("speakers"),
    countFor("partners"),
    getPendingReviewCounts(eventId),
    leadsV2 ? getPendingQuestionCounts(eventId) : Promise.resolve({} as Record<string, number>),
    loadBoothData(() => getBoothRequestStatuses(eventId)),
    headers().then(getOrigin),
    getPlanExtras(eventId, event.setup_profile),
  ]);

  const publicUrl = buildEventApexUrl(event.slug, origin);
  const checklist = computeChecklist({
    eventId,
    status: event.status,
    startsAt: event.starts_at,
    endsAt: event.ends_at,
    location: event.location,
    logoUrl: event.logo_url,
    primaryColor: event.primary_color,
    registrationOpen: event.registration_open,
    ticketTypes: ticketTypes.count ?? 0,
    sessions: sessions.count ?? 0,
    speakers: speakers.count ?? 0,
    partners: partners.count ?? 0,
    publicUrl,
    externalSiteUrl: event.external_site_url ?? null,
    requiresApproval: event.requires_approval,
    ...extras,
  });
  const stages = computeEventStages(checklist, {
    status: event.status,
    startsAt: event.starts_at,
    endsAt: event.ends_at,
    ownSite: extras.profile ? extras.profile.site === "own" : Boolean(event.external_site_url),
    gamification: extras.profile ? extras.profile.gamification : event.gamification_enabled,
    mixer: extras.profile ? extras.profile.mixer : extras.mixers > 0,
    meals: extras.profile ? extras.profile.onsite.includes("meals") : extras.meals > 0,
    zones: extras.profile ? extras.profile.onsite.includes("zones") : extras.accessLevels > 0,
    program_hidden: event.program_hidden,
    program_released_at: event.program_released_at,
    partners_hidden: event.partners_hidden,
    partners_released_at: event.partners_released_at,
  });
  // Mail do uczestników przy premierze: liczby do potwierdzenia i postęp wysyłki (tylko po publikacji).
  const notices =
    event.status === "draft"
      ? {}
      : await getStageNoticeSummaries(
          event,
          stages.flatMap((s) => (s.premiere ? [s.premiere.kind] : [])),
        ).catch(() => ({}));
  const suggestedProfile = suggestSetupProfile({
    externalSiteUrl: event.external_site_url ?? null,
    requiresApproval: event.requires_approval,
    ticketTypes: ticketTypes.count ?? 0,
    partners: partners.count ?? 0,
    ...extras,
  });

  const { paidOrders, revenue, overbooked } = orderStats;
  const sum = (r: Record<string, number>) => Object.values(r).reduce((a, b) => a + b, 0);
  const boothPending = booth.ok ? Object.values(booth.value).filter((s) => s.kind === "pending").length : 0;

  const base = `/admin/events/${eventId}`;
  const todos: Todo[] = [
    {
      count: pending ?? 0,
      icon: UserCheck,
      label: pluralizePl(pending ?? 0, ["zgłoszenie czeka", "zgłoszenia czekają", "zgłoszeń czeka"]) + " na akceptację",
      href: `${base}/attendees?tab=oczekujacy`,
    },
    {
      count: sum(pendingReviews),
      icon: Handshake,
      label: pluralizePl(sum(pendingReviews), ["zmiana", "zmiany", "zmian"]) + " od partnerów do przejrzenia",
      href: `${base}/partners`,
    },
    {
      count: sum(pendingQuestions),
      icon: MessageCircleQuestion,
      label: pluralizePl(sum(pendingQuestions), ["pytanie", "pytania", "pytań"]) + " partnerów do zatwierdzenia",
      href: `${base}/partners`,
    },
    {
      count: boothPending,
      icon: Truck,
      label: pluralizePl(boothPending, [
        "wniosek logistyczny czeka na decyzję",
        "wnioski logistyczne czekają na decyzję",
        "wniosków logistycznych czeka na decyzję",
      ]),
      href: `${base}/partners/logistics?tab=stoiska`,
    },
    {
      count: overbooked,
      icon: AlertTriangle,
      label: pluralizePl(overbooked, ["opłacone zamówienie", "opłacone zamówienia", "opłaconych zamówień"]) + " bez miejsca",
      href: `${base}/tickets?tab=zamowienia`,
      urgent: true,
    },
  ].filter((t) => t.count > 0);

  const timing = event.status === "draft" ? null : eventTimingLabel(event);
  const when = formatDateTimeRange(event.starts_at, event.ends_at, event.timezone);
  const isDraft = event.status === "draft";
  const registration = isDraft
    ? "Rejestracja ruszy po publikacji"
    : !event.registration_open
      ? "Rejestracja zamknięta"
      : event.requires_approval
        ? "Rejestracja otwarta · z akceptacją"
        : "Rejestracja otwarta";

  let gamification: { checkins: number; players: number; quests: number } | null = null;
  if (event.gamification_enabled) {
    const [{ count: checkins }, { count: players }, { count: quests }] = await Promise.all([
      admin
        .from("checkins")
        .select("id, partners!inner(event_id)", { count: "exact", head: true })
        .eq("partners.event_id" as never, eventId),
      admin
        .from("attendees")
        .select("id", { count: "exact", head: true })
        .eq("event_id", eventId)
        .eq("status", "approved")
        .gt("points", 0),
      admin
        .from("quest_completions")
        .select("id, quests!inner(event_id)", { count: "exact", head: true })
        .eq("quests.event_id" as never, eventId),
    ]);
    gamification = { checkins: checkins ?? 0, players: players ?? 0, quests: quests ?? 0 };
  }

  const shortcuts: { href: string; icon: LucideIcon; label: string; hint: string; external?: boolean }[] = [
    { href: `${base}/reception`, icon: ScanLine, label: "Recepcja", hint: "Skanuj bilety przy wejściu" },
    { href: `${base}/messages`, icon: Megaphone, label: "Komunikaty", hint: "Napisz do uczestników" },
    { href: `${base}/attendees/import`, icon: FileUp, label: "Import gości", hint: "Dodaj listę z pliku" },
    { href: isDraft ? `/e/${event.slug}?preview=1` : publicUrl, icon: Globe, label: "Strona wydarzenia", hint: isDraft ? "Podgląd szkicu" : "Tak widzą ją goście", external: true },
  ];

  return (
    <PageShell icon={LayoutDashboard} wide title="Pulpit" description="Najważniejsze liczby i sprawy do załatwienia.">
      {/* Termin, miejsce, adres i stan rejestracji */}
      <section
        aria-label="Wydarzenie"
        className="flex flex-col gap-4 rounded-2xl border bg-card p-4 shadow-xs sm:flex-row sm:items-center sm:justify-between sm:p-5"
      >
        <div className="flex min-w-0 items-start gap-3">
          <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <CalendarClock className="size-5" aria-hidden="true" />
          </span>
          <div className="flex min-w-0 flex-col gap-1">
            <div className="flex flex-wrap items-center gap-2">
              <p className="font-semibold">{when ?? "Termin do ustalenia"}</p>
              {timing && (
                <span className="rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-semibold text-primary">{timing}</span>
              )}
            </div>
            <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
              <span className="inline-flex min-w-0 items-center gap-1.5">
                <MapPin className="size-3.5 shrink-0" aria-hidden="true" />
                <span className="truncate">{event.location || "Miejsce do ustalenia"}</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span
                  className={cn(
                    "size-1.5 rounded-full",
                    !isDraft && event.registration_open ? "bg-emerald-500" : "bg-muted-foreground/50",
                  )}
                  aria-hidden="true"
                />
                {registration}
              </span>
            </p>
            <a
              href={publicUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex w-fit max-w-full items-center gap-1.5 truncate text-sm text-primary hover:underline"
            >
              <span className="truncate">{publicUrl.replace(/^https?:\/\//, "")}</span>
              <ExternalLink className="size-3.5 shrink-0" aria-hidden="true" />
            </a>
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2 max-sm:pl-14">
          {isDraft && (
            <Button asChild size="sm">
              <Link href={`${base}/settings?tab=ogolne`}>Opublikuj</Link>
            </Button>
          )}
          <Button asChild size="sm" variant="outline">
            <Link href={`${base}/settings`}>
              <Settings aria-hidden="true" /> Ustawienia
            </Link>
          </Button>
        </div>
      </section>

      <EventChecklist
        eventId={eventId}
        checklist={checklist}
        stages={stages}
        notices={notices}
        setup={{
          profile: extras.profile,
          suggested: suggestedProfile,
          siteUrl: event.external_site_url ?? null,
          autoOpen: kreator === "1" && !extras.profile,
        }}
      />

      <EventOverview
        eventId={eventId}
        stats={{
          attendees: attendees ?? 0,
          pending: pending ?? 0,
          checkedIn: checkedIn ?? 0,
          paidOrders,
          revenue: new Intl.NumberFormat("pl-PL", { style: "currency", currency: "PLN", maximumFractionDigits: 0 }).format(
            revenue / 100,
          ),
          sessions: sessions.count ?? 0,
          speakers: speakers.count ?? 0,
          partners: partners.count ?? 0,
        }}
      />

      <div className="grid gap-6 lg:grid-cols-5">
        <section aria-labelledby="todo-title" className="flex flex-col gap-3 lg:col-span-3">
          <h2 id="todo-title" className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Do zrobienia
          </h2>
          {todos.length === 0 ? (
            <div className="flex items-center gap-3 rounded-2xl border border-dashed bg-card/50 p-4 text-sm">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
                <CheckCircle2 className="size-5" aria-hidden="true" />
              </span>
              <div>
                <p className="font-medium">Wszystko na bieżąco.</p>
                <p className="text-muted-foreground">Nic nie czeka na Twoją decyzję.</p>
              </div>
            </div>
          ) : (
            <ul className="flex flex-col divide-y overflow-hidden rounded-2xl border bg-card shadow-xs">
              {todos.map((t) => (
                <li key={t.href + t.label}>
                  <Link
                    href={t.href}
                    className="group flex items-center gap-3 px-3 py-3 text-sm transition-colors hover:bg-muted/40 sm:px-4"
                  >
                    <span
                      className={cn(
                        "flex size-9 shrink-0 items-center justify-center rounded-xl",
                        t.urgent
                          ? "bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300"
                          : "bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300",
                      )}
                    >
                      <t.icon className="size-4" aria-hidden="true" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="font-semibold tabular-nums">{t.count}</span> {t.label}
                    </span>
                    <ChevronRight
                      className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5"
                      aria-hidden="true"
                    />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section aria-labelledby="shortcuts-title" className="flex flex-col gap-3 lg:col-span-2">
          <h2 id="shortcuts-title" className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Skróty
          </h2>
          <ul className="grid grid-cols-2 gap-2">
            {shortcuts.map((s) => (
              <li key={s.label}>
                <Link
                  href={s.href}
                  {...(s.external ? { target: "_blank", rel: "noreferrer" } : {})}
                  className="flex h-full flex-col gap-2 rounded-2xl border bg-card p-3 shadow-xs transition-colors hover:border-primary/40"
                >
                  <span className="flex size-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
                    <s.icon className="size-4" aria-hidden="true" />
                  </span>
                  <span className="flex flex-col">
                    <span className="text-sm font-medium">{s.label}</span>
                    <span className="text-xs text-muted-foreground">{s.hint}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      </div>

      {gamification && (
        <section aria-labelledby="gamification-summary" className="flex flex-col gap-3">
          <h2 id="gamification-summary" className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Grywalizacja
          </h2>
          <div className="grid grid-cols-3 gap-2 sm:gap-3">
            <StatTile icon={Handshake} label="Wizyty u partnerów" value={gamification.checkins} />
            <StatTile icon={Users} label="Aktywni gracze" value={gamification.players} />
            <StatTile icon={Target} label="Ukończone questy" value={gamification.quests} />
          </div>
        </section>
      )}
    </PageShell>
  );
}

type Todo = { count: number; icon: LucideIcon; label: string; href: string; urgent?: boolean };

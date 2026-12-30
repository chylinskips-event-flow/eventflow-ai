import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { isCustomDomainTarget, isOrganizationRedirectTrusted } from "@/lib/external-site-server";
import { ExternalSiteInterstitial } from "./external-site-interstitial";
import { getOrigin } from "@/lib/request-origin";
import { buildEventApexUrl, buildEventInternalPath } from "@/lib/event-url";
import type { LucideIcon } from "lucide-react";
import { Fragment } from "react";
import { ATTENDEE_FIELD_LABELS, missingRequiredFields, parseRequiredFields } from "@/lib/attendee-fields";
import {
  Calendar, CalendarX2, MapPin,
  CalendarDays, Users, Handshake, Trophy, Gift, User, CalendarCheck, Network, ChevronRight, Building2, Images, BellRing,
  ExternalLink,
} from "lucide-react";
import {
  getRegistrationUnavailableReason,
  isCurrentUserEventOwner,
  DEFAULT_INTEREST_OPTIONS,
} from "@/lib/events";
import { cn } from "@/lib/utils";
import { displaySiteUrl, hostVariants, shouldSendToExternalSite, validExternalSiteUrl } from "@/lib/external-site";
import { eventTimingLabel } from "@/lib/event-timing";
import { getCurrentAttendee } from "@/lib/attendee-session";
import { getAttendeeAccessNames } from "@/lib/access-levels";
import { canSeeGallery } from "@/lib/gallery-participant";
import { canCancelRegistration } from "@/lib/cancel-session";
import { CANCEL_PATH } from "@/lib/cancel-link";
import { getNoShowConfig, isFeeEventOver } from "@/lib/no-show-core";
import {
  attendeeHasVisibleMixer,
  getPublicActiveCustomDomain,
  getPublicContentSections,
  getPublicEventBySlug,
  getPublicEventFlags,
  getPublicEventSections,
  getPublicOrgFlags,
  getPublicPartners,
  getPublicRewardCount,
  getPublicSessions,
  getPublicSpeakers,
  getPublicTicketTypesCached,
  getPublicUsesTickets,
} from "@/lib/public-event-cache";
import { isTransientDbError } from "@/lib/db-errors";
import { getAttendeeAgendaSessionIds } from "@/lib/agenda-items";
import { visibleLayout } from "@/lib/event-page-layout";
import type { BuiltinBlockType } from "@/lib/event-sections";
import { EventSectionBlock } from "@/components/event-sections";
import { SectionFrame } from "@/components/event-sections/section-frame";
import { parsePageStyle, splitAccent } from "@/lib/event-page-style";
import { parseRegisterIntro } from "@/lib/register-intro";
import { SectionTitle } from "@/components/event-sections/accent-text";
import { RegisterForm } from "./register/register-form";
import { toRegisterFormEvent } from "@/lib/register-form-event";
import { renderMarkdown } from "@/lib/markdown";
import { isDefaultSectionStyle, parseSectionStyle, sectionAnchor } from "@/lib/event-section-style";
import { SectionHeading } from "@/components/participant/section-heading";
import { HeroBackdrop } from "@/components/participant/hero-backdrop";
import {
  formatPrice,
  isTicketTypeSoldOut,
  isTicketTypeSellable,
  availableQuantity,
  type TicketType,
} from "@/lib/tickets";
import { computeLevel, computeNextLevelThreshold, LEVEL_LABELS } from "@/lib/gamification";
import { formatDate, formatDateTimeRange, formatLastSeats, pluralizePl } from "@/lib/format";
import { countContactsToFollowUp } from "@/lib/contact-requests";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { AgendaSessionList } from "./agenda/agenda-session-list";
import { SpeakerList } from "./speaker-list";
import { PartnerGrid } from "./partner-grid";
import { ContentSections } from "./content-sections";
import { LiveNow } from "./live-now";
import { ContactQr } from "./contact-qr";
import { CheckinQr } from "@/components/checkin-qr";
import { ReturnAccessLink } from "./return-access-link";
import { isDraftEvent, NEUTRAL_EVENT_METADATA, NEUTRAL_EVENT_TITLE } from "@/lib/event-metadata";
import { isPartnersVisible, isProgramVisible } from "@/lib/event-stages";

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const event = await getPublicEventBySlug(slug);

  if (!event) return {};
  // Szkic: bez nazwy, opisu i obrazka wydarzenia, z noindex.
  if (isDraftEvent(event)) return NEUTRAL_EVENT_METADATA;
  // Przekierowanie na stronę organizatora: goście trafiają tam, a tej strony wyszukiwarki nie indeksują.
  if (shouldSendToExternalSite(event)) return { title: event.name, robots: { index: false, follow: false } };

  // Opis (pierwsza sekcja treści) i własna domena z cache publicznych danych wydarzenia.
  const [contentSections, customDomain, requestHeaders] = await Promise.all([
    getPublicContentSections(event.id),
    getPublicActiveCustomDomain(event.id),
    headers(),
  ]);
  const sections = contentSections[0] ?? null;

  let description: string;
  if (sections?.body) {
    description = sections.body.slice(0, 160);
  } else {
    const dateStr = formatDate(event.starts_at, event.timezone);
    description = dateStr ? `${event.name} · ${dateStr}` : event.name;
  }

  const ogImage = event.banner_url ?? event.logo_url ?? undefined;

  const origin = getOrigin(requestHeaders);
  // Działająca własna domena wydarzenia jest adresem głównym strony dla wyszukiwarek.
  const canonical = customDomain ? `https://${customDomain}` : buildEventApexUrl(slug, origin);

  return {
    title: event.name,
    description,
    alternates: { canonical },
    openGraph: {
      type: "website",
      title: event.name,
      description,
      ...(ogImage ? { images: [{ url: ogImage }] } : {}),
    },
  };
}


export default async function ParticipantEventPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ preview?: string; deleted?: string; pv_banner?: string }>;
}) {
  const { slug } = await params;
  const { preview, deleted, pv_banner: previewBannerParam } = await searchParams;
  const origin = getOrigin(await headers());

  // Jednorazowy baner po samoobsługowym usunięciu danych — sterowany wyłącznie
  // parametrem URL (?deleted=1), więc znika przy odświeżeniu bez parametru.
  const deletedBanner =
    deleted === "1" ? (
      <div className="bg-emerald-700 px-4 py-2 text-center text-sm font-medium text-white">
        Twoje dane zostały usunięte.
      </div>
    ) : null;
  // Uczestnik równolegle z wydarzeniem (ten sam odczyt co w layoucie — cache() na żądanie).
  // W podglądzie organizatora wynik jest pomijany niżej.
  const attendeePromise = getCurrentAttendee(slug);
  // Obsłużone niżej (await) — tu tylko, żeby odrzucenie przy 404 nie było „nieobsłużone”.
  attendeePromise.catch(() => {});
  const event = await getPublicEventBySlug(slug);

  // Nieistniejący slug → HTTP 404 (komunikat w not-found.tsx tego segmentu).
  // Brak wydarzenia: layout najpierw sprawdza, czy adres nie został właśnie zmieniony (redirectIfEventRenamed).
  if (!event) notFound();

  // Tryb podglądu: tylko właściciel eventu i tylko z jawnym ?preview=1. Param
  // sam w sobie nic nie robi bez własności. W podglądzie ignorujemy cookie
  // uczestnika (organizator z własnym tokenem testowym zobaczyłby "Cześć,
  // [imię]!" zamiast strony marketingowej) i pomijamy bramkę "niedostępne",
  // żeby draft też był widoczny — z banerem podglądu.
  const previewMode = preview === "1" && (await isCurrentUserEventOwner(event));
  // Podgląd baneru na żywo w panelu: układ z banerem także bez zapisanego baneru (obrazek wstawia
  // panel komunikatem). Tylko w podglądzie organizatora.
  const bannerLayout = Boolean(event.banner_url) || (previewMode && previewBannerParam === "1");

  // Zatwierdzony uczestnik ma dostęp niezależnie od późniejszej zmiany statusu
  // eventu (completed/archived) - celowe. Po evencie uczestnicy mają widzieć
  // listę poznanych osób i rekomendacje kontaktów (moduł post-event/networking,
  // patrz plan produktu) - to wymaga zachowania dostępu po zakończeniu eventu,
  // nie tylko w trakcie.
  const attendee = previewMode ? null : await attendeePromise;

  if (attendee) {
    const fullName = [attendee.first_name, attendee.last_name]
      .filter(Boolean)
      .join(" ");
    const initials = [attendee.first_name?.[0], attendee.last_name?.[0]]
      .filter(Boolean)
      .join("");

    // Dane grywalizacji — tylko gdy włączona
    let gamificationBar: React.ReactNode = null;
    // Liczniki i flagi wspólne dla wydarzenia — ze wspólnego cache (public-event-cache.ts); per uczestnik
    // pytamy tylko o to, co może coś pokazać (mixer, wejścia — gdy wydarzenie je ma).
    const isLive = event.status === "live";
    const [hasMixer, hasGallery, partnerCount, extraAccess, toFollowUp, rewardCount, sessions, agendaSessionIds, canCancel] =
      await Promise.all([
        attendeeHasVisibleMixer(event.id, attendee.id),
        canSeeGallery(event, attendee),
        // Partnerzy ukryci do premiery etapu (event-stages.ts) — bez kafelka. Chwilowy błąd bazy = bez kafelka.
        isPartnersVisible(event)
          ? getPublicPartners(event.id).then(
              (partners) => partners.length,
              (e) => {
                if (!isTransientDbError(e)) throw e;
                return 0;
              },
            )
          : Promise.resolve(0),
        getPublicEventFlags(event.id).then((flags) =>
          flags.hasAccessLevels ? getAttendeeAccessNames(attendee.id) : [],
        ),
        countContactsToFollowUp(event.id, attendee.id),
        // Nagrody — tylko przy włączonej grywalizacji, równolegle z resztą.
        event.gamification_enabled ? getPublicRewardCount(event.id) : Promise.resolve(0),
        // „Teraz trwa” (tylko trwające wydarzenie): sesje i moja agenda od razu, razem z resztą.
        // Program ukryty do premiery etapu — „Teraz trwa” bez sesji.
        isLive && isProgramVisible(event) ? getPublicSessions(event.id) : Promise.resolve([]),
        isLive ? getAttendeeAgendaSessionIds(attendee.id) : Promise.resolve(new Set<string>()),
        // „Odwołaj rezerwację” — pytamy bazę tylko przy opłacie za nieobecność albo danych do faktury.
        getNoShowConfig(event).active ? canCancelRegistration(event, attendee) : Promise.resolve(false),
      ]);
    const hasRewards = rewardCount > 0;
    if (event.gamification_enabled) {

      const pts = attendee.points ?? 0;
      const level = computeLevel(pts);
      const nextThreshold = computeNextLevelThreshold(pts);
      const prevThreshold =
        level === "explorer"   ? 0   :
        level === "connector"  ? 100 :
        level === "networker"  ? 250 :
        500;
      const progressPct = nextThreshold
        ? Math.min(100, Math.round(((pts - prevThreshold) / (nextThreshold - prevThreshold)) * 100))
        : 100;

      gamificationBar = (
        <Link href={buildEventInternalPath(slug, "/quests", origin)} className="block">
          <Card className="transition-colors hover:bg-muted/50">
            <CardContent className="flex flex-col gap-3 py-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="rounded-full bg-coral px-2.5 py-0.5 text-xs font-semibold text-[#171A2B]">
                    {LEVEL_LABELS[level]}
                  </span>
                  <span className="text-xl font-bold tabular-nums">{pts} pkt</span>
                </div>
                {nextThreshold && (
                  <span className="text-xs tabular-nums text-muted-foreground">
                    {pts} / {nextThreshold}
                  </span>
                )}
              </div>
              <Progress
                value={progressPct}
                className="h-2"
                aria-label={nextThreshold ? `Postęp do poziomu ${LEVEL_LABELS[computeLevel(nextThreshold)]}` : "Postęp poziomu"}
              />
              <p className="text-xs text-muted-foreground">
                {nextThreshold
                  ? `Pozostało do ${LEVEL_LABELS[computeLevel(nextThreshold)]}: ${nextThreshold - pts} pkt`
                  : "Najwyższy poziom 🏆"}
              </p>
            </CardContent>
          </Card>
        </Link>
      );
    }

    const roleInfo = [attendee.job_title, attendee.company].filter(Boolean).join(" · ");

    const timing = eventTimingLabel(event);

    // Nagłówek panelu: wydarzenie, powitanie i czas do startu. Karta biletu nachodzi na jego dół.
    const panelHeader = (
      <header className="relative overflow-hidden bg-primary text-primary-foreground">
        <HeroBackdrop />
        <div className="relative mx-auto flex w-full max-w-2xl flex-col gap-3 px-4 pt-8 pb-24 md:pt-12">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-primary-foreground/80">
              {event.name}
            </p>
            {timing && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-0.5 text-xs font-semibold">
                {event.status === "live" && (
                  <span className="size-1.5 animate-pulse rounded-full bg-current" aria-hidden="true" />
                )}
                {timing}
              </span>
            )}
          </div>
          <h1 className="text-3xl font-bold tracking-tight md:text-4xl">
            Cześć, {attendee.first_name}! 👋
          </h1>
          {(event.starts_at || event.location) && (
            <ul className="flex flex-col gap-1 text-sm text-primary-foreground/85 sm:flex-row sm:flex-wrap sm:gap-x-5">
              {event.starts_at && (
                <li className="inline-flex items-center gap-2">
                  <Calendar className="size-4 shrink-0" aria-hidden="true" />
                  {formatDateTimeRange(event.starts_at, event.ends_at, event.timezone)}
                </li>
              )}
              {event.location && (
                <li className="inline-flex items-center gap-2">
                  <MapPin className="size-4 shrink-0" aria-hidden="true" />
                  {event.location}
                </li>
              )}
            </ul>
          )}
        </div>
      </header>
    );

    // Bilet: kod wejścia jest najważniejszy w dniu wydarzenia, więc jest duży i na górze.
    const checkinCard = (
      <section aria-labelledby="ticket-title" className="overflow-hidden rounded-2xl border bg-card shadow-lg">
        <div className="flex flex-col items-center gap-5 p-5 sm:flex-row sm:items-center sm:gap-6 sm:p-6">
          <CheckinQr
            checkInToken={attendee.check_in_token}
            size={200}
            className="size-[200px] shrink-0 rounded-xl border bg-white p-2"
          />
          <div className="flex min-w-0 flex-col items-center gap-1 text-center sm:items-start sm:text-left">
            <h2 id="ticket-title" className="text-xs font-semibold uppercase tracking-[0.18em] text-primary">
              Twój kod wejścia
            </h2>
            <p className="text-xl font-bold leading-snug">{fullName || "Uczestnik"}</p>
            {roleInfo && <p className="text-sm text-muted-foreground">{roleInfo}</p>}
            <p className="mt-2 text-sm text-muted-foreground">Pokaż ten kod obsłudze przy wejściu.</p>
            {extraAccess.length > 0 && (
              <ul className="mt-2 flex flex-wrap justify-center gap-1.5 sm:justify-start" aria-label="Kod obowiązuje też na">
                <li className="rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-medium text-primary">Wejście główne</li>
                {extraAccess.map((name) => (
                  <li key={name} className="rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-medium text-primary">
                    {name}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </section>
    );

    // Przypomnienie o kontaktach z networkingu bez znacznika „odezwano się”.
    // Obowiązkowe dane ustawione przez organizatora, a brakujące (np. po zakupie biletu).
    const missingProfile = missingRequiredFields(parseRequiredFields(event.required_attendee_fields), attendee);
    const profileCard =
      missingProfile.length > 0 ? (
        <Link
          href={buildEventInternalPath(slug, "/profile", origin)}
          className="flex flex-col gap-1 rounded-2xl border border-primary/30 bg-primary/5 p-4 shadow-sm transition-colors hover:border-primary/50"
        >
          <span className="font-semibold">Uzupełnij profil</span>
          <span className="text-sm text-muted-foreground">
            Organizator prosi o: {missingProfile.map((f) => ATTENDEE_FIELD_LABELS[f].toLowerCase()).join(", ")}.
          </span>
        </Link>
      ) : null;

    const followUpCard =
      toFollowUp > 0 ? (
        <Link
          href={buildEventInternalPath(slug, "/contacts", origin)}
          className="group flex items-center gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-amber-950 shadow-sm transition-colors hover:border-amber-300"
        >
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-800">
            <BellRing className="size-5" aria-hidden="true" />
          </span>
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="text-sm font-semibold">
              {toFollowUp} {pluralizePl(toFollowUp, ["kontakt czeka", "kontakty czekają", "kontaktów czeka"])} na Twoją wiadomość
            </span>
            <span className="text-xs text-amber-900/80">Odezwij się do osób poznanych na wydarzeniu.</span>
          </span>
          <ChevronRight className="size-4 shrink-0 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
        </Link>
      ) : null;

    // Wizytówka do wymiany kontaktów: zwarta, z mniejszym kodem kontaktowym.
    const businessCard = (
      <div className="flex items-center gap-4 rounded-2xl border bg-card p-4 shadow-sm">
          <Avatar className="size-14 shrink-0 ring-2 ring-primary/15">
            {attendee.avatar_url && (
              <AvatarImage src={attendee.avatar_url} alt={fullName} className="size-full object-cover" />
            )}
            <AvatarFallback className="bg-gradient-to-br from-primary/20 to-primary/5 text-lg font-semibold text-primary">
              {initials || "?"}
            </AvatarFallback>
          </Avatar>
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="text-sm font-semibold">Twoja wizytówka</span>
            <span className="text-xs text-muted-foreground">
              Pokaż ten kod osobie, z którą chcesz wymienić się kontaktem.
            </span>
          </div>
          <ContactQr
            slug={slug}
            contactCode={attendee.contact_code}
            size={96}
            className="size-24 shrink-0 rounded-lg border bg-white p-1"
          />
      </div>
    );

    type NavItem = { href: string; icon: LucideIcon; label: string; bgCls: string; iconCls: string };
    type SecItem = { href: string; icon: LucideIcon; label: string };

    const primaryItems: NavItem[] = [
      { href: buildEventInternalPath(slug, "/agenda",    origin), icon: CalendarDays, label: "Agenda",     bgCls: "bg-primary/10", iconCls: "text-primary" },
      { href: buildEventInternalPath(slug, "/attendees", origin), icon: Users,        label: "Uczestnicy", bgCls: "bg-aqua/10",    iconCls: "text-aqua"    },
      { href: buildEventInternalPath(slug, "/contacts",  origin), icon: Handshake,    label: "Kontakty",   bgCls: "bg-primary/10", iconCls: "text-primary" },
    ];
    if (event.gamification_enabled) {
      primaryItems.push({ href: buildEventInternalPath(slug, "/quests",    origin), icon: Trophy,        label: "Zadania",     bgCls: "bg-coral/10",   iconCls: "text-coral"   });
    } else {
      primaryItems.push({ href: buildEventInternalPath(slug, "/my-agenda", origin), icon: CalendarCheck, label: "Moja agenda", bgCls: "bg-primary/10", iconCls: "text-primary" });
    }

    const secondaryItems: SecItem[] = [];
    if (event.gamification_enabled) {
      if (hasRewards) secondaryItems.push({ href: buildEventInternalPath(slug, "/rewards",   origin), icon: Gift,          label: "Nagrody"      });
      secondaryItems.push(              { href: buildEventInternalPath(slug, "/my-agenda",   origin), icon: CalendarCheck, label: "Moja agenda"  });
    }
    if (hasMixer) secondaryItems.push({ href: buildEventInternalPath(slug, "/mixer",   origin), icon: Network, label: "Mój mixer" });
    if (hasGallery) secondaryItems.push({ href: buildEventInternalPath(slug, "/zdjecia", origin), icon: Images, label: "Zdjęcia" });
    if (partnerCount > 0) secondaryItems.push({ href: buildEventInternalPath(slug, "/partners", origin), icon: Building2, label: "Partnerzy" });
    secondaryItems.push({ href: buildEventInternalPath(slug, "/profile", origin), icon: User, label: "Mój profil" });
    if (canCancel) secondaryItems.push({ href: buildEventInternalPath(slug, CANCEL_PATH, origin), icon: CalendarX2, label: "Odwołaj rezerwację" });

    const navGrid = (
      <nav aria-labelledby="panel-nav-title" className="flex flex-col gap-3">
        <h2 id="panel-nav-title" className="pt-1 text-xs font-semibold uppercase tracking-[0.18em] text-muted-foreground">
          Na wydarzeniu
        </h2>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {primaryItems.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="flex min-h-[96px] flex-col items-center justify-center gap-2.5 rounded-2xl border bg-card p-4 shadow-sm transition-[box-shadow,transform] hover:-translate-y-0.5 hover:shadow-md"
            >
              <div className={`flex size-12 items-center justify-center rounded-xl ${item.bgCls}`}>
                <item.icon className={`size-6 ${item.iconCls}`} />
              </div>
              <span className="text-sm font-semibold">{item.label}</span>
            </Link>
          ))}
        </div>
        {event.gamification_enabled && (
          <Link
            href={buildEventInternalPath(slug, "/ranking", origin)}
            className="flex items-center gap-3 rounded-xl border border-primary/30 bg-primary/5 px-4 py-3.5 shadow-sm transition-colors hover:bg-primary/10"
          >
            <div className="flex size-9 items-center justify-center rounded-lg bg-primary/10">
              <Trophy className="size-5 text-primary" />
            </div>
            <span className="text-sm font-semibold text-primary">Ranking</span>
            <ChevronRight className="ml-auto size-4 text-primary/60" />
          </Link>
        )}
        <div className="flex flex-col gap-2">
          {secondaryItems.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="flex items-center gap-3 rounded-xl border bg-card px-4 py-3.5 shadow-sm transition-colors hover:bg-muted/50"
            >
              <item.icon className="size-5 text-muted-foreground" />
              <span className="text-sm font-medium">{item.label}</span>
              <ChevronRight className="ml-auto size-4 text-muted-foreground" />
            </Link>
          ))}
        </div>
      </nav>
    );

    if (isLive) {
      // Prelegenci przychodzą razem z sesjami (nested select); sesje i agenda pobrane wyżej.
      return (
        <main className="flex flex-col">
          {panelHeader}
          <div className="relative z-10 mx-auto -mt-16 flex w-full max-w-2xl flex-col gap-5 px-4 pb-8">
            {checkinCard}
            {gamificationBar}
            <LiveNow
              slug={slug}
              sessions={sessions}
              agendaSessionIds={agendaSessionIds}
              timezone={event.timezone}
              agendaHref={buildEventInternalPath(slug, "/agenda", origin)}
            />
            {profileCard}
            {followUpCard}
            {businessCard}
            {navGrid}
          </div>
        </main>
      );
    }

    return (
      <main className="flex flex-col">
        {panelHeader}
        <div className="relative z-10 mx-auto -mt-16 flex w-full max-w-2xl flex-col gap-5 px-4 pb-8">
          {checkinCard}
          {gamificationBar}
          {profileCard}
          {followUpCard}
          {businessCard}
          {navGrid}
        </div>
      </main>
    );
  }

  // Przekierowanie na stronę organizatora: gość trafia na nią. Zalogowany uczestnik (wyżej) widzi
  // panel, a organizator w podglądzie stronę w Eventro. Potwierdzenie usunięcia danych
  // (?deleted=1) zostaje w Eventro. Hamulec: adres na tym samym hoście co żądanie (także www/bez www)
  // albo na własnej domenie wydarzenia w Eventro zapętliłby stronę — wtedy zostaje strona w Eventro.
  // Od razu (307) tylko u organizacji zatwierdzonych przez operatora; pozostałe pokazują stronę
  // pośrednią z adresem docelowym (bez ukrytego przekierowania z domeny Eventro).
  // Adres sprawdzamy ponownie: organizator może zmienić kolumnę z pominięciem formularza
  // (RLS pozwala na UPDATE własnych wydarzeń), a błędny adres ignorujemy.
  const externalUrl = shouldSendToExternalSite(event)
    ? validExternalSiteUrl(event.external_site_url, process.env.ROOT_DOMAIN ?? "eventro.pl")
    : null;
  if (
    !previewMode &&
    deleted !== "1" &&
    externalUrl &&
    !sameHost(externalUrl, origin) &&
    !(await isCustomDomainTarget(externalUrl))
  ) {
    if (await isOrganizationRedirectTrusted(event.organization_id)) redirect(externalUrl);
    const freeRegistration = event.registration_open && !(await getPublicUsesTickets(event.id));
    return (
      <ExternalSiteInterstitial
        event={event}
        url={externalUrl}
        registerHref={freeRegistration ? buildEventInternalPath(slug, "/register", origin) : null}
      />
    );
  }

  const isPublic = event.status === "published" || event.status === "live";
  // Zamknięta rejestracja nie ukrywa strony: opis, agenda i partnerzy zostają widoczne,
  // a sekcja rejestracji i przyciski mówią, że zapisy są zamknięte. Podgląd szkicu pokazuje
  // stronę tak, jak zobaczą ją goście po publikacji.
  const unavailableReason = previewMode || isPublic
    ? null
    : getRegistrationUnavailableReason(event);

  if (unavailableReason) {
    return (
      <main className="flex min-h-screen flex-col">
        {deletedBanner}
        <div className="flex flex-1 flex-col items-center justify-center p-4">
          <Card className="w-full max-w-sm">
            <CardHeader>
              {/* Szkic: bez nazwy wydarzenia (podgląd organizatora omija ten ekran). */}
              <CardTitle>{isDraftEvent(event) ? NEUTRAL_EVENT_TITLE : event.name}</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-muted-foreground">{unavailableReason}</p>
            </CardContent>
          </Card>
        </div>
      </main>
    );
  }

  const programVisible = isProgramVisible(event);
  // Zawsze service_role: dostęp jest już ustalony wyżej (published/live albo podgląd właściciela).
  // Publicznych polityk RLS na tych tabelach nie ma — wystawiały kolumny z tokenami.
  const [sections, sessions, speakers, eventSections, ticketTypesRead, partners, usesTickets, paidTicketsAllowed] =
    await Promise.all([
      getPublicContentSections(event.id),
      // Program i partnerzy ukryci do premiery etapu (event-stages.ts) — bez bloków i liczników.
      programVisible ? getPublicSessions(event.id) : Promise.resolve([]),
      programVisible ? getPublicSpeakers(event.id) : Promise.resolve([]),
      getPublicEventSections(event.id),
      // Dostępność z krótkiego cache (wspólny odczyt na kilka sekund); kasa sprawdza pulę świeżo.
      getPublicTicketTypesCached(event.id).then(
        (types) => ({ types, error: null as unknown }),
        (error: unknown) => ({ types: [] as TicketType[], error }),
      ),
      isPartnersVisible(event) ? getPublicPartners(event.id) : Promise.resolve([]),
      getPublicUsesTickets(event.id),
      getPublicOrgFlags(event.organization_id).then((f) => f.ticketsPaid),
    ]);

  // Wydarzenie bez biletów nie potrzebuje listy — chwilowy błąd RPC nie może wywrócić strony.
  // Przy biletach błąd rzuca (ekran „Spróbuj ponownie”), zamiast udawać „brak biletów”.
  if (ticketTypesRead.error && usesTickets) throw ticketTypesRead.error;
  const publicTicketTypes = ticketTypesRead.types;
  const hasTickets = publicTicketTypes.length > 0;
  // Po wydarzeniu z opłatą za nieobecność formularz jest zamknięty (jak w getFormUnavailableReason).
  const registrationClosed = !event.registration_open || (!usesTickets && isFeeEventOver(event));
  // Wydarzenie z biletami nie ma darmowej rejestracji, także po zamknięciu sprzedaży.
  const registerHref = usesTickets ? "#register" : buildEventInternalPath(slug, "/register", origin);

  // Układ strony ustawiony przez organizatora (Strona wydarzenia → Sekcje strony): bloki stałe i sekcje dodatkowe.
  const layout = visibleLayout(eventSections);
  // Nadtytuł i nagłówek bloków stałych z okna „Wygląd” (puste = domyślne).
  const builtinText = (type: BuiltinBlockType, eyebrow: string, title: string) => {
    const item = layout.find((i) => i.kind === "builtin" && i.type === type);
    const style = parseSectionStyle(item?.kind === "builtin" ? item.content.style : undefined);
    return { eyebrow: style.eyebrow ?? eyebrow, title: style.title ?? title };
  };
  const blockLinks: Record<BuiltinBlockType, { href: string; label: string } | null> = {
    blok_opis: sections.length > 0 ? { href: "#about", label: "O wydarzeniu" } : null,
    blok_prelegenci: speakers.length > 0 ? { href: "#speakers", label: "Prelegenci" } : null,
    blok_agenda: sessions.length > 0 ? { href: "#agenda", label: "Agenda" } : null,
    blok_partnerzy: partners.length > 0 ? { href: "#partners", label: "Partnerzy" } : null,
    blok_rejestracja: { href: "#register", label: usesTickets ? "Bilety" : "Rejestracja" },
  };
  const navLinks = layout
    .map((item) => {
      if (item.kind === "builtin") {
        const link = blockLinks[item.type];
        const custom = parseSectionStyle(item.content.style).menu_label;
        return link && custom ? { ...link, label: custom } : link;
      }
      const label = parseSectionStyle(item.section.content.style).menu_label;
      return label ? { href: `#${sectionAnchor(item.section.id)}`, label } : null;
    })
    .filter((link): link is { href: string; label: string } => link !== null);

  const showPreviewBanner =
    previewMode && event.status !== "published" && event.status !== "live";

  // Treść nagłówka: na kolorze organizatora (bez banera) albo w karcie pod banerem.
  const heroEvent = event;
  const pageStyle = parsePageStyle(event.page_style);
  function eventHero(tone: "onPrimary" | "card" | "light") {
    const onPrimary = tone === "onPrimary";
    const titleParts = splitAccent(heroEvent.name, pageStyle.hero_accent);
    const muted = onPrimary ? "text-primary-foreground/85" : "text-muted-foreground";
    const showStats = speakers.length >= 3 || sessions.length >= 3;
    return (
      <div className="flex flex-col gap-5">
        {/* W podglądzie organizatora miejsce na logo jest zawsze (ukryte bez logo), żeby podgląd
            Brandingu w panelu mógł pokazać wybrane, jeszcze niewgrane logo. */}
        {(heroEvent.logo_url || previewMode) && (
          <span
            data-brand-logo-wrap
            hidden={!heroEvent.logo_url}
            className={cn(
              "w-fit rounded-lg",
              onPrimary && "bg-white px-3 py-2 shadow-sm",
            )}
          >
            <img
              data-brand-logo
              src={heroEvent.logo_url ?? undefined}
              alt={`Logo ${heroEvent.name}`}
              className="h-10 w-auto max-w-[180px] object-contain object-left md:h-12"
            />
          </span>
        )}
        <div className="flex flex-col gap-3">
          {pageStyle.hero_badge ? (
            <p
              className={cn(
                "w-fit rounded-full border px-3 py-1 text-xs font-semibold uppercase tracking-[0.14em]",
                onPrimary ? "border-primary-foreground/40 text-primary-foreground" : "border-primary/30 bg-primary/5 text-primary",
              )}
            >
              {pageStyle.hero_badge}
            </p>
          ) : (
            <p
              className={cn(
                "text-xs font-semibold uppercase tracking-[0.18em]",
                onPrimary ? "text-primary-foreground/80" : "text-primary",
              )}
            >
              {heroEvent.event_type ?? "Wydarzenie"}
            </p>
          )}
          <h1
            className={cn(
              "text-balance font-bold leading-[1.1] tracking-tight",
              tone === "card" ? "text-3xl md:text-4xl" : "text-4xl sm:text-5xl md:text-6xl",
              tone === "light" && "lg:text-7xl",
            )}
          >
            {titleParts.map((part, i) =>
              part.accent ? (
                <em key={i} className={onPrimary ? "italic" : "accent-word"}>
                  {part.text}
                </em>
              ) : (
                <Fragment key={i}>{part.text}</Fragment>
              ),
            )}
          </h1>
          {(heroEvent.starts_at || heroEvent.location) && (
            <ul className={cn("flex flex-col gap-1.5 text-base sm:flex-row sm:flex-wrap sm:gap-x-5", muted)}>
              {heroEvent.starts_at && (
                <li className="inline-flex items-center gap-2">
                  <Calendar className="size-[18px] shrink-0" aria-hidden="true" />
                  {formatDateTimeRange(heroEvent.starts_at, heroEvent.ends_at, heroEvent.timezone)}
                </li>
              )}
              {heroEvent.location && (
                <li className="inline-flex items-center gap-2">
                  <MapPin className="size-[18px] shrink-0" aria-hidden="true" />
                  {heroEvent.location}
                </li>
              )}
            </ul>
          )}
        </div>

        <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
          <div className="flex gap-3">
            {registrationClosed ? (
              <Button
                size="lg"
                disabled
                className={cn("flex-1 sm:flex-none", onPrimary && "bg-white/90 text-foreground")}
              >
                Rejestracja zamknięta
              </Button>
            ) : (
              <Button
                asChild
                size="lg"
                className={cn(
                  "flex-1 sm:flex-none",
                  onPrimary && "bg-white text-foreground shadow-sm hover:bg-white/90",
                )}
              >
                <Link href={registerHref}>{usesTickets ? "Bilety →" : "Zarejestruj się →"}</Link>
              </Button>
            )}
            {sessions.length > 0 && (
              <Button
                asChild
                size="lg"
                variant="outline"
                className={cn(
                  "flex-1 sm:flex-none",
                  onPrimary &&
                    "border-primary-foreground/40 bg-transparent text-primary-foreground hover:bg-primary-foreground/10 hover:text-primary-foreground",
                )}
              >
                <a href="#agenda">Zobacz agendę</a>
              </Button>
            )}
          </div>

          {/* Statystyki tylko dla liczb >= 3 (małe liczby działają antymarketingowo). */}
          {showStats && (
            <div className={cn("flex flex-wrap items-baseline gap-x-3 gap-y-1 sm:ml-auto", muted)}>
              {speakers.length >= 3 && (
                <span className="flex items-baseline gap-1.5">
                  <span className={cn("text-xl font-semibold", onPrimary ? "text-primary-foreground" : "text-foreground")}>
                    {speakers.length}
                  </span>
                  <span className="text-sm">
                    {pluralizePl(speakers.length, ["prelegent", "prelegenci", "prelegentów"])}
                  </span>
                </span>
              )}
              {speakers.length >= 3 && sessions.length >= 3 && <span aria-hidden="true">·</span>}
              {sessions.length >= 3 && (
                <span className="flex items-baseline gap-1.5">
                  <span className={cn("text-xl font-semibold", onPrimary ? "text-primary-foreground" : "text-foreground")}>
                    {sessions.length}
                  </span>
                  <span className="text-sm">{pluralizePl(sessions.length, ["sesja", "sesje", "sesji"])}</span>
                </span>
              )}
            </div>
          )}
        </div>
        {heroEvent.external_site_url && (
          <a
            href={heroEvent.external_site_url}
            target="_blank"
            rel="noopener"
            className={cn(
              "inline-flex w-fit items-center gap-1.5 text-sm font-medium underline-offset-4 hover:underline",
              onPrimary ? "text-primary-foreground/90" : "text-primary",
            )}
          >
            <ExternalLink className="size-4" aria-hidden="true" />
            Oficjalna strona wydarzenia: {displaySiteUrl(heroEvent.external_site_url)}
          </a>
        )}
        {!previewMode && (
          <ReturnAccessLink
            slug={slug}
            origin={origin}
            className={cn(
              "w-fit justify-start",
              onPrimary && "text-primary-foreground/85 hover:text-primary-foreground",
            )}
          />
        )}
      </div>
    );
  }

  const ticketCards = (
    <>
                {publicTicketTypes.map((tt) => {
                  const soldOut = isTicketTypeSoldOut(tt);
                  const sellable = isTicketTypeSellable(tt, paidTicketsAllowed);
                  const avail = availableQuantity(tt);
                  return (
                    <div
                      key={tt.id}
                      data-slot="ticket-card"
                      className={`flex flex-col rounded-2xl border bg-background p-6 shadow-sm ${
                        soldOut || !sellable ? "opacity-60" : ""
                      }`}
                    >
                      <div className="mb-1 text-lg font-semibold">{tt.name}</div>
                      {tt.description && (
                        <p className="mb-3 text-sm text-muted-foreground">
                          {tt.description}
                        </p>
                      )}
                      <div className="mb-4 mt-auto pt-2 text-3xl font-bold tracking-tight">
                        {formatPrice(tt.price)}
                      </div>
                      {sellable && avail !== null && !soldOut && avail <= 10 && (
                        <p className="mb-2 text-xs font-medium text-amber-700 dark:text-amber-400">
                          {formatLastSeats(avail)}
                        </p>
                      )}
                      {!sellable ? (
                        <Button disabled className="w-full">
                          Niedostępny
                        </Button>
                      ) : soldOut ? (
                        <Button disabled className="w-full">
                          Wyprzedany
                        </Button>
                      ) : (
                        <Button asChild className="w-full">
                          <Link href={buildEventInternalPath(slug, `/checkout?ticket=${tt.id}`, origin)}>
                            {tt.price === 0 ? "Zarejestruj się bezpłatnie" : "Kup bilet"}
                          </Link>
                        </Button>
                      )}
                    </div>
                  );
                })}
    </>
  );

  // Tekst obok rejestracji (Strona wydarzenia → Rejestracja i bilety → „Tekst obok”).
  const registerItem = layout.find((i) => i.kind === "builtin" && i.type === "blok_rejestracja");
  const registerIntro = parseRegisterIntro(registerItem?.kind === "builtin" ? registerItem.content.intro : undefined);
  const registerIntroHtml = registerIntro ? await renderMarkdown(registerIntro.body) : "";
  const registerEyebrow = builtinText("blok_rejestracja", "", "").eyebrow || undefined;
  const registerSide = registerIntro ? (
    registrationClosed || (usesTickets && !hasTickets) ? (
      <div data-ev-card="" className="flex flex-col gap-2 rounded-2xl border bg-background p-6 shadow-sm">
        <p className="text-muted-foreground">
          {registrationClosed ? "Rejestracja na to wydarzenie jest obecnie zamknięta." : "Sprzedaż biletów jest zamknięta."}
        </p>
        {!previewMode && <ReturnAccessLink slug={slug} origin={origin} className="w-fit justify-start" />}
      </div>
    ) : hasTickets ? (
      <div className="flex flex-col gap-4">
        <div className="grid gap-4">{ticketCards}</div>
        {!previewMode && <ReturnAccessLink slug={slug} origin={origin} className="w-fit justify-start" />}
      </div>
    ) : (
      <div className="flex flex-col gap-3">
        <RegisterForm
          event={toRegisterFormEvent(event)}
          interestOptions={event.interest_options ?? DEFAULT_INTEREST_OPTIONS}
          title={registerIntro.form_title ?? "Zarejestruj się"}
        />
        {!previewMode && <ReturnAccessLink slug={slug} origin={origin} className="w-fit justify-start" />}
      </div>
    )
  ) : null;

  const blocks: Record<BuiltinBlockType, React.ReactNode> = {
    blok_opis: (
    <>
        {sections.length > 0 && (
          <section id="about" className="scroll-mt-16 mx-auto w-full max-w-5xl px-4 py-14 md:py-20">
            <ContentSections sections={sections} />
          </section>
        )}
    </>
    ),
    blok_prelegenci: (
    <>
        {speakers.length > 0 && (
          <section id="speakers" className="scroll-mt-16 bg-muted/50">
            <div className="mx-auto flex w-full max-w-5xl flex-col gap-8 px-4 py-14 md:py-20">
              <SectionHeading {...builtinText("blok_prelegenci", "Kto wystąpi", "Prelegenci")} />
              <SpeakerList speakers={speakers} />
            </div>
          </section>
        )}
    </>
    ),
    blok_agenda: (
    <>
        {sessions.length > 0 && (
          <section id="agenda" className="scroll-mt-16 mx-auto flex w-full max-w-5xl flex-col gap-8 px-4 py-14 md:py-20">
            <SectionHeading {...builtinText("blok_agenda", "Program", "Agenda")} />
            <AgendaSessionList
              slug={slug}
              sessions={sessions}
              isLive={event.status === "live"}
              timezone={event.timezone}
              readOnly
            />
          </section>
        )}
    </>
    ),
    blok_partnerzy: (
    <>
        {partners.length > 0 && (
          <section id="partners" className="scroll-mt-16 bg-muted/50">
            <div className="mx-auto flex w-full max-w-5xl flex-col gap-8 px-4 py-14 md:py-20">
              <SectionHeading {...builtinText("blok_partnerzy", "Dzięki nim", "Partnerzy")} />
              <PartnerGrid
                partners={partners}
                hrefFor={(id) => buildEventInternalPath(slug, `/partners/${id}`, origin)}
              />
            </div>
          </section>
        )}
    </>
    ),
    blok_rejestracja: (
    <>
        {registerIntro ? (
          <div id="register" className="scroll-mt-16 bg-secondary" data-register-intro="">
            <div className="mx-auto grid w-full max-w-6xl items-start gap-10 px-4 py-14 md:py-20 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] lg:gap-14">
              <div className="flex flex-col gap-5 lg:sticky lg:top-24">
                <SectionTitle
                  heading={registerIntro.heading}
                  eyebrow={registerEyebrow}
                  className="text-2xl font-bold tracking-tight md:text-3xl"
                />
                <div
                  className="event-markdown prose prose-neutral dark:prose-invert max-w-none"
                  dangerouslySetInnerHTML={{ __html: registerIntroHtml }}
                />
              </div>
              {registerSide}
            </div>
          </div>
        ) : registrationClosed ? (
          <div id="register" className="scroll-mt-16 bg-secondary">
            <div className="mx-auto flex w-full max-w-5xl flex-col items-center gap-3 px-4 py-14 text-center md:py-20">
              <h2 className="text-2xl font-bold">{usesTickets ? "Bilety" : "Rejestracja"}</h2>
              <p className="text-muted-foreground">
                Rejestracja na to wydarzenie jest obecnie zamknięta.
              </p>
              {!previewMode && <ReturnAccessLink slug={slug} origin={origin} />}
            </div>
          </div>
        ) : hasTickets ? (
          <div id="register" className="scroll-mt-16 bg-secondary">
            <div className="mx-auto w-full max-w-5xl px-4 py-14 md:py-20">
              <SectionHeading {...builtinText("blok_rejestracja", "Dołącz", "Bilety")} align="center" className="mb-8" />
              <div className="mx-auto grid max-w-3xl gap-4 sm:grid-cols-2">
                {ticketCards}
              </div>
              {!previewMode && (
                <div className="mt-4 flex justify-center">
                  <ReturnAccessLink slug={slug} origin={origin} />
                </div>
              )}
            </div>
          </div>
        ) : usesTickets ? (
          <div id="register" className="scroll-mt-16 bg-secondary">
            <div className="mx-auto flex w-full max-w-5xl flex-col items-center gap-3 px-4 py-14 text-center md:py-20">
              <h2 className="text-2xl font-bold">Bilety</h2>
              <p className="text-muted-foreground">Sprzedaż biletów jest zamknięta.</p>
              {!previewMode && <ReturnAccessLink slug={slug} origin={origin} />}
            </div>
          </div>
        ) : (
          <div id="register" className="scroll-mt-16 bg-secondary">
            <div className="mx-auto flex w-full max-w-5xl flex-col items-center gap-3 px-4 py-14 text-center md:py-20">
              <h2 className="text-2xl font-bold">Dołącz do nas!</h2>
              <p className="text-muted-foreground">
                Miejsca są ograniczone. Zarezerwuj swoje już teraz.
              </p>
              <Button asChild size="lg" className="w-full sm:w-auto">
                <Link href={buildEventInternalPath(slug, "/register", origin)}>Zarejestruj się</Link>
              </Button>
              {!previewMode && <ReturnAccessLink slug={slug} origin={origin} />}
            </div>
          </div>
        )}
    </>
    ),
  };

  return (
    <main className="flex flex-col">
      {deletedBanner}
      {showPreviewBanner && (
        <div className="bg-amber-500 px-4 py-2 text-center text-sm font-medium text-white">
          Podgląd: wydarzenie nie jest jeszcze opublikowane. Widzisz je jako
          organizator; uczestnicy jeszcze go nie widzą.
        </div>
      )}
      {/* Nagłówek wydarzenia. Bez banera: pełny blok w kolorze organizatora z nazwą, datą
          i przyciskami (nazwa tylko raz). Z banerem: zdjęcie i karta nachodząca na jego krawędź,
          bo na banerze organizatora często jest już tekst. */}
      {pageStyle.hero === "jasny" ? (
        <section className="relative overflow-hidden bg-gradient-to-b from-primary/[0.06] to-background">
          <div
            className={cn(
              "relative mx-auto grid w-full max-w-6xl items-center gap-10 px-4 pt-12 pb-14 md:pt-20 md:pb-20",
              bannerLayout && "lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]",
            )}
          >
            {eventHero("light")}
            {bannerLayout && (
              <img
                data-brand-banner
                src={event.banner_url ?? undefined}
                alt=""
                className="aspect-[4/3] w-full rounded-3xl object-cover shadow-xl lg:aspect-square"
              />
            )}
          </div>
        </section>
      ) : bannerLayout ? (
        <>
          <img
            data-brand-banner
            src={event.banner_url ?? undefined}
            alt=""
            className="w-full aspect-[2/1] lg:max-h-[480px] lg:aspect-auto 2xl:max-h-[600px] object-cover object-top"
          />
          <div className="relative z-10 mx-auto -mt-10 w-full max-w-4xl px-4 md:-mt-20">
            <div className="rounded-2xl border bg-background p-5 shadow-lg md:p-8">
              {eventHero("card")}
            </div>
          </div>
        </>
      ) : (
        <section className="relative overflow-hidden bg-primary text-primary-foreground">
          <HeroBackdrop />
          <div className="relative mx-auto w-full max-w-5xl px-4 pt-14 pb-16 md:pt-24 md:pb-24">
            {eventHero("onPrimary")}
          </div>
        </section>
      )}

      {navLinks.length > 0 && (
        <nav
          aria-label="Sekcje strony"
          className={cn(
            "sticky top-0 z-20 border-b bg-background/90 backdrop-blur supports-[backdrop-filter]:bg-background/75",
            bannerLayout && pageStyle.hero !== "jasny" && "mt-8",
          )}
        >
          <div className="mx-auto flex w-full max-w-5xl gap-1 overflow-x-auto px-4 py-2 text-sm [scrollbar-width:none] sm:justify-center">
            {navLinks.map((link) => (
              <a
                key={link.href}
                href={link.href}
                className="shrink-0 rounded-full px-3 py-1.5 font-medium text-foreground/75 transition-colors hover:bg-muted hover:text-foreground"
              >
                {link.label}
              </a>
            ))}
          </div>
        </nav>
      )}

      {layout.map((item) =>
        item.kind === "builtin" ? (
          isDefaultSectionStyle(parseSectionStyle(item.content.style)) ? (
            <Fragment key={item.key}>{blocks[item.type]}</Fragment>
          ) : (
            <SectionFrame
              key={item.key}
              sectionId={item.key}
              anchor={false}
              style={parseSectionStyle(item.content.style)}
              primaryColor={event.primary_color}
            >
              {blocks[item.type]}
            </SectionFrame>
          )
        ) : (
          <SectionFrame
            key={item.key}
            sectionId={item.section.id}
            style={parseSectionStyle(item.section.content.style)}
            primaryColor={event.primary_color}
          >
            <EventSectionBlock section={item.section} event={{ startsAt: event.starts_at, endsAt: event.ends_at }} />
          </SectionFrame>
        ),
      )}
    </main>
  );
}

/** Ten sam host (z portem) albo wariant www/bez www — przekierowanie wróciłoby na tę stronę. */
function sameHost(url: string, origin: string): boolean {
  try {
    const target = new URL(url);
    const current = new URL(origin);
    if (target.port !== current.port) return false;
    const variants = hostVariants(current.hostname);
    return hostVariants(target.hostname).some((h) => variants.includes(h));
  } catch {
    return false;
  }
}

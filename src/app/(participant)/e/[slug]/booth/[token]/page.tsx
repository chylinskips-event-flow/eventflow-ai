import Link from "next/link";
import { headers } from "next/headers";
import { getEventBySlugForRegistration } from "@/lib/events";
import { getCurrentAttendee } from "@/lib/attendee-session";
import { getOrigin } from "@/lib/request-origin";
import { buildEventInternalPath } from "@/lib/event-url";
import { getPartnerByTokenAndEventSlug } from "@/lib/partners";
import { createAdminClient } from "@/lib/supabase/admin";
import { ScanLine } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { getActiveConsent, getPartnerQuestions, isPartnerLeadsEnabled } from "@/lib/partner-leads";
import { leadCardState } from "@/lib/partner-leads-core";
import { alreadyVisitedPointsLabel } from "@/lib/booth-visit";
import { getCurrentBoothQuest } from "@/lib/booth-quest";
import { throwIfDbError } from "@/lib/db-errors";
import { BoothClient, type BoothQuestForClient } from "./booth-client";
import { BoothResult } from "./booth-result";
import { PartnerLeadCard } from "./partner-lead-card";
import { ReturnAccessLink } from "../../return-access-link";

const COOLDOWN_MS = 10 * 60 * 1000;

function Notice({ href, message, footer }: { href: string; message: string; footer?: React.ReactNode }) {
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-col gap-6 p-4">
      <Card>
        <CardContent className="flex flex-col items-center gap-4 py-10 text-center">
          <span className="flex size-14 items-center justify-center rounded-2xl bg-primary/10 text-primary">
            <ScanLine className="size-7" aria-hidden="true" />
          </span>
          <p className="max-w-sm text-muted-foreground">{message}</p>
          <Button asChild>
            <Link href={href}>Wróć do wydarzenia</Link>
          </Button>
          {footer}
        </CardContent>
      </Card>
    </main>
  );
}

export default async function BoothPage({
  params,
}: {
  params: Promise<{ slug: string; token: string }>;
}) {
  const { slug, token } = await params;
  const origin = getOrigin(await headers());
  const eventRoot = buildEventInternalPath(slug, "", origin) || "/";

  const event = await getEventBySlugForRegistration(slug);
  if (!event) {
    return <Notice href={eventRoot} message="Nie znaleziono wydarzenia." />;
  }

  const attendee = await getCurrentAttendee(slug);
  if (!attendee) {
    return (
      <Notice
        href={eventRoot}
        message="Aby zarejestrować odwiedziny, wejdź najpierw przez swój link wejściowy."
        footer={<ReturnAccessLink slug={slug} origin={origin} />}
      />
    );
  }

  const partner = await getPartnerByTokenAndEventSlug(token, slug);
  if (!partner) {
    return <Notice href={eventRoot} message="Nie znaleziono stoiska." />;
  }

  // #10 Faza B: osobna zgoda na przekazanie danych partnerowi — zawsze przy włączonej fladze;
  // z pytaniami, gdy partner ma zaakceptowane, inaczej sama zgoda na kontakt.
  const leadsV2 = isPartnerLeadsEnabled();
  let leadCard: React.ReactNode = null;
  if (leadsV2) {
    const [questions, consent] = await Promise.all([
      getPartnerQuestions(partner.id, { approvedOnly: true }),
      getActiveConsent(partner.id, attendee.id),
    ]);
    const card = leadCardState({
      enabled: leadsV2,
      questions,
      activeConsentId: consent?.id ?? null,
      partnerName: partner.name,
      eventName: event.name,
    });
    if (card) {
      leadCard = (
        <PartnerLeadCard
          slug={slug}
          partnerToken={token}
          partnerName={partner.name}
          questions={card.questions}
          consentText={card.consent.text}
          consentVersion={card.consent.version}
          activeConsentId={card.activeConsentId}
        />
      );
    }
  }

  // Gdy gamification wyłączona — brak questa, BoothClient obsługuje prosty check-in
  if (!event.gamification_enabled) {
    return (
      <>
        <BoothClient
          slug={slug}
          partnerToken={token}
          partner={partner}
          quest={null}
          initialAttemptsUsed={0}
          legacyLeadConsent={!leadsV2}
          eventName={event.name}
          bannerSrc={event.banner_url}
          backHref={eventRoot}
        />
        {leadCard}
      </>
    );
  }

  const supabase = createAdminClient();

  // Bieżący quest (pełny config — correct_id / password nie wychodzą do klienta)
  const questRaw = await getCurrentBoothQuest({
    eventId: event.id,
    partnerId: partner.id,
    attendeeId: attendee.id,
    gamificationEnabled: event.gamification_enabled,
  });

  // Sprawdź, czy quest jest już zaliczony
  const questId = questRaw?.id as string | undefined;
  let alreadyCompleted = false;
  let attemptsUsed = 0;
  let completedPoints: number | null = null;
  let completedLevel: string | null = null;

  if (questId) {
    const { data: completion, error: completionError } = await supabase
      .from("quest_completions")
      .select("points_awarded")
      .eq("quest_id", questId)
      .eq("attendee_id", attendee.id)
      .maybeSingle();
    // Błąd odczytu → ekran „Spróbuj ponownie”, a nie quiz od nowa mimo zaliczonego stoiska.
    throwIfDbError("booth quest completion", completionError);

    if (completion) {
      alreadyCompleted = true;
      completedPoints = (completion as { points_awarded: number | null }).points_awarded;
      completedLevel = attendee.level;
    } else {
      const { data: attemptsRow, error: attemptsError } = await supabase
        .from("quiz_attempts")
        .select("attempts, last_attempt_at")
        .eq("quest_id", questId)
        .eq("attendee_id", attendee.id)
        .maybeSingle();
      throwIfDbError("booth quiz attempts", attemptsError);

      attemptsUsed = (attemptsRow as { attempts: number } | null)?.attempts ?? 0;

      // Cooldown sprawdzony server-side — jeśli aktywny, BoothClient pokazuje błąd po submit
      // (action też to sprawdza). Nie przekazujemy cooldown state do klienta osobno;
      // klient może próbować submit i dostanie error z akcji z minutami.
    }
  }

  // Ekran "już zaliczone" — renderowany bez klienta
  if (alreadyCompleted) {
    return (
      <>
        <main className="mx-auto flex w-full max-w-2xl flex-col gap-5 p-4">
          <BoothResult
            muted
            title="Stoisko już odwiedzone"
            /* Punkty z wcześniejszej wizyty — bez plusa, żeby nie sugerować nowych. */
            points={
              alreadyVisitedPointsLabel(completedPoints) ? (
                <p className="text-lg font-semibold text-primary">{alreadyVisitedPointsLabel(completedPoints)}</p>
              ) : null
            }
            extra={completedLevel ? <p className="text-sm text-muted-foreground">Twój poziom: {completedLevel}</p> : null}
            note={`${partner.name}${partner.booth_location ? ` · stoisko ${partner.booth_location}` : ""}`}
            backHref={eventRoot}
          />
        </main>
        {leadCard}
      </>
    );
  }

  // Zbuduj typ questa dla klienta — correct_id i password są wycinane tutaj
  let questForClient: BoothQuestForClient = null;
  if (questRaw) {
    const type = questRaw.type as string;
    const base = {
      id: questRaw.id as string,
      type: type as BoothQuestForClient extends null ? never : NonNullable<BoothQuestForClient>["type"],
      title: questRaw.title as string,
      points_value: (questRaw.points_value as number) ?? 0,
    };

    if (type === "booth_quiz") {
      const config = questRaw.config as {
        question: string;
        options: { id: string; label: string }[];
        correct_id: string; // stays server-side — never passed to client
      } | null;
      questForClient = {
        ...base,
        type: "booth_quiz",
        question: config?.question ?? "",
        options: config?.options ?? [],
      };
    } else if (type === "booth_password") {
      questForClient = { ...base, type: "booth_password" };
    } else {
      questForClient = { ...base, type: "booth_visit" };
    }
  }

  return (
    <>
      <BoothClient
        slug={slug}
        partnerToken={token}
        partner={partner}
        quest={questForClient}
        initialAttemptsUsed={attemptsUsed}
        legacyLeadConsent={!leadsV2}
        eventName={event.name}
        bannerSrc={event.banner_url}
        backHref={eventRoot}
      />
      {leadCard}
    </>
  );
}

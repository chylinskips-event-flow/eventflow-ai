import { DoorOpen } from "lucide-react";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { getOwnEvent } from "@/lib/events";
import { getEventAccessLevels } from "@/lib/access-levels";
import { buildEventApexUrl } from "@/lib/event-url";
import { getOrigin } from "@/lib/request-origin";
import { PageShell } from "@/components/page-shell";
import { AccessLevelsAdmin } from "./access-admin";

export default async function AccessLevelsPage({ params }: { params: Promise<{ eventId: string }> }) {
  const { eventId } = await params;
  const [event, levels, origin] = await Promise.all([
    getOwnEvent(eventId),
    getEventAccessLevels(eventId),
    headers().then(getOrigin),
  ]);
  if (!event) notFound();

  return (
    <PageShell
      icon={DoorOpen}
      title="Wejścia"
      description="Dodatkowe wejścia w tym samym wydarzeniu, np. bankiet. Wejście główne obsługuje Recepcja. Uczestnik ma jeden kod QR, a obsługa każdego wejścia sprawdza, czy ma dostęp."
    >
      <AccessLevelsAdmin
        eventId={eventId}
        levels={levels}
        staffBaseUrl={`${buildEventApexUrl(event.slug, origin)}/wejscie`}
      />
    </PageShell>
  );
}

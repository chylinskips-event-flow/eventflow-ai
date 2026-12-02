import Link from "next/link";
import { DoorOpen, Download, QrCode } from "lucide-react";
import { notFound } from "next/navigation";
import { buttonVariants } from "@/components/ui/button";
import { getOwnEvent } from "@/lib/events";
import { getEventAccessLevel, getGrantCandidates } from "@/lib/access-levels";
import { PageShell } from "@/components/page-shell";
import { GrantManager } from "./grant-manager";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function AccessLevelPage({
  params,
}: {
  params: Promise<{ eventId: string; levelId: string }>;
}) {
  const { eventId, levelId } = await params;
  if (!UUID.test(levelId)) notFound();
  const event = await getOwnEvent(eventId);
  if (!event) notFound();
  const level = await getEventAccessLevel(eventId, levelId);
  if (!level) notFound();
  const candidates = await getGrantCandidates(level);

  return (
    <PageShell
      back={{ href: `/admin/events/${eventId}/access`, label: "Wejścia" }}
      icon={DoorOpen}
      title={level.name}
      actions={
        <>
          <Link href={`/admin/events/${eventId}/access/${level.id}/skanuj`} className={buttonVariants()}>
            <QrCode className="size-4" />
            Wpuszczaj
          </Link>
          <a href={`/admin/events/${eventId}/access/${level.id}/lista.csv`} className={buttonVariants({ variant: "outline" })}>
            <Download className="size-4" />
            Lista CSV
          </a>
        </>
      }
      description="Zaznacz zatwierdzonych uczestników, którzy mogą wejść. Odebranie dostępu zwalnia miejsce."
    >
      <GrantManager eventId={eventId} levelId={level.id} capacity={level.capacity} candidates={candidates} />
    </PageShell>
  );
}

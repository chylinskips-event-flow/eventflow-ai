import { notFound } from "next/navigation";
import { Mic } from "lucide-react";
import { PageShell } from "@/components/page-shell";
import { getOwnEvent } from "@/lib/events";
import { getEventSpeakers } from "@/lib/speakers";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { SpeakerFormDialog } from "./speaker-form-dialog";
import { SpeakerCard } from "./speaker-card";

export default async function EventSpeakersPage({
  params,
}: {
  params: Promise<{ eventId: string }>;
}) {
  const { eventId } = await params;
  const event = await getOwnEvent(eventId);

  if (!event) {
    notFound();
  }

  const speakers = await getEventSpeakers(eventId);

  return (
    <PageShell
      icon={Mic}
      title="Prelegenci"
      description="Osoby występujące na wydarzeniu — pojawią się na stronie i w agendzie."
      actions={
        <SpeakerFormDialog
          eventId={eventId}
          trigger={<Button>Dodaj prelegenta</Button>}
        />
      }
    >

      {speakers.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-2 py-12 text-center">
            <p className="text-muted-foreground">
              Nie masz jeszcze żadnych prelegentów.
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="flex flex-col gap-2">
          {speakers.map((speaker) => (
            <SpeakerCard key={speaker.id} eventId={eventId} speaker={speaker} />
          ))}
        </div>
      )}
    </PageShell>
  );
}

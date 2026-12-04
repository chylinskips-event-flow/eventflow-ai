import { notFound } from "next/navigation";
import { Sparkles } from "lucide-react";
import { getOwnEvent } from "@/lib/events";
import { featureGate } from "@/lib/entitlements";
import { assistantConfigured } from "@/lib/ai-assistant";
import { PageShell } from "@/components/page-shell";
import { UpgradeNotice } from "@/components/upgrade-notice";
import { AssistantChat } from "./assistant-chat";

/** Asystent AI: czat znający dane wydarzenia. Odpowiada i pisze teksty, niczego nie zmienia. */
export default async function AssistantPage({ params }: { params: Promise<{ eventId: string }> }) {
  const { eventId } = await params;
  const event = await getOwnEvent(eventId);
  if (!event) notFound();

  const gate = await featureGate(event.organization_id, "ai_support");

  return (
    <PageShell
      icon={Sparkles}
      title="Asystent AI"
      description="Zapytaj o to wydarzenie albo o to, jak coś zrobić w Eventro. Asystent napisze też opis, mail, post czy pytania do ankiety."
    >
      {!gate.ok ? (
        <UpgradeNotice message={gate.message} />
      ) : !assistantConfigured() ? (
        <p role="status" className="rounded-xl border border-dashed bg-muted/40 p-4 text-sm text-muted-foreground">
          Asystent AI nie jest jeszcze włączony. Spróbuj później.
        </p>
      ) : (
        <AssistantChat eventId={event.id} />
      )}
    </PageShell>
  );
}

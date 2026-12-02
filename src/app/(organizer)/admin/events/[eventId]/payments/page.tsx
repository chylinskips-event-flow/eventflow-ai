import { notFound } from "next/navigation";
import { PageShell } from "@/components/page-shell";
import { getOwnEvent } from "@/lib/events";
import { getPaymentConfigMasked } from "./actions";
import { PaymentsForm } from "./payments-form";
import { AlertTriangle, CreditCard } from "lucide-react";
import { featureGate } from "@/lib/entitlements";
import { FeatureLockedPage } from "@/components/upgrade-notice";

export default async function PaymentsPage({
  params,
}: {
  params: Promise<{ eventId: string }>;
}) {
  const { eventId } = await params;
  const event = await getOwnEvent(eventId);
  if (!event) notFound();

  const gate = await featureGate(event.organization_id, "tickets_paid");
  if (!gate.ok) return <FeatureLockedPage title="Płatności" message={gate.message} />;

  const existing = await getPaymentConfigMasked(eventId);

  return (
    <PageShell
      icon={CreditCard}
      title="Płatności"
      description="Konfiguracja bramki płatniczej Przelewy24 dla tego konta organizatora."
    >

      <div className="flex items-start gap-3 rounded-lg border bg-amber-50 p-4 text-sm dark:bg-amber-950/20">
        <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600" />
        <div className="space-y-1">
          <p className="font-medium text-amber-800 dark:text-amber-300">
            Testuj wyłącznie w sandboxie
          </p>
          <p className="text-amber-700 dark:text-amber-400">
            Klucze produkcyjne wpisz dopiero po pełnych testach w sandboxie P24.
            Regulamin i polityka zwrotów wymagają aktualizacji prawnej przed uruchomieniem płatności.
          </p>
        </div>
      </div>

      <PaymentsForm eventId={eventId} existing={existing} />
    </PageShell>
  );
}

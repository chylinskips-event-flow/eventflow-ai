import Link from "next/link";
import { notFound } from "next/navigation";
import { AlertTriangle, CreditCard, FlaskConical, PlugZap, ShoppingBag } from "lucide-react";
import { PageShell } from "@/components/page-shell";
import { Button } from "@/components/ui/button";
import { getOwnEvent } from "@/lib/events";
import { createAdminClient } from "@/lib/supabase/admin";
import { featureGate } from "@/lib/entitlements";
import { FeatureLockedPage } from "@/components/upgrade-notice";
import { pluralizePl } from "@/lib/format";
import { cn } from "@/lib/utils";
import { getPaymentConfigMasked } from "./actions";
import { PaymentsForm } from "./payments-form";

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

  const [existing, { data: paidTickets }] = await Promise.all([
    getPaymentConfigMasked(eventId),
    createAdminClient().from("ticket_types").select("id, price").eq("event_id", eventId).eq("enabled", true).gt("price", 0),
  ]);
  const paidCount = (paidTickets ?? []).filter((t) => (t.price as number) > 0).length;
  const live = !!existing?.enabled;

  const status = [
    {
      icon: PlugZap,
      label: "Przelewy24",
      value: existing ? "Połączone" : "Brak konfiguracji",
      tone: existing ? "ok" : "muted",
    },
    {
      icon: FlaskConical,
      label: "Tryb",
      value: existing ? (existing.sandbox ? "Sandbox" : "Produkcja") : "—",
      tone: existing ? (existing.sandbox ? "warn" : "ok") : "muted",
    },
    {
      icon: CreditCard,
      label: "Płatności",
      value: live ? "Włączone" : "Wyłączone",
      tone: live ? "ok" : "muted",
    },
  ] as const;

  return (
    <PageShell
      icon={CreditCard}
      title="Płatności"
      description="Bramka Przelewy24 dla płatnych biletów. Konfiguracja dotyczy całej organizacji, czyli wszystkich jej wydarzeń."
    >
      <div className="grid grid-cols-3 gap-2 sm:gap-3">
        {status.map(({ icon: Icon, label, value, tone }) => (
          <div key={label} className="flex items-center gap-3 rounded-2xl border bg-card p-3 shadow-xs sm:p-4">
            <span
              className={cn(
                "hidden size-10 shrink-0 items-center justify-center rounded-xl sm:flex",
                tone === "ok" && "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300",
                tone === "warn" && "bg-amber-100 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300",
                tone === "muted" && "bg-muted text-muted-foreground",
              )}
              aria-hidden="true"
            >
              <Icon className="size-5" />
            </span>
            <div className="min-w-0">
              <p className="text-xs text-muted-foreground">{label}</p>
              <p className="text-sm font-semibold leading-tight sm:text-base">{value}</p>
            </div>
          </div>
        ))}
      </div>

      {paidCount > 0 && !live && (
        <div
          role="note"
          className="flex flex-wrap items-start gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200"
        >
          <ShoppingBag className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <p className="min-w-0 flex-1 basis-56">
            {`To wydarzenie ma ${paidCount} ${pluralizePl(paidCount, ["płatny rodzaj biletu", "płatne rodzaje biletów", "płatnych rodzajów biletów"])}, ale płatności są wyłączone, więc kupujący nie zapłacą za nie online.`}
          </p>
          <Button asChild size="sm" variant="outline" className="shrink-0 bg-card max-sm:ml-7">
            <Link href={`/admin/events/${eventId}/tickets`}>Bilety</Link>
          </Button>
        </div>
      )}

      <div className="flex items-start gap-3 rounded-2xl border bg-card p-4 text-sm">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-amber-100 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300" aria-hidden="true">
          <AlertTriangle className="size-4" />
        </span>
        <div className="flex flex-col gap-1">
          <p className="font-medium">Testuj wyłącznie w sandboxie</p>
          <p className="text-muted-foreground">
            Klucze produkcyjne wpisz dopiero po pełnych testach w sandboxie P24.
            Regulamin i polityka zwrotów wymagają aktualizacji prawnej przed uruchomieniem płatności.
          </p>
        </div>
      </div>

      <PaymentsForm eventId={eventId} existing={existing} />
    </PageShell>
  );
}

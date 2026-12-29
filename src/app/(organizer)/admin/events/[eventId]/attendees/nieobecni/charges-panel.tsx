"use client";

import { useState, useTransition } from "react";
import { Check, Download, FileText, UserCheck } from "lucide-react";
import { toast } from "sonner";
import { EmptyList } from "@/components/admin-section";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { CHARGE_REASON_LABEL, type ChargeView } from "@/lib/no-show-charges";
import { CopyButton } from "../../tickets/orders-panel";
import { markFeeInvoiced, markFeeWaived, type FeeMarkState } from "./actions";

const STATE: Record<ChargeView["state"], { label: string; pill: string }> = {
  to_charge: { label: "Do obciążenia", pill: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200" },
  invoiced: {
    label: "Faktura wystawiona",
    pill: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200",
  },
  waived: { label: "Zwolniono z opłaty", pill: "bg-muted text-muted-foreground" },
};

const FILTERS: { key: ChargeView["state"] | "all"; label: string }[] = [
  { key: "all", label: "Wszyscy" },
  { key: "to_charge", label: "Do obciążenia" },
  { key: "invoiced", label: "Faktura wystawiona" },
  { key: "waived", label: "Zwolnieni" },
];

export function ChargesPanel({
  eventId,
  charges,
  acceptedCount,
}: {
  eventId: string;
  charges: ChargeView[];
  /** Ile zapisów ma zaakceptowaną opłatę. */
  acceptedCount: number;
}) {
  const [filter, setFilter] = useState<ChargeView["state"] | "all">("all");

  if (charges.length === 0 && acceptedCount === 0) {
    return (
      <EmptyList
        icon={UserCheck}
        title="Nikt nie zaakceptował opłaty przy zapisie."
        text="Nie można obciążyć osób zapisanych przed włączeniem opłaty, z importu gości, z biletem ani dodanych przez partnerów."
      />
    );
  }
  if (charges.length === 0) {
    return (
      <EmptyList
        icon={UserCheck}
        title="Nikogo nie trzeba obciążać."
        text="Osoby, które zaakceptowały opłatę, przyszły, odwołały rezerwację w terminie albo opłata ich nie obejmuje (zgłoszenie niezatwierdzone, odrzucone lub zatwierdzone po terminie odwołania)."
      />
    );
  }
  const shown = filter === "all" ? charges : charges.filter((c) => c.state === filter);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
        <span className="max-w-prose">
          Eventro nie pobiera opłaty i nie wystawia faktur. Zrób to w swoim programie księgowym, a tutaj oznacz, kogo już
          rozliczono. Eksport pomija osoby zwolnione z opłaty.
        </span>
        <Button asChild size="sm" variant="outline">
          <a href={`/admin/events/${eventId}/attendees/nieobecni.csv`} download>
            <Download className="size-3.5" aria-hidden="true" />
            Eksport CSV
          </a>
        </Button>
      </div>
      <div className="flex flex-wrap gap-1" role="group" aria-label="Filtr listy">
        {FILTERS.map((f) => (
          <button
            key={f.key}
            type="button"
            aria-pressed={f.key === filter}
            onClick={() => setFilter(f.key)}
            className={cn(
              "rounded-full border px-3 py-1 text-xs font-medium whitespace-nowrap transition-colors",
              f.key === filter
                ? "border-primary bg-primary text-primary-foreground"
                : "bg-card text-muted-foreground hover:text-foreground",
            )}
          >
            {f.label}{" "}
            <span className="tabular-nums opacity-80">
              {f.key === "all" ? charges.length : charges.filter((c) => c.state === f.key).length}
            </span>
          </button>
        ))}
      </div>
      {shown.length === 0 ? (
        <EmptyList icon={UserCheck} title="Nikogo w tej kategorii." />
      ) : (
        <ul className="flex flex-col gap-2">
          {shown.map((c) => (
            <ChargeRow key={c.attendeeId} charge={c} eventId={eventId} />
          ))}
        </ul>
      )}
    </div>
  );
}

function ChargeRow({ charge: c, eventId }: { charge: ChargeView; eventId: string }) {
  // Stan z serwera: akcja odświeża stronę (revalidatePath).
  const [isPending, startTransition] = useTransition();
  const run = (action: () => Promise<FeeMarkState>, done: string) =>
    startTransition(async () => {
      const result = await action();
      if (result.ok) toast.success(done);
      else toast.error(result.message);
    });
  const state = STATE[c.state];
  const markedAt = c.state === "invoiced" ? c.invoicedAt : c.state === "waived" ? c.waivedAt : null;

  return (
    <li
      data-slot="card"
      className={cn(
        "flex flex-col gap-2 rounded-2xl border bg-card p-3 text-sm shadow-xs sm:px-4",
        c.state === "waived" && "opacity-75",
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex min-w-0 flex-1 basis-56 flex-col">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="font-medium break-words">{c.name}</span>
            <span className={cn("rounded-full px-2 py-0.5 text-xs", state.pill)}>{state.label}</span>
          </div>
          <span className="break-all text-muted-foreground">{c.email}</span>
          {c.company && <span className="text-xs break-words text-muted-foreground">{c.company}</span>}
          <span className="text-xs text-muted-foreground">
            {CHARGE_REASON_LABEL[c.reason]}
            {c.cancelledAt && ` (${c.cancelledAt})`}
            {markedAt && ` · oznaczono ${markedAt}`}
          </span>
        </div>
        <p className="shrink-0 font-semibold tabular-nums">{c.feeLabel}</p>
      </div>

      <details className="rounded-xl border bg-muted/30 text-xs">
        <summary className="flex cursor-pointer items-center gap-1.5 px-2.5 py-1.5 font-medium">
          <FileText className="size-3.5" aria-hidden="true" />
          {c.invoice ? "Dane do faktury i warunki" : "Warunki (bez danych do faktury)"}
        </summary>
        <div className="flex flex-col gap-2 border-t px-2.5 py-2">
          {c.invoice ? (
            <dl className="grid grid-cols-[7rem_1fr] gap-x-2 gap-y-1">
              <dt className="text-muted-foreground">Nabywca</dt>
              <dd className="flex items-center gap-1">
                <span className="break-words">
                  {c.invoice.name} <span className="text-muted-foreground">({c.invoice.typeLabel})</span>
                </span>
                <CopyButton value={c.invoice.name} label="Kopiuj nazwę nabywcy" />
              </dd>
              {c.invoice.nip && (
                <>
                  <dt className="text-muted-foreground">NIP</dt>
                  <dd className="flex items-center gap-1">
                    <span className="font-mono">{c.invoice.nip}</span>
                    <CopyButton value={c.invoice.nip.replace(/-/g, "")} label="Kopiuj NIP" />
                  </dd>
                </>
              )}
              <dt className="text-muted-foreground">Adres</dt>
              <dd className="flex items-center gap-1">
                <span className="break-words">{c.invoice.addressLines.join(", ")}</span>
                <CopyButton value={c.invoice.addressLines.join("\n")} label="Kopiuj adres" />
              </dd>
              <dt className="text-muted-foreground">E-mail do faktury</dt>
              <dd className="flex items-center gap-1">
                <span className="break-all">{c.invoice.email}</span>
                <CopyButton value={c.invoice.email} label="Kopiuj e-mail do faktury" />
              </dd>
            </dl>
          ) : (
            <p className="text-muted-foreground">Ta osoba nie podała danych do faktury. Poproś o nie e-mailem.</p>
          )}
          {c.termsText && (
            <div className="flex flex-col gap-1 border-t pt-2">
              <p className="text-muted-foreground">
                Treść zaakceptowana przy zapisie{c.acceptedAt && ` (${c.acceptedAt})`}
              </p>
              <p className="whitespace-pre-line">{c.termsText}</p>
            </div>
          )}
        </div>
      </details>

      <div className="flex flex-wrap justify-end gap-2">
        {c.state === "to_charge" && (
          <>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={isPending}
              onClick={() => run(() => markFeeWaived(eventId, c.attendeeId, true), "Zwolniono z opłaty.")}
            >
              Zwolnij z opłaty
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={isPending}
              onClick={() => run(() => markFeeInvoiced(eventId, c.attendeeId, true), "Oznaczono: faktura wystawiona.")}
            >
              <Check className="size-3.5" aria-hidden="true" />
              Faktura wystawiona
            </Button>
          </>
        )}
        {c.state === "waived" && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={isPending}
            onClick={() => run(() => markFeeWaived(eventId, c.attendeeId, false), "Cofnięto zwolnienie z opłaty.")}
          >
            Cofnij zwolnienie
          </Button>
        )}
        {c.state === "invoiced" && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={isPending}
            onClick={() => run(() => markFeeInvoiced(eventId, c.attendeeId, false), "Cofnięto oznaczenie faktury.")}
          >
            Cofnij oznaczenie
          </Button>
        )}
      </div>
    </li>
  );
}

"use client";

import { useState, useTransition } from "react";
import { AlertTriangle, Check, Copy, Download, FileText, Receipt, Search, TicketPercent } from "lucide-react";
import { toast } from "sonner";
import { EmptyList } from "@/components/admin-section";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { setInvoiceIssued } from "./invoice-actions";

/** Stan zamówienia do wyświetlenia: „expired” = oczekujące dłużej niż czas na płatność (porzucony koszyk). */
export type OrderViewStatus = "pending" | "expired" | "paid" | "paid_overbooked" | "failed" | "cancelled" | "refunded";

/** Zamówienie przygotowane na serwerze — bez tokenów płatności, z gotowymi datami i nazwami biletów. */
export type OrderView = {
  id: string;
  buyerName: string;
  buyerEmail: string;
  status: OrderViewStatus;
  total: string;
  free: boolean;
  createdAt: string;
  paidAt: string | null;
  items: { name: string; quantity: number }[];
  code: string | null;
  reference: string;
  /** Prośba o fakturę (dane nabywcy) — null, gdy kupujący nie prosił. */
  invoice: OrderInvoiceView | null;
};

/** Dane do faktury przygotowane na serwerze (NIP już sformatowany, adres w liniach). */
export type OrderInvoiceView = {
  typeLabel: string;
  name: string;
  nip: string | null;
  addressLines: string[];
  email: string;
  /** Data oznaczenia „Faktura wystawiona” (sformatowana) albo null. */
  issuedAt: string | null;
};

/** Do zafakturowania: prośba o fakturę, opłacone (z biletem), jeszcze nieoznaczone. */
function needsInvoice(o: OrderView): boolean {
  return Boolean(o.invoice && !o.invoice.issuedAt && o.status === "paid");
}

const STATUS: Record<OrderViewStatus, { label: string; pill: string; dot: string }> = {
  paid: {
    label: "Opłacone",
    pill: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200",
    dot: "bg-emerald-500",
  },
  paid_overbooked: {
    label: "Bez biletu",
    pill: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-200",
    dot: "bg-red-500",
  },
  pending: {
    label: "Czeka na płatność",
    pill: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200",
    dot: "bg-amber-500",
  },
  expired: { label: "Porzucone", pill: "bg-muted text-muted-foreground", dot: "bg-muted-foreground/50" },
  failed: { label: "Płatność nieudana", pill: "bg-muted text-muted-foreground", dot: "bg-red-400" },
  cancelled: { label: "Anulowane", pill: "bg-muted text-muted-foreground", dot: "bg-muted-foreground/50" },
  refunded: {
    label: "Zwrócone",
    pill: "bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-200",
    dot: "bg-sky-500",
  },
};

const byStatus = (statuses: OrderViewStatus[]) => (o: OrderView) => statuses.includes(o.status);

const FILTERS: { key: string; label: string; match: ((o: OrderView) => boolean) | null }[] = [
  { key: "all", label: "Wszystkie", match: null },
  { key: "paid", label: "Opłacone", match: byStatus(["paid", "paid_overbooked"]) },
  { key: "pending", label: "W toku", match: byStatus(["pending"]) },
  { key: "unpaid", label: "Nieopłacone", match: byStatus(["expired", "failed", "cancelled"]) },
  { key: "refunded", label: "Zwroty", match: byStatus(["refunded"]) },
  { key: "faktury", label: "Do zafakturowania", match: needsInvoice },
];

function normalize(value: string) {
  return value.toLocaleLowerCase("pl-PL").replace(/ł/g, "l").normalize("NFD").replace(/\p{M}/gu, "");
}

function initials(name: string) {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0])
      .join("")
      .toUpperCase() || "?"
  );
}

export function OrdersPanel({
  orders,
  eventId,
  initialFilter = "all",
}: {
  orders: OrderView[];
  eventId: string;
  /** Filtr z adresu (?filtr=faktury — link z maila do organizatora). */
  initialFilter?: string;
}) {
  const [filter, setFilter] = useState(FILTERS.some((f) => f.key === initialFilter) ? initialFilter : "all");
  const [query, setQuery] = useState("");

  if (orders.length === 0) {
    return (
      <EmptyList
        icon={Receipt}
        title="Brak zamówień."
        text="Zamówienia pojawią się tu, gdy ktoś kupi bilet albo zarejestruje się na bezpłatny."
      />
    );
  }

  const active = FILTERS.find((f) => f.key === filter) ?? FILTERS[0];
  const q = normalize(query.trim());
  const inFilter = active.match ? orders.filter(active.match) : orders;
  const shown = q
    ? inFilter.filter((o) =>
        normalize(
          `${o.buyerName} ${o.buyerEmail} ${o.reference} ${o.code ?? ""} ${o.invoice ? `${o.invoice.name} ${o.invoice.nip ?? ""}` : ""}`,
        ).includes(q),
      )
    : inFilter;
  const hasInvoices = orders.some((o) => o.invoice);
  // „Do zafakturowania” tylko tam, gdzie są prośby o fakturę (albo wejście z linku w mailu).
  const filters = FILTERS.filter((f) => f.key !== "faktury" || hasInvoices || initialFilter === "faktury");

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap gap-1" role="group" aria-label="Filtr statusu zamówień">
          {filters.map((f) => {
            const count = f.match ? orders.filter(f.match).length : orders.length;
            const pressed = f.key === filter;
            return (
              <button
                key={f.key}
                type="button"
                aria-pressed={pressed}
                onClick={() => setFilter(f.key)}
                className={cn(
                  "rounded-full border px-3 py-1 text-xs font-medium whitespace-nowrap transition-colors",
                  pressed ? "border-primary bg-primary text-primary-foreground" : "bg-card text-muted-foreground hover:text-foreground",
                )}
              >
                {f.label} <span className="tabular-nums opacity-80">{count}</span>
              </button>
            );
          })}
        </div>
        <div className="relative sm:w-64">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Kupujący, e-mail, NIP lub numer"
            aria-label="Szukaj zamówienia"
            className="pl-9"
          />
        </div>
      </div>

      {hasInvoices && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
          <span>
            Faktury wystawiasz w swoim programie księgowym — tu zbieramy dane nabywców i oznaczasz wystawione.
          </span>
          <Button asChild size="sm" variant="outline">
            <a href={`/admin/events/${eventId}/tickets/faktury.csv`} download>
              <Download className="size-3.5" aria-hidden="true" />
              Eksport CSV faktur
            </a>
          </Button>
        </div>
      )}

      {shown.length === 0 ? (
        <EmptyList icon={Search} title="Brak zamówień dla tego filtra." text="Zmień filtr statusu albo wyszukiwaną frazę." />
      ) : (
        <ul className="flex flex-col gap-2">
          {shown.map((o) => (
            <OrderRow key={o.id} order={o} eventId={eventId} />
          ))}
        </ul>
      )}
    </div>
  );
}

function OrderRow({ order: o, eventId }: { order: OrderView; eventId: string }) {
  const s = STATUS[o.status];
  const quiet = o.status === "expired" || o.status === "failed" || o.status === "cancelled";
  return (
    <li
      className={cn(
        "flex flex-col gap-2 rounded-2xl border bg-card p-3 text-sm shadow-xs sm:px-4",
        o.status === "paid_overbooked" && "border-red-300 dark:border-red-900",
        quiet && "opacity-75",
      )}
    >
      <div className="flex items-start gap-3">
        <span
          aria-hidden="true"
          className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-sm font-semibold text-primary"
        >
          {initials(o.buyerName)}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="truncate font-medium">{o.buyerName}</span>
            <span className={cn("inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs", s.pill)}>
              <span className={cn("size-1.5 rounded-full", s.dot)} aria-hidden="true" />
              {s.label}
            </span>
          </div>
          <p className="truncate text-muted-foreground">{o.buyerEmail}</p>
        </div>
        <div className="shrink-0 text-right">
          <p className={cn("font-semibold tabular-nums", o.free ? "text-muted-foreground" : "text-base")}>{o.total}</p>
          <p className="text-xs text-muted-foreground tabular-nums">{o.paidAt ?? o.createdAt}</p>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-1.5 pl-13 text-xs">
        {o.items.map((item, i) => (
          <span key={i} className="rounded-full border px-2 py-0.5">
            <span className="font-medium tabular-nums">{item.quantity}×</span> {item.name}
          </span>
        ))}
        {o.invoice && (
          <span
            className={cn(
              "inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-medium",
              o.invoice.issuedAt
                ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200"
                : "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200",
            )}
          >
            <FileText className="size-3" aria-hidden="true" />
            {o.invoice.issuedAt ? "Faktura wystawiona" : "Faktura"}
          </span>
        )}
        {o.code && (
          <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 font-mono text-primary">
            <TicketPercent className="size-3" aria-hidden="true" />
            {o.code}
          </span>
        )}
        <span className="ml-auto font-mono text-[11px] text-muted-foreground" title={`Numer zamówienia: ${o.reference}`}>
          #{o.reference.slice(0, 8)}
        </span>
      </div>
      {o.status === "paid_overbooked" && (
        <p className="ml-13 flex items-start gap-1.5 rounded-xl bg-red-50 px-2.5 py-1.5 text-xs text-red-900 dark:bg-red-950/40 dark:text-red-200">
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
          Płatność przyszła, ale bilet nie został wystawiony (pula była już pełna albo kupujący był już zarejestrowany).
          Skontaktuj się z kupującym: zwrot w Przelewy24 albo dodatkowe miejsce.
        </p>
      )}
      {o.invoice && <InvoiceDetails order={o} invoice={o.invoice} eventId={eventId} />}
    </li>
  );
}

/** Ostrzeżenie przy prośbie o fakturę, gdy zamówienie nie jest zwykłym opłaconym. */
function invoiceWarning(o: OrderView, issued: boolean): string | null {
  if (o.status === "refunded")
    return issued
      ? "Zamówienie zwrócone, a faktura była wystawiona — wystaw korektę w swoim programie księgowym."
      : "Zamówienie zwrócone — jeśli nie wystawiono faktury, nie jest już potrzebna.";
  if (o.status === "paid_overbooked")
    return "Płatność bez biletu: przy zwrocie faktura nie jest potrzebna, a wystawiona wymaga korekty.";
  if (o.status === "cancelled" || o.status === "failed" || o.status === "expired" || o.status === "pending")
    return "Zamówienie nieopłacone — faktura nie jest potrzebna.";
  return null;
}

function InvoiceDetails({ order: o, invoice, eventId }: { order: OrderView; invoice: OrderInvoiceView; eventId: string }) {
  // Stan z serwera: akcja odświeża stronę (revalidatePath), więc oznaczenie widać bez stanu lokalnego.
  const issuedAt = invoice.issuedAt;
  const [isPending, startTransition] = useTransition();
  const canMark = o.status === "paid" || o.status === "paid_overbooked" || o.status === "refunded";
  const warning = invoiceWarning(o, Boolean(issuedAt));

  const toggle = (issued: boolean) =>
    startTransition(async () => {
      const result = await setInvoiceIssued(eventId, o.id, issued);
      if (!result.ok) {
        toast.error(result.message);
        return;
      }
      toast.success(issued ? "Oznaczono: faktura wystawiona." : "Cofnięto oznaczenie faktury.");
    });

  return (
    <details className="group ml-13 rounded-xl border bg-muted/30 text-xs" open={o.status === "refunded" && Boolean(issuedAt)}>
      <summary className="flex cursor-pointer items-center gap-1.5 px-2.5 py-1.5 font-medium">
        <FileText className="size-3.5" aria-hidden="true" />
        Dane do faktury
        {issuedAt && <span className="font-normal text-muted-foreground">· wystawiona {issuedAt}</span>}
      </summary>
      <div className="flex flex-col gap-2 border-t px-2.5 py-2">
        {warning && (
          <p
            className={cn(
              "flex items-start gap-1.5 rounded-lg px-2 py-1",
              o.status === "refunded" || o.status === "paid_overbooked"
                ? "bg-red-50 text-red-900 dark:bg-red-950/40 dark:text-red-200"
                : "bg-muted text-muted-foreground",
            )}
          >
            <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
            {warning}
          </p>
        )}
        <dl className="grid grid-cols-[7rem_1fr] gap-x-2 gap-y-1">
          <dt className="text-muted-foreground">Nabywca</dt>
          <dd className="flex items-center gap-1">
            <span className="break-words">
              {invoice.name} <span className="text-muted-foreground">({invoice.typeLabel})</span>
            </span>
            <CopyButton value={invoice.name} label="Kopiuj nazwę nabywcy" />
          </dd>
          {invoice.nip && (
            <>
              <dt className="text-muted-foreground">NIP</dt>
              <dd className="flex items-center gap-1">
                <span className="font-mono">{invoice.nip}</span>
                <CopyButton value={invoice.nip.replace(/-/g, "")} label="Kopiuj NIP" />
              </dd>
            </>
          )}
          <dt className="text-muted-foreground">Adres</dt>
          <dd className="flex items-center gap-1">
            <span className="break-words">{invoice.addressLines.join(", ")}</span>
            <CopyButton value={invoice.addressLines.join("\n")} label="Kopiuj adres" />
          </dd>
          <dt className="text-muted-foreground">E-mail do faktury</dt>
          <dd className="flex items-center gap-1">
            <span className="break-all">{invoice.email}</span>
            <CopyButton value={invoice.email} label="Kopiuj e-mail do faktury" />
          </dd>
          <dt className="text-muted-foreground">Kwota brutto</dt>
          <dd className="tabular-nums">{o.total}</dd>
        </dl>
        {canMark && (
          <div className="flex justify-end">
            {issuedAt ? (
              <Button type="button" size="sm" variant="ghost" disabled={isPending} onClick={() => toggle(false)}>
                Cofnij oznaczenie
              </Button>
            ) : (
              <Button type="button" size="sm" variant="outline" disabled={isPending} onClick={() => toggle(true)}>
                <Check className="size-3.5" aria-hidden="true" />
                Oznacz: faktura wystawiona
              </Button>
            )}
          </div>
        )}
      </div>
    </details>
  );
}

export function CopyButton({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        } catch {
          toast.error("Nie udało się skopiować.");
        }
      }}
      className="inline-flex size-6 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
    >
      {copied ? <Check className="size-3.5" aria-hidden="true" /> : <Copy className="size-3.5" aria-hidden="true" />}
    </button>
  );
}

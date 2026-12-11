"use client";

import { useState } from "react";
import { AlertTriangle, Receipt, Search, TicketPercent } from "lucide-react";
import { EmptyList } from "@/components/admin-section";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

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
};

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

const FILTERS: { key: string; label: string; statuses: OrderViewStatus[] | null }[] = [
  { key: "all", label: "Wszystkie", statuses: null },
  { key: "paid", label: "Opłacone", statuses: ["paid", "paid_overbooked"] },
  { key: "pending", label: "W toku", statuses: ["pending"] },
  { key: "unpaid", label: "Nieopłacone", statuses: ["expired", "failed", "cancelled"] },
  { key: "refunded", label: "Zwroty", statuses: ["refunded"] },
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

export function OrdersPanel({ orders }: { orders: OrderView[] }) {
  const [filter, setFilter] = useState("all");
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
  const inFilter = active.statuses ? orders.filter((o) => active.statuses!.includes(o.status)) : orders;
  const shown = q
    ? inFilter.filter((o) => normalize(`${o.buyerName} ${o.buyerEmail} ${o.reference} ${o.code ?? ""}`).includes(q))
    : inFilter;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap gap-1" role="group" aria-label="Filtr statusu zamówień">
          {FILTERS.map((f) => {
            const count = f.statuses ? orders.filter((o) => f.statuses!.includes(o.status)).length : orders.length;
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
            placeholder="Kupujący, e-mail lub numer"
            aria-label="Szukaj zamówienia"
            className="pl-9"
          />
        </div>
      </div>

      {shown.length === 0 ? (
        <EmptyList icon={Search} title="Brak zamówień dla tego filtra." text="Zmień filtr statusu albo wyszukiwaną frazę." />
      ) : (
        <ul className="flex flex-col gap-2">
          {shown.map((o) => (
            <OrderRow key={o.id} order={o} />
          ))}
        </ul>
      )}
      {orders.length >= 500 && (
        <p className="text-xs text-muted-foreground">Pokazujemy 500 najnowszych zamówień.</p>
      )}
    </div>
  );
}

function OrderRow({ order: o }: { order: OrderView }) {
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
    </li>
  );
}

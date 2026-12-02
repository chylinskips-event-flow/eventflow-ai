import { CalendarClock, Percent, ShoppingBag, Ticket, type LucideIcon } from "lucide-react";
import { formatLastSeats, pluralizePl } from "@/lib/format";
import { notFound } from "next/navigation";
import { getOwnEvent } from "@/lib/events";
import { getTicketTypes, getDiscountCodes, formatPrice, type TicketType, availableQuantity, isTicketTypeSoldOut } from "@/lib/tickets";
import { Badge } from "@/components/ui/badge";
import { CreateTicketTypeButton, EditTicketTypeButton } from "./ticket-type-form";
import { CreateDiscountCodeButton } from "./discount-code-form";
import { TicketTypeToggle, DeleteTicketTypeButton, DeleteDiscountCodeButton } from "./ticket-row-actions";
import { featureGate } from "@/lib/entitlements";
import { DEFAULT_TIMEZONE } from "@/lib/timezones";
import { UpgradeNotice } from "@/components/upgrade-notice";
import { PageShell } from "@/components/page-shell";
import { TabbedSections } from "@/components/tabbed-sections";
import { resolveTabKey } from "@/lib/url-tabs";
import { TICKETS_DEFAULT_TAB, TICKETS_TABS, TICKETS_TAB_KEYS } from "@/lib/organizer-tabs";

// Daty w strefie wydarzenia (domyślnie Europe/Warsaw), nie w strefie serwera.
function formatDateRange(start: string | null, end: string | null, timeZone: string | null): string {
  if (!start && !end) return "Bez okna";
  const fmt = (iso: string) =>
    new Date(iso).toLocaleString("pl-PL", {
      timeZone: timeZone || DEFAULT_TIMEZONE,
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  if (start && end) return `${fmt(start)} – ${fmt(end)}`;
  if (start) return `od ${fmt(start)}`;
  return `do ${fmt(end!)}`;
}

export default async function TicketsPage({
  params,
  searchParams,
}: {
  params: Promise<{ eventId: string }>;
  searchParams: Promise<{ tab?: string | string[] }>;
}) {
  const [{ eventId }, { tab }] = await Promise.all([params, searchParams]);
  const event = await getOwnEvent(eventId);
  if (!event) notFound();

  const paidTicketsGate = await featureGate(event.organization_id, "tickets_paid");

  const [ticketTypes, discountCodes] = await Promise.all([
    getTicketTypes(eventId),
    getDiscountCodes(eventId),
  ]);

  const totalPaid = ticketTypes.reduce((sum, tt) => sum + (tt.paid_quantity ?? tt.quantity_sold), 0);
  const activeTypes = ticketTypes.filter((tt) => tt.enabled).length;

  // ---- Ticket types ----
  const typesPanel = (
    <section className="flex flex-col gap-4" aria-label="Typy biletów">
      <PanelToolbar
        summary={
          ticketTypes.length === 0
            ? "Ceny, pule miejsc i okna sprzedaży."
            : `${activeTypes} z ${ticketTypes.length} w sprzedaży · ${totalPaid} ${pluralizePl(totalPaid, ["bilet opłacony", "bilety opłacone", "biletów opłaconych"])}`
        }
        action={<CreateTicketTypeButton eventId={eventId} />}
      />

      {ticketTypes.length === 0 ? (
        <EmptyPanel
          icon={Ticket}
          title="Brak typów biletów. Dodaj pierwszy typ, aby włączyć sprzedaż."
          text="Np. „Wejściówka standard”, „VIP” albo bezpłatna rejestracja z limitem miejsc."
        />
      ) : (
        <>
          {/* Mobile card layout (<sm) */}
          <ul className="flex flex-col gap-3 sm:hidden">
            {ticketTypes.map((tt) => (
              <li key={tt.id} className="flex flex-col gap-3 rounded-2xl border bg-card p-4 text-sm shadow-xs">
                <div className="flex items-start justify-between gap-2">
                  <TicketName name={tt.name} description={tt.description} enabled={tt.enabled} />
                  <span className="shrink-0 text-base font-semibold tabular-nums">{formatPrice(tt.price)}</span>
                </div>
                <SalesMeter tt={tt} />
                <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <CalendarClock className="size-3.5 shrink-0" aria-hidden="true" />
                  {formatDateRange(tt.sales_start, tt.sales_end, event.timezone)}
                </p>
                <div className="-mx-4 -mb-4 flex items-center justify-between gap-2 rounded-b-2xl border-t bg-muted/30 px-4 py-2">
                  <label className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
                    <TicketTypeToggle eventId={eventId} ticketTypeId={tt.id} enabled={tt.enabled} />
                    Sprzedaż
                  </label>
                  <div className="flex items-center gap-1">
                    <EditTicketTypeButton eventId={eventId} ticket={tt} timeZone={event.timezone} />
                    <DeleteTicketTypeButton eventId={eventId} ticketTypeId={tt.id} name={tt.name} />
                  </div>
                </div>
              </li>
            ))}
          </ul>

          {/* Desktop table (sm+) */}
          <div className="hidden overflow-x-auto rounded-2xl border bg-card shadow-xs sm:block">
            <table className="w-full text-sm">
              <thead className="border-b bg-muted/40 text-xs text-muted-foreground">
                <tr>
                  <th className="px-4 py-2.5 text-left font-medium">Nazwa</th>
                  <th className="px-4 py-2.5 text-right font-medium">Cena</th>
                  <th className="px-4 py-2.5 text-left font-medium">Opłacone / Pula</th>
                  <th className="px-4 py-2.5 text-left font-medium">Okno sprzedaży</th>
                  <th className="px-4 py-2.5 text-center font-medium">Sprzedaż</th>
                  <th className="px-4 py-2.5"><span className="sr-only">Akcje</span></th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {ticketTypes.map((tt) => (
                  <tr key={tt.id} className="transition-colors hover:bg-muted/30">
                    <td className="max-w-64 px-4 py-3">
                      <TicketName name={tt.name} description={tt.description} enabled={tt.enabled} />
                    </td>
                    <td className="px-4 py-3 text-right font-semibold whitespace-nowrap tabular-nums">
                      {formatPrice(tt.price)}
                    </td>
                    <td className="min-w-44 px-4 py-3">
                      <SalesMeter tt={tt} />
                    </td>
                    <td className="px-4 py-3 text-xs text-muted-foreground">
                      {formatDateRange(tt.sales_start, tt.sales_end, event.timezone)}
                    </td>
                    <td className="px-4 py-3 text-center">
                      <TicketTypeToggle eventId={eventId} ticketTypeId={tt.id} enabled={tt.enabled} />
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-1">
                        <EditTicketTypeButton eventId={eventId} ticket={tt} timeZone={event.timezone} />
                        <DeleteTicketTypeButton eventId={eventId} ticketTypeId={tt.id} name={tt.name} />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );

  // ---- Discount codes ----
  const discountLabel = (dc: (typeof discountCodes)[number]) =>
    dc.kind === "percent" ? `${dc.value}%` : formatPrice(dc.value);
  const codeBadges = (dc: (typeof discountCodes)[number]) => {
    const exhausted = dc.max_uses !== null && dc.uses_count >= dc.max_uses;
    return (
      <>
        {!dc.enabled && <Badge variant="secondary">Wyłączony</Badge>}
        {exhausted && <Badge variant="destructive">Wyczerpany</Badge>}
      </>
    );
  };

  const codesPanel = (
    <section className="flex flex-col gap-4" aria-label="Kody rabatowe">
      <PanelToolbar
        summary="Procentowe lub kwotowe zniżki; opcjonalnie z limitem i datą ważności."
        action={<CreateDiscountCodeButton eventId={eventId} />}
      />

      {discountCodes.length === 0 ? (
        <EmptyPanel
          icon={Percent}
          title="Brak kodów rabatowych."
          text="Kod wpisuje uczestnik przy zakupie biletu — np. dla partnerów, prelegentów albo early birds."
        />
      ) : (
        <>
          <ul className="flex flex-col gap-2 sm:hidden">
            {discountCodes.map((dc) => (
              <li key={dc.id} className="flex items-center gap-3 rounded-2xl border bg-card p-3 text-sm shadow-xs">
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="rounded-md bg-muted px-2 py-0.5 font-mono text-sm font-semibold tracking-wider">
                      {dc.code}
                    </span>
                    <span className="font-semibold text-primary">−{discountLabel(dc)}</span>
                    {codeBadges(dc)}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Użycia: {dc.uses_count}
                    {dc.max_uses !== null && ` / ${dc.max_uses}`} ·{" "}
                    {formatDateRange(dc.valid_from, dc.valid_until, event.timezone)}
                  </p>
                </div>
                <DeleteDiscountCodeButton eventId={eventId} codeId={dc.id} code={dc.code} />
              </li>
            ))}
          </ul>

          <div className="hidden overflow-x-auto rounded-2xl border bg-card shadow-xs sm:block">
            <table className="w-full text-sm">
              <thead className="border-b bg-muted/40 text-xs text-muted-foreground">
                <tr>
                  <th className="px-4 py-2.5 text-left font-medium">Kod</th>
                  <th className="px-4 py-2.5 text-left font-medium">Rabat</th>
                  <th className="px-4 py-2.5 text-right font-medium">Użycia</th>
                  <th className="px-4 py-2.5 text-left font-medium">Ważność</th>
                  <th className="px-4 py-2.5"><span className="sr-only">Akcje</span></th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {discountCodes.map((dc) => (
                  <tr key={dc.id} className="transition-colors hover:bg-muted/30">
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-md bg-muted px-2 py-0.5 font-mono font-semibold tracking-wider">
                          {dc.code}
                        </span>
                        {codeBadges(dc)}
                      </div>
                    </td>
                    <td className="px-4 py-3 font-semibold">{discountLabel(dc)}</td>
                    <td className="px-4 py-3 text-right tabular-nums">
                      {dc.uses_count}
                      {dc.max_uses !== null && ` / ${dc.max_uses}`}
                    </td>
                    <td className="px-4 py-3 text-xs text-muted-foreground">
                      {formatDateRange(dc.valid_from, dc.valid_until, event.timezone)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <DeleteDiscountCodeButton eventId={eventId} codeId={dc.id} code={dc.code} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );

  return (
    <PageShell icon={ShoppingBag} wide title="Bilety" description="Typy biletów, ceny i pule oraz kody rabatowe.">
      {!paidTicketsGate.ok && <UpgradeNotice message={paidTicketsGate.message} />}

      <TabbedSections
        tabs={[...TICKETS_TABS]}
        initialTab={resolveTabKey(tab, TICKETS_TAB_KEYS, TICKETS_DEFAULT_TAB)}
        defaultTab={TICKETS_DEFAULT_TAB}
        idPrefix="tickets"
        ariaLabel="Sekcje biletów"
        panels={{ typy: typesPanel, kody: codesPanel }}
      />
    </PageShell>
  );
}

function PanelToolbar({ summary, action }: { summary: string; action: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <p className="text-sm text-muted-foreground">{summary}</p>
      {action}
    </div>
  );
}

function EmptyPanel({ icon: Icon, title, text }: { icon: LucideIcon; title: string; text: string }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed bg-card/50 px-6 py-10 text-center">
      <span className="flex size-12 items-center justify-center rounded-2xl bg-primary/10 text-primary">
        <Icon className="size-6" aria-hidden="true" />
      </span>
      <div className="flex max-w-sm flex-col gap-1">
        <p className="text-sm font-medium">{title}</p>
        <p className="text-xs text-muted-foreground">{text}</p>
      </div>
    </div>
  );
}

function TicketName({ name, description, enabled }: { name: string; description: string | null; enabled: boolean }) {
  return (
    <div className="min-w-0">
      <div className="flex items-center gap-2">
        <span
          className={`size-2 shrink-0 rounded-full ${enabled ? "bg-emerald-500" : "bg-muted-foreground/40"}`}
          title={enabled ? "W sprzedaży" : "Sprzedaż wyłączona"}
          aria-hidden="true"
        />
        <span className="font-medium">{name}</span>
        {!enabled && <Badge variant="secondary">Wyłączony</Badge>}
      </div>
      {description && <p className="mt-0.5 line-clamp-1 pl-4 text-xs text-muted-foreground">{description}</p>}
    </div>
  );
}

/** Opłacone / pula z paskiem zapełnienia i statusem (wyprzedany, ostatnie miejsca). */
function SalesMeter({ tt }: { tt: TicketType }) {
  const avail = availableQuantity(tt);
  const soldOut = isTicketTypeSoldOut(tt);
  const paidQty = tt.paid_quantity ?? tt.quantity_sold;
  const pendingQty = tt.active_pending_quantity ?? 0;
  const pct =
    tt.quantity_total && tt.quantity_total > 0
      ? Math.min(100, Math.round(((paidQty + pendingQty) / tt.quantity_total) * 100))
      : null;
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 tabular-nums">
        <span>
          <span className="font-medium">{paidQty}</span>
          {pendingQty > 0 && <span className="text-muted-foreground"> (+{pendingQty})</span>} /{" "}
          {tt.quantity_total === null ? <span className="text-muted-foreground">∞</span> : tt.quantity_total}
        </span>
        {soldOut && <Badge variant="destructive">Wyprzedany</Badge>}
        {!soldOut && avail !== null && avail <= 10 && <Badge variant="warning">{formatLastSeats(avail)}</Badge>}
      </div>
      {pct !== null && (
        <div className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
          <div
            className={`h-full rounded-full ${soldOut ? "bg-destructive" : "bg-primary"}`}
            style={{ width: `${pct}%` }}
          />
        </div>
      )}
    </div>
  );
}

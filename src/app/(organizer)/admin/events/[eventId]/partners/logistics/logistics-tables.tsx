import { Clock, MapPin, Package, Truck, Users } from "lucide-react";
import type { BoothListRow } from "@/lib/booth-requests";
import { ITEM_STATUS, approvedQty, requestTimesLabel, vehicleLabel, type TotalsRow } from "@/lib/booth-requests-core";
import { partnerTierLabel } from "@/lib/partner-options";
import { Badge } from "@/components/ui/badge";
import { EmptyList } from "@/components/admin-section";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

// #10 Faza A2 — tabele widoku zbiorczego; te same na stronie i w wersji do druku.
// Na wąskim ekranie zestawienie to karty (tabela z 4 kolumnami nie mieści się na telefonie);
// od sm (także na wydruku A4) — tabela.

function PartnerSplit({ row }: { row: TotalsRow }) {
  return (
    <ul className="flex flex-wrap gap-1">
      {row.byPartner.map((p) => (
        <li key={p.partnerId} className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
          {p.partnerName}: <span className="font-medium text-foreground tabular-nums">{p.approved}</span>
          {p.pending ? <span className="text-amber-700 dark:text-amber-400"> +{p.pending} oczek.</span> : null}
        </li>
      ))}
    </ul>
  );
}

export function TotalsTable({ totals }: { totals: TotalsRow[] }) {
  if (totals.length === 0) {
    return <EmptyList icon={Package} title="Brak zgłoszonych pozycji." text="Sumy pojawią się, gdy partnerzy złożą wnioski o wyposażenie stoiska." />;
  }
  return (
    <>
      <ul className="flex flex-col gap-2 sm:hidden">
        {totals.map((t) => (
          <li key={t.key} className="flex flex-col gap-2 rounded-2xl border bg-card p-3 shadow-xs">
            <div className="flex items-start justify-between gap-3">
              <p className="font-medium">
                {t.label} <span className="font-normal text-muted-foreground">({t.unit})</span>
              </p>
              <div className="text-right">
                <p className="text-xl leading-none font-semibold tabular-nums">{t.approved}</p>
                <p className="text-xs text-muted-foreground">{t.pending ? `+${t.pending} oczekuje` : "zatwierdzone"}</p>
              </div>
            </div>
            <PartnerSplit row={t} />
          </li>
        ))}
      </ul>
      <div className="hidden overflow-hidden rounded-2xl border bg-card shadow-xs sm:block print:rounded-none print:border-0 print:shadow-none">
        <Table>
          <TableHeader>
            <TableRow className="bg-muted/40">
              <TableHead className="pl-4">Pozycja</TableHead>
              <TableHead className="text-right">Zatwierdzone</TableHead>
              <TableHead className="text-right">Oczekujące</TableHead>
              <TableHead className="pr-4">Partnerzy</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {totals.map((t) => (
              <TableRow key={t.key}>
                <TableCell className="pl-4 font-medium">
                  {t.label} <span className="font-normal text-muted-foreground">({t.unit})</span>
                </TableCell>
                <TableCell className="text-right text-lg font-semibold tabular-nums">{t.approved}</TableCell>
                <TableCell className="text-right tabular-nums">
                  {t.pending ? (
                    <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800 dark:bg-amber-950 dark:text-amber-200">
                      +{t.pending}
                    </span>
                  ) : (
                    <span className="text-muted-foreground">—</span>
                  )}
                </TableCell>
                <TableCell className="pr-4 whitespace-normal">
                  <PartnerSplit row={t} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </>
  );
}

function Fact({ icon: Icon, label, value }: { icon: typeof Clock; label: string; value: string }) {
  return (
    <div className="flex min-w-0 items-start gap-2 rounded-xl bg-muted/50 px-2.5 py-2">
      <Icon className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
      <div className="min-w-0">
        <dt className="text-xs text-muted-foreground">{label}</dt>
        <dd className="text-xs font-medium break-words">{value}</dd>
      </div>
    </div>
  );
}

export function BoothList({ booths, timezone }: { booths: BoothListRow[]; timezone: string | null }) {
  if (booths.length === 0) {
    return <EmptyList icon={Truck} title="Żaden partner nie złożył jeszcze wniosku." text="Partnerzy zgłaszają potrzeby stoiska w swoim panelu, w zakładce „Stoisko”." />;
  }
  return (
    <ul className="flex flex-col gap-3">
      {booths.map((b) => {
        const r = b.request;
        const setup = requestTimesLabel(r.setup_start, r.setup_end, r.setup_note, timezone);
        const teardown = requestTimesLabel(r.teardown_start, r.teardown_end, r.teardown_note, timezone);
        // Zatwierdzone (także „Inne potrzeby”, które nie mają ilości); zatwierdzone 0 szt. pomijamy.
        const approved = r.items.filter(
          (i) => (i.status === "approved" || i.status === "changed") && (!i.catalog_item_id || approvedQty(i) > 0),
        );
        const waiting = r.items.filter((i) => i.status === "pending");
        return (
          <li key={b.partnerId} className="flex break-inside-avoid flex-col gap-3 rounded-2xl border bg-card p-3 text-sm shadow-xs sm:p-4 print:shadow-none">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold">{b.partnerName}</span>
              {b.tier && (
                <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">{partnerTierLabel(b.tier)}</span>
              )}
              <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                <MapPin className="size-3.5" aria-hidden="true" />
                {b.boothLocation ?? "Stoisko bez lokalizacji"}
              </span>
              {r.times_need_fix && <Badge variant="warning">Godziny do poprawy</Badge>}
            </div>
            <dl className="grid grid-cols-2 gap-2 lg:grid-cols-4">
              <Fact icon={Users} label="Obsługa" value={r.crew_count !== null ? `${r.crew_count} os.` : "—"} />
              <Fact icon={Clock} label="Montaż" value={setup ?? "—"} />
              <Fact icon={Clock} label="Demontaż" value={teardown ?? "—"} />
              <Fact icon={Truck} label="Rozładunek" value={vehicleLabel(r)} />
            </dl>
            {approved.length > 0 ? (
              <ul className="flex flex-col gap-1">
                {approved.map((i) => (
                  <li key={i.id} className="flex items-baseline gap-2">
                    {i.catalog_item_id ? (
                      <>
                        <span className="min-w-12 rounded-md bg-primary/10 px-1.5 py-0.5 text-center text-xs font-semibold text-primary tabular-nums">
                          {approvedQty(i)} {i.unit}
                        </span>
                        <span>{i.label}</span>
                      </>
                    ) : (
                      <>
                        <span className="min-w-12 rounded-md bg-muted px-1.5 py-0.5 text-center text-xs text-muted-foreground">inne</span>
                        <span>
                          {i.label}
                          {i.note && <span className="text-muted-foreground"> — {i.note}</span>}
                        </span>
                      </>
                    )}
                    {i.catalog_item_id && i.note && <span className="text-muted-foreground">— {i.note}</span>}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-muted-foreground">Brak zatwierdzonych pozycji.</p>
            )}
            {waiting.length > 0 && (
              <p className="rounded-xl bg-amber-50 px-2.5 py-1.5 text-xs text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
                {ITEM_STATUS.pending.label}: {waiting.map((i) => (i.catalog_item_id ? `${i.label} (${i.qty})` : i.label)).join(", ")}
              </p>
            )}
          </li>
        );
      })}
    </ul>
  );
}

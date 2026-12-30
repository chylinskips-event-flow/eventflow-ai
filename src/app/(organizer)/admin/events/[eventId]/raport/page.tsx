import { notFound } from "next/navigation";
import {
  BadgeCheck,
  ChartColumn,
  Download,
  DoorOpen,
  Gamepad2,
  Handshake,
  MessagesSquare,
  Sparkles,
  Star,
  Ticket,
  Users,
  UtensilsCrossed,
  type LucideIcon,
} from "lucide-react";
import { PageShell } from "@/components/page-shell";
import { Button } from "@/components/ui/button";
import { getOwnEvent } from "@/lib/events";
import { getEventReport } from "@/lib/event-report";
import { isEventOver } from "@/lib/event-report-core";
import { pluralizePl } from "@/lib/format";
import { cn } from "@/lib/utils";

export const metadata = { title: "Raport" };

function money(grosze: number) {
  return new Intl.NumberFormat("pl-PL", {
    style: "currency",
    currency: "PLN",
    maximumFractionDigits: 0,
    useGrouping: "always",
  }).format(grosze / 100);
}

export default async function EventReportPage({ params }: { params: Promise<{ eventId: string }> }) {
  const { eventId } = await params;
  const event = await getOwnEvent(eventId);
  if (!event) notFound();

  const report = await getEventReport(event);
  const { attendance: a, sessions, networking, tickets } = report;
  const ended = isEventOver(event);
  const leads = report.partners.reduce((n, p) => n + p.leads, 0);
  const base = `/admin/events/${eventId}/raport`;

  const n = (count: number, forms: [string, string, string]) => pluralizePl(count, forms);
  const tiles: { icon: LucideIcon; value: string | number; label: string; hint?: string }[] = [
    { icon: Users, value: a.registered, label: n(a.registered, ["Zarejestrowany", "Zarejestrowani", "Zarejestrowanych"]) },
    {
      icon: BadgeCheck,
      value: a.checkedIn,
      label: n(a.checkedIn, ["Obecny na miejscu", "Obecni na miejscu", "Obecnych na miejscu"]),
      hint: a.rate != null ? `${a.rate}% frekwencji` : undefined,
    },
    {
      icon: Ticket,
      value: money(tickets.revenue),
      label: "Przychód z biletów",
      hint: `${tickets.paidOrders} ${n(tickets.paidOrders, ["zamówienie", "zamówienia", "zamówień"])}`,
    },
    {
      icon: Sparkles,
      value: networking.contacts,
      label: n(networking.contacts, ["Kontakt z networkingu", "Kontakty z networkingu", "Kontaktów z networkingu"]),
      hint: `${networking.people} ${n(networking.people, ["osoba", "osoby", "osób"])}`,
    },
    {
      icon: Handshake,
      value: leads,
      label: n(leads, ["Kontakt dla partnerów", "Kontakty dla partnerów", "Kontaktów dla partnerów"]),
    },
    {
      icon: MessagesSquare,
      value: sessions.questions,
      label: n(sessions.questions, ["Pytanie z sali", "Pytania z sali", "Pytań z sali"]),
      hint: `${sessions.ratings} ${n(sessions.ratings, ["ocena sesji", "oceny sesji", "ocen sesji"])}`,
    },
  ];


  return (
    <PageShell
      wide
      icon={ChartColumn}
      title="Raport"
      description={
        ended
          ? "Podsumowanie wydarzenia: frekwencja, sprzedaż, sesje, networking i partnerzy."
          : "Liczby aktualizują się na bieżąco. Pełny obraz zobaczysz po zakończeniu wydarzenia."
      }
      actions={
        <>
          <Button asChild variant="outline" size="sm">
            <a href={`${base}/raport.csv`} download>
              <Download className="size-4" aria-hidden="true" />
              Raport CSV
            </a>
          </Button>
          <Button asChild variant="outline" size="sm">
            <a href={`${base}/uczestnicy.csv`} download>
              <Download className="size-4" aria-hidden="true" />
              Lista uczestników CSV
            </a>
          </Button>
        </>
      }
    >
      <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3">
        {tiles.map(({ icon: Icon, value, label, hint }) => (
          <li key={label} className="flex items-start justify-between gap-2 rounded-2xl border bg-card p-3 shadow-xs sm:p-4">
            <span className="flex min-w-0 flex-col gap-1">
              <span className="truncate text-xl leading-tight font-bold tabular-nums sm:text-2xl">{value}</span>
              <span className="text-sm text-muted-foreground">{label}</span>
              {hint && <span className="text-xs font-medium text-primary">{hint}</span>}
            </span>
            <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <Icon className="size-4" aria-hidden="true" />
            </span>
          </li>
        ))}
      </ul>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Frekwencja" icon={BadgeCheck}>
          <Meter label="Obecni na miejscu" value={a.checkedIn} max={a.registered} />
          <dl className={cn("grid gap-2 text-center text-sm", a.cancelled ? "grid-cols-2 sm:grid-cols-4" : "grid-cols-3")}>
            <Stat label="Zatwierdzeni" value={a.registered} />
            <Stat label="Oczekujący" value={a.pending} />
            <Stat label="Odrzuceni" value={a.rejected} />
            {a.cancelled ? <Stat label="Odwołani" value={a.cancelled} /> : null}
          </dl>
        </Card>

        <Card title="Bilety" icon={Ticket}>
          {tickets.types.length === 0 ? (
            <Empty>Brak typów biletów.</Empty>
          ) : (
            <ul className="flex flex-col gap-3">
              {tickets.types.map((t) => (
                <li key={t.name}>
                  <Meter
                    label={t.name}
                    value={t.sold}
                    max={t.capacity}
                    suffix={t.capacity == null ? "bez limitu puli" : undefined}
                  />
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title="Najlepiej ocenione sesje" icon={Star}>
          {sessions.top.length === 0 ? (
            <Empty>Uczestnicy nie ocenili jeszcze żadnej sesji.</Empty>
          ) : (
            <ol className="flex flex-col divide-y">
              {sessions.top.map((s, i) => (
                <li key={s.id} className="flex items-center gap-3 py-2.5 first:pt-0 last:pb-0">
                  <span className="w-5 shrink-0 text-sm font-semibold text-muted-foreground tabular-nums">{i + 1}.</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{s.title}</span>
                    <span className="text-xs text-muted-foreground">
                      {s.ratings} {pluralizePl(s.ratings, ["ocena", "oceny", "ocen"])} · {s.questions}{" "}
                      {pluralizePl(s.questions, ["pytanie", "pytania", "pytań"])}
                    </span>
                  </span>
                  <span className="flex shrink-0 items-center gap-1 text-sm font-semibold tabular-nums">
                    <Star className="size-4 fill-amber-400 text-amber-400" aria-hidden="true" />
                    {s.average?.toLocaleString("pl-PL")}
                    <span className="sr-only">na 5</span>
                  </span>
                </li>
              ))}
            </ol>
          )}
          <p className="text-xs text-muted-foreground">
            {sessions.total} {pluralizePl(sessions.total, ["sesja", "sesje", "sesji"])} · {sessions.questions}{" "}
            {pluralizePl(sessions.questions, ["pytanie", "pytania", "pytań"])} z sali · {sessions.polls}{" "}
            {pluralizePl(sessions.polls, ["ankieta", "ankiety", "ankiet"])}
          </p>
        </Card>

        <Card title="Networking" icon={Sparkles}>
          <dl className="grid grid-cols-3 gap-2 text-center text-sm">
            <Stat label="Nawiązane kontakty" value={networking.contacts} />
            <Stat label="Osoby z kontaktami" value={networking.people} />
            <Stat label="Prośby bez odpowiedzi" value={networking.pending} />
          </dl>
          {a.registered > 0 && (
            <Meter label="Uczestnicy, którzy nawiązali kontakt" value={networking.people} max={a.registered} />
          )}
        </Card>

        {report.partners.length > 0 && (
          <Card title="Partnerzy" icon={Handshake}>
            <table className="w-full text-sm">
              <caption className="sr-only">Kontakty i wizyty u partnerów</caption>
              <thead>
                <tr className="text-xs text-muted-foreground">
                  <th scope="col" className="pb-2 text-left font-medium">Partner</th>
                  <th scope="col" className="pb-2 text-right font-medium">Kontakty za zgodą</th>
                  <th scope="col" className="pb-2 text-right font-medium">Wizyty</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {report.partners.map((p) => (
                  <tr key={p.id}>
                    <th scope="row" className="py-2 text-left font-medium">{p.name}</th>
                    <td className="py-2 text-right tabular-nums">{p.leads}</td>
                    <td className="py-2 text-right tabular-nums">{p.visits}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        )}

        {(report.meals.length > 0 || report.access.length > 0) && (
          <Card title="Posiłki i strefy" icon={UtensilsCrossed}>
            <ul className="flex flex-col gap-3">
              {report.meals.map((m) => (
                <li key={`m-${m.name}`}>
                  <Meter label={m.name} value={m.redeemed} max={a.registered} suffix="wydanych" />
                </li>
              ))}
              {report.access.map((l) => (
                <li key={`a-${l.name}`}>
                  <Meter label={l.name} value={l.checkedIn} max={l.granted} icon={DoorOpen} suffix="wejść" />
                </li>
              ))}
            </ul>
          </Card>
        )}

        {report.gamification.enabled && (
          <Card title="Grywalizacja" icon={Gamepad2}>
            <p className="text-sm">
              <span className="font-semibold tabular-nums">{report.gamification.completions}</span> ukończonych zadań
            </p>
            {report.gamification.top.length > 0 ? (
              <ol className="flex flex-col divide-y">
                {report.gamification.top.map((p, i) => (
                  <li key={`${p.name}-${i}`} className="flex items-center gap-3 py-2 first:pt-0 last:pb-0 text-sm">
                    <span className="w-5 shrink-0 font-semibold text-muted-foreground tabular-nums">{i + 1}.</span>
                    <span className="min-w-0 flex-1 truncate">
                      {p.name}
                      {p.company && <span className="text-muted-foreground"> · {p.company}</span>}
                    </span>
                    <span className="shrink-0 font-semibold tabular-nums">{p.points} pkt</span>
                  </li>
                ))}
              </ol>
            ) : (
              <Empty>Nikt jeszcze nie zdobył punktów.</Empty>
            )}
          </Card>
        )}
      </div>
    </PageShell>
  );
}

function Card({ title, icon: Icon, children }: { title: string; icon: LucideIcon; children: React.ReactNode }) {
  return (
    <section aria-label={title} className="flex flex-col gap-4 rounded-2xl border bg-card p-4 shadow-xs sm:p-5">
      <h2 className="flex items-center gap-2 text-sm font-semibold">
        <Icon className="size-4 text-primary" aria-hidden="true" />
        {title}
      </h2>
      {children}
    </section>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    // dt przed dd (poprawna struktura listy), liczba wizualnie na górze.
    <div className="flex flex-col-reverse gap-0.5 rounded-xl bg-muted/50 p-2.5">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-lg font-bold tabular-nums">{value}</dd>
    </div>
  );
}

function Meter({
  label,
  value,
  max,
  suffix,
  icon: Icon,
}: {
  label: string;
  value: number;
  max: number | null;
  suffix?: string;
  icon?: LucideIcon;
}) {
  const pct = max && max > 0 ? Math.min(100, Math.round((value / max) * 100)) : null;
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-baseline justify-between gap-3 text-sm">
        <span className="flex min-w-0 items-center gap-1.5 truncate">
          {Icon && <Icon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />}
          {label}
        </span>
        <span className="shrink-0 tabular-nums">
          <span className="font-semibold">{value}</span>
          <span className="text-muted-foreground">
            {max != null ? ` / ${max}` : ""}
            {suffix ? ` ${suffix}` : ""}
            {pct != null ? ` · ${pct}%` : ""}
          </span>
        </span>
      </div>
      {pct != null && (
        <div
          role="meter"
          aria-label={label}
          aria-valuemin={0}
          aria-valuemax={max ?? 0}
          aria-valuenow={Math.min(value, max ?? value)}
          className="h-2 overflow-hidden rounded-full bg-muted"
        >
          <div className={cn("h-full rounded-full bg-primary")} style={{ width: `${Math.max(pct, value > 0 ? 3 : 0)}%` }} />
        </div>
      )}
    </div>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return <p className="text-sm text-muted-foreground">{children}</p>;
}

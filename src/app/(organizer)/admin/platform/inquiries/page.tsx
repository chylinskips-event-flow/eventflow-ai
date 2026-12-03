import Link from "next/link";
import { Building2, Inbox, Mail, Phone } from "lucide-react";
import { requireSuperAdmin } from "@/lib/platform-admin";
import { listSalesInquiries, type SalesInquiry } from "@/lib/platform-data";
import { INQUIRY_RETENTION_MONTHS, inquiryDeleteAfter, needLabel } from "@/lib/sales-inquiry";
import { Badge } from "@/components/ui/badge";
import { PlatformActionForm } from "../action-form";
import { setInquiryStatus } from "../actions";
import { formatDate, formatDateTime } from "../plan-badge";
import { PlatformHeading } from "../platform-heading";

const STATUS: Record<SalesInquiry["status"], { label: string; variant: "warning" | "indigo" | "secondary" }> = {
  new: { label: "Nowe", variant: "warning" },
  contacted: { label: "W kontakcie", variant: "indigo" },
  closed: { label: "Zamknięte", variant: "secondary" },
};

const NEXT: Record<SalesInquiry["status"], { status: SalesInquiry["status"]; label: string }[]> = {
  new: [
    { status: "contacted", label: "Oznacz: w kontakcie" },
    { status: "closed", label: "Zamknij" },
  ],
  contacted: [{ status: "closed", label: "Zamknij" }],
  closed: [{ status: "new", label: "Otwórz ponownie" }],
};

export default async function PlatformInquiriesPage() {
  await requireSuperAdmin();
  const inquiries = await listSalesInquiries();
  const open = inquiries?.filter((i) => i.status !== "closed").length ?? 0;

  return (
    <>
      <PlatformHeading
        icon={Inbox}
        title="Zapytania"
        description={`Zgłoszenia z formularza /kontakt (np. pakiet Enterprise). Każde trafia też mailem na adres kontaktowy. Zamknięte usuwamy automatycznie po ${INQUIRY_RETENTION_MONTHS} miesiącach.`}
        aside={inquiries && inquiries.length > 0 ? <Badge variant={open ? "warning" : "secondary"}>Otwarte: {open}</Badge> : undefined}
      />

      {inquiries === null ? (
        <p role="alert" className="rounded-2xl border border-destructive/40 bg-destructive/5 p-4 text-sm text-destructive">
          Nie udało się wczytać zapytań — sprawdź, czy migracja sales_inquiries została zastosowana.
        </p>
      ) : inquiries.length === 0 ? (
        <p className="rounded-2xl border border-dashed bg-card px-4 py-10 text-center text-sm text-muted-foreground">
          Brak zapytań.
        </p>
      ) : (
        <ol className="flex flex-col gap-3">
          {inquiries.map((q) => (
            <li key={q.id} className="flex flex-col gap-3 rounded-2xl border bg-card p-4 shadow-xs sm:p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex min-w-0 flex-col gap-1">
                  <p className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold">{q.company}</span>
                    <Badge variant={STATUS[q.status].variant}>{STATUS[q.status].label}</Badge>
                    {q.plan_key && <Badge variant="outline">{q.plan_key}</Badge>}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {formatDateTime(q.created_at)}
                    {q.status === "closed" && q.handled_at && (
                      <> · zamknięte {formatDate(q.handled_at)}, usunięcie {formatDate(inquiryDeleteAfter(q.handled_at).toISOString())}</>
                    )}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {NEXT[q.status].map((n) => (
                    <PlatformActionForm
                      key={n.status}
                      action={setInquiryStatus.bind(null, q.id, n.status)}
                      submitLabel={n.label}
                      variant="outline"
                    />
                  ))}
                </div>
              </div>

              <ul className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
                <li>{q.name}</li>
                <li className="flex items-center gap-1.5">
                  <Mail className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                  <a href={`mailto:${q.email}`} className="break-all underline-offset-4 hover:underline">
                    {q.email}
                  </a>
                </li>
                {q.phone && (
                  <li className="flex items-center gap-1.5">
                    <Phone className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                    {q.phone}
                  </li>
                )}
                {q.organization_id && (
                  <li className="flex items-center gap-1.5">
                    <Building2 className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                    <Link href={`/admin/platform/organizations/${q.organization_id}`} className="underline underline-offset-4">
                      ma konto organizatora
                    </Link>
                  </li>
                )}
              </ul>

              {(q.attendees || q.events_per_year || q.needs.length > 0) && (
                <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 rounded-xl bg-muted/50 p-3 text-sm">
                  {q.attendees && (
                    <>
                      <dt className="text-muted-foreground">Uczestnicy</dt>
                      <dd>{q.attendees}</dd>
                    </>
                  )}
                  {q.events_per_year && (
                    <>
                      <dt className="text-muted-foreground">Wydarzeń w roku</dt>
                      <dd>{q.events_per_year}</dd>
                    </>
                  )}
                  {q.needs.length > 0 && (
                    <>
                      <dt className="text-muted-foreground">Potrzeby</dt>
                      <dd>{q.needs.map(needLabel).join(", ")}</dd>
                    </>
                  )}
                </dl>
              )}
              {q.message && <p className="text-sm whitespace-pre-line">{q.message}</p>}
            </li>
          ))}
        </ol>
      )}
    </>
  );
}

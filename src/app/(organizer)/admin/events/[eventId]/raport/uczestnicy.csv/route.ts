import { getOwnEvent } from "@/lib/events";
import { createAdminClient } from "@/lib/supabase/admin";
import { toExcelCsv } from "@/lib/csv";
import { formatDateTime } from "@/lib/format";
import { fetchAllByKey } from "@/lib/paginate";
import { hasNoShowColumns } from "@/lib/no-show-core";
import { getEventCancellations } from "@/lib/registration-terms";

const STATUS: Record<string, string> = { approved: "zatwierdzony", pending: "oczekujący", rejected: "odrzucony" };

type Row = {
  id: string;
  first_name: string | null;
  last_name: string | null;
  email: string | null;
  company: string | null;
  job_title: string | null;
  status: string;
  created_at: string;
  checked_in_at: string | null;
};

const plCollator = new Intl.Collator("pl");

// Lista uczestników z obecnością — tylko właściciel wydarzenia (dane osobowe jego uczestników).
export async function GET(_req: Request, { params }: { params: Promise<{ eventId: string }> }) {
  const { eventId } = await params;
  const event = await getOwnEvent(eventId);
  if (!event) return new Response("Not found", { status: 404 });

  // Komplet stronami po id (PostgREST oddaje najwyżej 1000 wierszy na zapytanie), potem alfabetycznie.
  // Błąd bazy = brak pliku: niepełny eksport wyglądałby na kompletny.
  const db = createAdminClient();
  const { data, error } = await fetchAllByKey<Row>((after, size) => {
    let q = db
      .from("attendees")
      .select("id, first_name, last_name, email, company, job_title, status, created_at, checked_in_at")
      .eq("event_id", eventId)
      .order("id", { ascending: true })
      .limit(size);
    if (after !== null) q = q.gt("id", after);
    return q;
  });
  if (error) {
    console.error("[attendees-csv] read failed:", (error as { code?: string }).code ?? "unknown");
    return new Response("Eksport chwilowo niedostępny. Spróbuj ponownie.", { status: 503 });
  }
  data.sort(
    (a, b) =>
      plCollator.compare(a.last_name ?? "", b.last_name ?? "") ||
      plCollator.compare(a.first_name ?? "", b.first_name ?? "") ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );

  // Osoby, które same odwołały rezerwację, mają w bazie status 'rejected'.
  const cancellations = hasNoShowColumns(event) ? await getEventCancellations(eventId) : {};
  const rows = data.map((a) => [
    a.first_name ?? "",
    a.last_name ?? "",
    a.email ?? "",
    a.company ?? "",
    a.job_title ?? "",
    a.status === "rejected" && cancellations[a.id] ? "odwołany" : (STATUS[a.status] ?? a.status),
    formatDateTime(a.created_at, event.timezone) ?? "",
    a.checked_in_at ? (formatDateTime(a.checked_in_at, event.timezone) ?? "tak") : "",
  ]);
  const csv = toExcelCsv(
    ["Imię", "Nazwisko", "E-mail", "Firma", "Stanowisko", "Status", "Rejestracja", "Obecność (wejście)"],
    rows,
  );
  const safeName = event.slug.replace(/[^a-z0-9_-]/gi, "_").toLowerCase();
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="uczestnicy-${safeName}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}

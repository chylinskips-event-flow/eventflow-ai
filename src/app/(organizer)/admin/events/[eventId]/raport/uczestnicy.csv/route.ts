import { getOwnEvent } from "@/lib/events";
import { createAdminClient } from "@/lib/supabase/admin";
import { toExcelCsv } from "@/lib/csv";
import { formatDateTime } from "@/lib/format";

const STATUS: Record<string, string> = { approved: "zatwierdzony", pending: "oczekujący", rejected: "odrzucony" };

// Lista uczestników z obecnością — tylko właściciel wydarzenia (dane osobowe jego uczestników).
export async function GET(_req: Request, { params }: { params: Promise<{ eventId: string }> }) {
  const { eventId } = await params;
  const event = await getOwnEvent(eventId);
  if (!event) return new Response("Not found", { status: 404 });

  const { data } = await createAdminClient()
    .from("attendees")
    .select("first_name, last_name, email, company, job_title, status, created_at, checked_in_at")
    .eq("event_id", eventId)
    .order("last_name", { ascending: true });

  const rows = (data ?? []).map((a) => [
    a.first_name ?? "",
    a.last_name ?? "",
    a.email ?? "",
    a.company ?? "",
    a.job_title ?? "",
    STATUS[a.status as string] ?? (a.status as string),
    formatDateTime(a.created_at as string, event.timezone) ?? "",
    a.checked_in_at ? (formatDateTime(a.checked_in_at as string, event.timezone) ?? "tak") : "",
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

import { NextResponse } from "next/server";
import Papa from "papaparse";
import { getOwnEvent } from "@/lib/events";
import { createAdminClient } from "@/lib/supabase/admin";
import { fetchAllByKey } from "@/lib/paginate";

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ eventId: string; partnerId: string }> },
) {
  const { eventId, partnerId } = await params;

  // 1. Wydarzenie organizacji zalogowanego (właściciel albo organizator z zespołu).
  const event = await getOwnEvent(eventId);
  if (!event) {
    return NextResponse.json({ error: "Event not found" }, { status: 404 });
  }

  // 2. Weryfikacja że partner należy do tego eventu (zapobiega podmiance partnerId w URL)
  const admin = createAdminClient();
  const { data: partner } = await admin
    .from("partners")
    .select("id, name, event_id")
    .eq("id", partnerId)
    .eq("event_id", eventId)
    .maybeSingle();

  if (!partner) {
    return NextResponse.json({ error: "Partner not found" }, { status: 404 });
  }

  // 3. Pobierz leady — tylko uczestnicy z lead_consent_given=true. Komplet stronami po id
  // (PostgREST oddaje najwyżej 1000 wierszy na zapytanie); błąd bazy = brak pliku, nie niepełny plik.
  type LeadRow = {
    id: string;
    lead_consent_given: boolean;
    attendees: {
      first_name: string | null;
      last_name: string | null;
      email: string | null;
      company: string | null;
      job_title: string | null;
    } | null;
    lead_consents: {
      consented_at: string;
      consent_text_version: string | null;
    }[] | null;
  };

  const { data: rows, error } = await fetchAllByKey<LeadRow>((after, size) => {
    let q = admin
      .from("checkins")
      .select(
        "id, lead_consent_given, attendees(first_name, last_name, email, company, job_title), lead_consents(consented_at, consent_text_version)",
      )
      .eq("partner_id", partnerId)
      .eq("lead_consent_given", true)
      .order("id", { ascending: true })
      .limit(size);
    if (after !== null) q = q.gt("id", after);
    return q as unknown as PromiseLike<{ data: LeadRow[] | null; error: unknown }>;
  });
  if (error) {
    console.error("[partner-leads-csv] read failed:", (error as { code?: string }).code ?? "unknown");
    return NextResponse.json({ error: "Export unavailable" }, { status: 503 });
  }

  const csvData = rows.map((row) => {
    const a = row.attendees;
    // Bierzemy pierwszy wpis lead_consents (jeden checkin = jedna zgoda)
    const consent = Array.isArray(row.lead_consents)
      ? row.lead_consents[0]
      : row.lead_consents ?? null;

    return {
      first_name: a?.first_name ?? "",
      last_name: a?.last_name ?? "",
      email: a?.email ?? "",
      company: a?.company ?? "",
      job_title: a?.job_title ?? "",
      consented_at: consent?.consented_at ?? "",
      consent_text_version: consent?.consent_text_version ?? "",
    };
  });

  // Średnik: polski Excel dzieli kolumny po średniku (przecinek ląduje w jednej kolumnie).
  const csv = Papa.unparse(csvData, {
    delimiter: ";",
    columns: [
      "first_name",
      "last_name",
      "email",
      "company",
      "job_title",
      "consented_at",
      "consent_text_version",
    ],
  });

  const partnerName = (partner as { id: string; name: string; event_id: string }).name;
  const safeName = partnerName.replace(/[^a-z0-9_\-]/gi, "_").toLowerCase();

  // UTF-8 BOM żeby Excel nie krzaczył polskich znaków
  const bom = "﻿";

  return new Response(bom + csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="leads-${safeName}.csv"`,
    },
  });
}

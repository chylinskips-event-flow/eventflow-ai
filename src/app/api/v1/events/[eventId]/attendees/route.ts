import type { NextRequest } from "next/server";
import { apiEvent, authenticateApi } from "@/lib/api-auth";
import { apiAttendee, apiError, apiJson, apiList, ATTENDEE_API_COLUMNS, ATTENDEE_STATUSES, parseNewAttendee, parsePage } from "@/lib/api-core";
import { ACTIVE_REGISTRATION_STATUSES } from "@/lib/duplicate-registration";
import { importGuests, resendTicket } from "@/lib/guest-import";
import { DAILY_LIMITS, consumeDailyUsage } from "@/lib/usage-limits";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ eventId: string }> };

/**
 * GET /api/v1/events/{id}/attendees — uczestnicy od najwcześniej zapisanych.
 * Filtry: ?status=pending|approved|rejected, ?checked_in=true|false, ?created_since=ISO, ?email=
 */
export async function GET(request: NextRequest, { params }: Params) {
  const auth = await authenticateApi(request);
  if (!auth.ok) return auth.response;
  const found = await apiEvent(auth.ctx, (await params).eventId);
  if (!found.ok) return found.response;

  const q = request.nextUrl.searchParams;
  const page = parsePage(q);
  const status = q.get("status");
  const checkedIn = q.get("checked_in");
  const since = q.get("created_since");
  const email = q.get("email");
  if (status && !(ATTENDEE_STATUSES as readonly string[]).includes(status)) {
    return apiError(400, "invalid_request", "status: pending, approved albo rejected.");
  }
  if (checkedIn && checkedIn !== "true" && checkedIn !== "false") {
    return apiError(400, "invalid_request", "checked_in: true albo false.");
  }
  if (since && Number.isNaN(Date.parse(since))) {
    return apiError(400, "invalid_request", "created_since musi być datą ISO 8601.");
  }

  let query = createAdminClient()
    .from("attendees")
    .select(ATTENDEE_API_COLUMNS, { count: "exact" })
    .eq("event_id", found.event.id)
    .order("created_at", { ascending: true })
    .order("id", { ascending: true })
    .range(page.offset, page.offset + page.limit - 1);
  if (status) query = query.eq("status", status);
  if (checkedIn === "true") query = query.not("checked_in_at", "is", null);
  if (checkedIn === "false") query = query.is("checked_in_at", null);
  if (since) query = query.gte("created_at", new Date(since).toISOString());
  if (email) query = query.ilike("email", email.trim().replace(/[%_\\]/g, "\\$&"));
  const { data, count, error } = await query;
  if (error) return apiError(500, "server_error", "Błąd serwera. Spróbuj ponownie.");
  return apiList((data ?? []).map(apiAttendee), page, count ?? null);
}

/**
 * POST /api/v1/events/{id}/attendees — dodaje zatwierdzonego uczestnika (jak import gości).
 * Ten sam adres już zapisany → 200 z istniejącym uczestnikiem (bez duplikatu). send_ticket
 * (domyślnie true) wysyła mail z kodem QR.
 */
export async function POST(request: NextRequest, { params }: Params) {
  const auth = await authenticateApi(request, { write: true });
  if (!auth.ok) return auth.response;
  const found = await apiEvent(auth.ctx, (await params).eventId, { write: true });
  if (!found.ok) return found.response;
  const { event } = found;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError(400, "invalid_request", "Treść musi być poprawnym JSON-em.");
  }
  const parsed = parseNewAttendee(body);
  if (!parsed.ok) return apiError(400, "invalid_request", parsed.message);
  const input = parsed.value;

  const admin = createAdminClient();
  const findExisting = () =>
    admin
      .from("attendees")
      .select(ATTENDEE_API_COLUMNS)
      .eq("event_id", event.id)
      .in("status", [...ACTIVE_REGISTRATION_STATUSES])
      .ilike("email", input.email.replace(/[%_\\]/g, "\\$&"))
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

  const alreadyRegistered = (row: Parameters<typeof apiAttendee>[0]) =>
    apiJson({ data: apiAttendee(row), created: false, ticket_sent: false }, { status: 200 });

  const { data: existing } = await findExisting();
  if (existing) return alreadyRegistered(existing);

  // Maile z biletem z API: osobny dzienny limit (chroni przed wysyłką masową z domeny platformy).
  // Licznik jest zużywany przed zapisem: gdy równoległe zgłoszenie z tym samym adresem wygra
  // wyścig (niżej → 200 created:false), jednostka limitu przepada. Rzadki przypadek, a zwrot
  // wymagałby osobnej funkcji w bazie — świadomie zostawione.
  if (input.sendTicket && !(await consumeDailyUsage(auth.ctx.organizationId, "api_ticket_emails"))) {
    return apiError(
      429,
      "rate_limited",
      `Wyczerpano dzienny limit ${DAILY_LIMITS.api_ticket_emails} maili z biletem wysłanych przez API. Dodaj uczestnika z "send_ticket": false albo spróbuj jutro.`,
    );
  }

  const result = await importGuests(event, [
    { email: input.email, firstName: input.firstName, lastName: input.lastName, company: input.company, jobTitle: input.jobTitle },
  ]);
  // Adres zajęty w międzyczasie przez równoległe zgłoszenie (importGuests pominął wiersz albo
  // indeks unikalny wciąż odrzuca zapis) — odpowiadamy jak przy wcześniejszym sprawdzeniu.
  if ((result.ok && result.added === 0) || (!result.ok && result.reason === "conflict")) {
    const { data: winner } = await findExisting();
    if (winner) return alreadyRegistered(winner);
    return apiError(500, "server_error", "Błąd serwera. Spróbuj ponownie.");
  }
  if (!result.ok) {
    const limit = result.reason === "limit";
    return apiError(limit ? 422 : 500, limit ? "limit_reached" : "server_error", result.error);
  }

  const { data: created } = await findExisting();
  if (!created) return apiError(500, "server_error", "Nie udało się odczytać dodanego uczestnika.");

  let ticketSent = false;
  if (input.sendTicket && created.status === "approved") {
    const sent = await resendTicket(event, request.nextUrl.origin, created.id as string);
    ticketSent = sent.ok;
  }
  return apiJson(
    { data: apiAttendee({ ...created, ticket_sent_at: ticketSent ? new Date().toISOString() : created.ticket_sent_at }), created: true, ticket_sent: ticketSent },
    { status: 201 },
  );
}

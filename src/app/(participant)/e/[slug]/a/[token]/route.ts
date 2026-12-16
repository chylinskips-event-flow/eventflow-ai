import { NextResponse, type NextRequest } from "next/server";
import {
  getAttendeeByTokenAndSlug,
  setAttendeeSessionCookie,
} from "@/lib/attendee-session";
import { getOrigin } from "@/lib/request-origin";
import { buildEventInternalPath } from "@/lib/event-url";
import { isTransientDbError } from "@/lib/db-errors";
import { ACCESS_TOKEN_PATTERN } from "@/lib/access-link-core";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ slug: string; token: string }> },
) {
  const { slug, token } = await params;
  const origin = getOrigin(request.headers);

  function eventPath(path: string) {
    return new URL(buildEventInternalPath(slug, path, origin) || "/", origin);
  }

  let attendee: Awaited<ReturnType<typeof getAttendeeByTokenAndSlug>>;
  try {
    attendee = await getAttendeeByTokenAndSlug(token, slug);
  } catch (error) {
    if (!isTransientDbError(error)) throw error;
    // Chwilowa awaria bazy to NIE „nieprawidłowy link”: strona „invalid” proponuje
    // „Zarejestruj się”, co kończyło się podwójnymi rejestracjami. Odsyłamy na stronę
    // „spróbuj ponownie” z tym samym linkiem; ciasteczek nie ruszamy (sesja zostaje, jaka była).
    console.error("[access] attendee lookup failed:", error.code || "unknown");
    const retry = ACCESS_TOKEN_PATTERN.test(token) ? `&retry=${encodeURIComponent(token)}` : "";
    const response = NextResponse.redirect(eventPath(`/a/status?reason=unavailable${retry}`));
    // Odpowiedź z tokenem w adresie — bez cache po drodze.
    response.headers.set("Cache-Control", "no-store");
    return response;
  }

  if (!attendee) {
    return NextResponse.redirect(eventPath("/a/status?reason=invalid"));
  }

  if (attendee.status === "pending") {
    return NextResponse.redirect(eventPath("/a/status?reason=pending"));
  }

  if (attendee.status === "rejected") {
    return NextResponse.redirect(eventPath("/a/status?reason=rejected"));
  }

  // status === 'approved' — token może pochodzić z innego urządzenia niż to,
  // na którym odbyła się rejestracja (typowy scenariusz: rejestracja na
  // laptopie, skan QR telefonem na evencie), więc cookie ZAWSZE ustawiamy
  // tutaj na nowo, niezależnie od tego, czy już istnieje.
  const response = NextResponse.redirect(eventPath(""));
  // Cookie per wydarzenie — nie wylogowuje z innych wydarzeń w tej przeglądarce.
  setAttendeeSessionCookie(response.cookies, attendee.event_id, token);
  return response;
}

import { NextResponse, type NextRequest } from "next/server";
import {
  getAttendeeByTokenAndSlug,
  setAttendeeSessionCookie,
} from "@/lib/attendee-session";
import { getOrigin } from "@/lib/request-origin";
import { buildEventInternalPath } from "@/lib/event-url";
import { isTransientDbError } from "@/lib/db-errors";
import { accessNextPath, cancelCookieName, cancelCookieOptions } from "@/lib/cancel-link";

// Statyczna strona (bez danych z żądania): nie wymaga bazy, która właśnie nie odpowiada.
const UNAVAILABLE_HTML = `<!doctype html>
<html lang="pl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex"><title>Chwilowy problem z połączeniem</title>
<style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;font-family:system-ui,sans-serif;background:#f8fafc;color:#0f172a}
main{max-width:22rem;margin:1rem;padding:2rem;background:#fff;border-radius:1rem;box-shadow:0 10px 30px rgba(0,0,0,.08);text-align:center}
h1{font-size:1.25rem;margin:0 0 .5rem}p{color:#475569;margin:0 0 1.5rem}
a{display:inline-block;padding:.7rem 1.4rem;border-radius:.6rem;background:#0f172a;color:#fff;text-decoration:none;font-weight:600}</style>
</head><body><main><h1>Chwilowy problem z połączeniem</h1>
<p>Nie udało się sprawdzić linku. Twój link jest w porządku — spróbuj ponownie za chwilę.</p>
<a href="">Spróbuj ponownie</a></main></body></html>`;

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
    // „Zarejestruj się”, co kończyło się podwójnymi rejestracjami. Odpowiadamy 503 pod tym samym
    // adresem (bez przekierowania — token nie trafia do nowego URL ani historii), z „Spróbuj ponownie”,
    // które ładuje ten sam link. Ciasteczek nie ruszamy (sesja zostaje, jaka była).
    console.error("[access] attendee lookup failed:", error.code || "unknown");
    return new NextResponse(UNAVAILABLE_HTML, {
      status: 503,
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
        "Retry-After": "10",
        "Referrer-Policy": "no-referrer",
        "X-Robots-Tag": "noindex",
      },
    });
  }

  if (!attendee) {
    return NextResponse.redirect(eventPath("/a/status?reason=invalid"));
  }

  // ?next=odwolaj (link z maila): strona odwołania rezerwacji. Tylko wartości z listy, a cel to zawsze
  // podścieżka tego wydarzenia. Token idzie w krótkim cookie, nie w adresie — działa też dla osoby
  // oczekującej (bez sesji) i po odwołaniu (potwierdzenie). Tu niczego nie odwołujemy.
  const next = accessNextPath(request.nextUrl.searchParams.get("next"));
  const isCancelled = attendee.status === "rejected" && Boolean(attendee.cancelled_at);
  if (next && (attendee.status !== "rejected" || isCancelled)) {
    const response = NextResponse.redirect(eventPath(next));
    if (attendee.status === "approved") setAttendeeSessionCookie(response.cookies, attendee.event_id, token);
    response.cookies.set(cancelCookieName(attendee.event_id), token, cancelCookieOptions());
    return response;
  }

  if (attendee.status === "pending") {
    return NextResponse.redirect(eventPath("/a/status?reason=pending"));
  }

  if (attendee.status === "rejected") {
    return NextResponse.redirect(eventPath(`/a/status?reason=${isCancelled ? "cancelled" : "rejected"}`));
  }

  // status === 'approved' — token może pochodzić z innego urządzenia niż to,
  // na którym odbyła się rejestracja (typowy scenariusz: rejestracja na
  // laptopie, skan QR telefonem na evencie), więc cookie ZAWSZE ustawiamy
  // tutaj na nowo, niezależnie od tego, czy już istnieje.
  const response = NextResponse.redirect(eventPath(""));
  // Cookie per wydarzenie — nie wylogowuje z innych wydarzeń w tej przeglądarce.
  setAttendeeSessionCookie(response.cookies, attendee.event_id, token);
  // Strona odwołania ma dotyczyć tej osoby, a nie rezerwacji z wcześniej otwartego linku.
  if (request.cookies.has(cancelCookieName(attendee.event_id))) {
    response.cookies.delete(cancelCookieName(attendee.event_id));
  }
  return response;
}

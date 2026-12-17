import { NextResponse, type NextRequest } from "next/server";
import { getPublicEventBySlug } from "@/lib/public-event-cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { clientIpFromHeaders } from "@/lib/access-link-core";
import { deviceFrom, isBot, pageFromPath, visitorHash, visitSource } from "@/lib/page-visits-core";

// Statystyki strony wydarzenia: odsłona albo rejestracja (wysyłane przez navigator.sendBeacon).
// Bez ciasteczek; adres IP i przeglądarka służą tylko do dziennego skrótu odwiedzającego.
// Każdy błąd kończy się po cichu (204) — statystyki nigdy nie psują strony.

const MAX_BODY = 2000;
const done = () => new NextResponse(null, { status: 204 });

function warsawDay(now = new Date()) {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Warsaw" }).format(now);
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  const userAgent = request.headers.get("user-agent");
  if (isBot(userAgent)) return done();

  let body: Record<string, unknown>;
  try {
    const text = await request.text();
    if (text.length > MAX_BODY) return done();
    body = JSON.parse(text);
    if (!body || typeof body !== "object") return done();
  } catch {
    return done();
  }

  const { slug } = await params;
  const kind = body.kind === "registration" ? "registration" : body.kind === "view" ? "view" : null;
  const page = pageFromPath(body.path, slug);
  if (!kind || !page) return done();
  if (kind === "registration" && page !== "welcome" && page !== "checkout") return done();

  // Statystyki nigdy nie psują strony — chwilowy błąd bazy też kończy się cichym 204.
  const event = await getPublicEventBySlug(slug).catch(() => null);
  if (!event || (event.status !== "published" && event.status !== "live")) return done();

  // Ten sam helper co w limitach (x-vercel-forwarded-for → x-real-ip → x-forwarded-for).
  const ip = clientIpFromHeaders(request.headers);
  const salt = process.env.ANALYTICS_SALT || process.env.SUPABASE_SERVICE_ROLE_KEY || "eventro";
  const { source, medium, campaign } = visitSource({
    utmSource: body.utm_source,
    utmMedium: body.utm_medium,
    utmCampaign: body.utm_campaign,
    referrer: body.referrer,
    host: request.headers.get("host"),
  });

  const { error } = await createAdminClient().from("event_page_visits").insert({
    event_id: event.id,
    kind,
    page,
    visitor: visitorHash({ salt, day: warsawDay(), eventId: event.id, ip, userAgent: userAgent ?? "" }),
    source,
    medium,
    campaign,
    device: deviceFrom(userAgent),
  });
  if (error) console.warn("[visits] insert failed", JSON.stringify({ code: error.code, message: error.message }));
  return done();
}

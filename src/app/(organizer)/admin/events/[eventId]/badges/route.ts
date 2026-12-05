export const runtime = "nodejs";

import { NextRequest } from "next/server";
import React from "react";
import { renderToBuffer } from "@react-pdf/renderer";
import QRCode from "qrcode";
import { getOwnEvent } from "@/lib/events";
import { featureGate } from "@/lib/entitlements";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Attendee } from "@/lib/attendees";
import { dedupeById, fetchAllRows } from "@/lib/paginate";
import { BadgesPdf } from "./badge-pdf";
import { buildEventApexUrl } from "@/lib/event-url";
import { getOrigin } from "@/lib/request-origin";


export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ eventId: string }> },
) {
  const { eventId } = await params;

  // Authorization: only the event's organizer.
  const event = await getOwnEvent(eventId);
  if (!event) {
    return new Response("Not found", { status: 404 });
  }
  const gate = await featureGate(event.organization_id, "badges");
  if (!gate.ok) {
    return new Response(gate.message, {
      status: 403,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }

  const searchParams = request.nextUrl.searchParams;
  const rawFilter = searchParams.get("filter");
  const filter = rawFilter === "checkedin" || rawFilter === "all" ? rawFilter : "approved";
  const customTitle = searchParams.get("title") ?? undefined;

  const admin = createAdminClient();
  // Stronami — PostgREST zwraca maks. 1000 wierszy na zapytanie. Nowe zapytanie na każdą
  // stronę (builder PostgREST kumuluje parametry).
  const { data, error } = await fetchAllRows<Attendee>((from, to) => {
    let query = admin
      .from("attendees")
      .select("*")
      .eq("event_id", eventId);

    if (filter === "approved") {
      query = query.eq("status", "approved");
    } else if (filter === "checkedin") {
      query = (query as typeof query).not("checked_in_at", "is", null);
    }
    // filter === "all" → no additional constraint

    // id na końcu: stały porządek przy równych nazwiskach.
    return query
      .order("last_name", { ascending: true })
      .order("first_name", { ascending: true })
      .order("id", { ascending: true })
      .range(from, to);
  });

  if (error) {
    console.error("[badges] DB error:", (error as { message?: string }).message);
    return new Response("Database error", { status: 500 });
  }

  // Strony mogą się nakładać przy zapisach w trakcie pobierania — jeden identyfikator na osobę.
  const attendees = dedupeById((data ?? []) as Attendee[]);
  if (attendees.length === 0) {
    return new Response("No attendees found for this filter", { status: 404 });
  }

  // Generate QR codes (contact exchange URL) for every attendee.
  // Adres z NEXT_PUBLIC_ROOT_DOMAIN albo z adresu żądania (Preview, lokalnie) — nie zawsze produkcja.
  const eventUrl = buildEventApexUrl(event.slug, getOrigin(request.headers));
  const contactUrl = (code: string) => `${eventUrl}/connect/${code}`;

  const qrEntries = await Promise.all(
    attendees.map(async (a) => {
      const dataUrl = await QRCode.toDataURL(contactUrl(a.contact_code), {
        type: "image/png",
        width: 200,
        margin: 1,
        color: { dark: "#111111", light: "#ffffff" },
      });
      return [a.id, dataUrl] as const;
    }),
  );
  const qrDataUrls = Object.fromEntries(qrEntries);

  const pdfBuffer = await renderToBuffer(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    React.createElement(BadgesPdf, { event, attendees, customTitle, qrDataUrls }) as any,
  );

  const safeSlug = event.slug.replace(/[^a-z0-9-]/g, "");
  return new Response(new Uint8Array(pdfBuffer), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="identyfikatory-${safeSlug}-${filter}.pdf"`,
    },
  });
}

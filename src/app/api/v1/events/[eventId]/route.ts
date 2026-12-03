import type { NextRequest } from "next/server";
import { apiEvent, authenticateApi } from "@/lib/api-auth";
import { apiEventShape } from "@/lib/api-core";
import { buildEventApexUrl } from "@/lib/event-url";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

/** GET /api/v1/events/{id} — wydarzenie z liczbami uczestników. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ eventId: string }> }) {
  const auth = await authenticateApi(request);
  if (!auth.ok) return auth.response;
  const found = await apiEvent(auth.ctx, (await params).eventId);
  if (!found.ok) return found.response;
  const { event } = found;

  const admin = createAdminClient();
  const count = (filter: (q: ReturnType<typeof base>) => ReturnType<typeof base>) => filter(base()).then((r) => r.count ?? 0);
  const base = () => admin.from("attendees").select("id", { count: "exact", head: true }).eq("event_id", event.id);
  const [approved, pending, checkedIn] = await Promise.all([
    count((q) => q.eq("status", "approved")),
    count((q) => q.eq("status", "pending")),
    count((q) => q.eq("status", "approved").not("checked_in_at", "is", null)),
  ]);

  return Response.json(
    {
      data: {
        ...apiEventShape(event, buildEventApexUrl(event.slug, request.nextUrl.origin)),
        counts: { approved, pending, checked_in: checkedIn },
      },
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

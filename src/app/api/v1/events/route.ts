import type { NextRequest } from "next/server";
import { authenticateApi } from "@/lib/api-auth";
import { apiError, apiEventShape, apiList, parsePage } from "@/lib/api-core";
import { buildEventApexUrl } from "@/lib/event-url";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

const STATUSES = new Set(["draft", "published", "live", "completed", "archived"]);

/** GET /api/v1/events — wydarzenia organizacji (bez usuniętych), od najnowszego terminu. ?status= */
export async function GET(request: NextRequest) {
  const auth = await authenticateApi(request);
  if (!auth.ok) return auth.response;
  const params = request.nextUrl.searchParams;
  const page = parsePage(params);
  const status = params.get("status");
  if (status && !STATUSES.has(status)) return apiError(400, "invalid_request", "Nieznany status wydarzenia.");

  let query = createAdminClient()
    .from("events")
    .select("id, name, slug, status, starts_at, ends_at, timezone, location, registration_open, requires_approval", { count: "exact" })
    .eq("organization_id", auth.ctx.organizationId)
    .is("deleted_at", null)
    .order("starts_at", { ascending: false, nullsFirst: false })
    .range(page.offset, page.offset + page.limit - 1);
  if (status) query = query.eq("status", status);
  const { data, count, error } = await query;
  if (error) return apiError(500, "server_error", "Błąd serwera. Spróbuj ponownie.");

  const origin = request.nextUrl.origin;
  return apiList((data ?? []).map((e) => apiEventShape(e, buildEventApexUrl(e.slug, origin))), page, count ?? null);
}

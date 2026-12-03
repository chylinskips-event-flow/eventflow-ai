import type { NextRequest } from "next/server";
import { apiEvent, authenticateApi } from "@/lib/api-auth";
import { apiError } from "@/lib/api-core";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

type SpeakerRef = { role: string; position: number; speakers: { id: string; first_name: string | null; last_name: string | null; company: string | null } | null };

/** GET /api/v1/events/{id}/sessions — agenda z prelegentami, w kolejności godzin. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ eventId: string }> }) {
  const auth = await authenticateApi(request);
  if (!auth.ok) return auth.response;
  const found = await apiEvent(auth.ctx, (await params).eventId);
  if (!found.ok) return found.response;

  const { data, error } = await createAdminClient()
    .from("sessions")
    .select("id, title, description, track, room, starts_at, ends_at, session_speakers(role, position, speakers(id, first_name, last_name, company))")
    .eq("event_id", found.event.id)
    .order("starts_at", { ascending: true, nullsFirst: false })
    .limit(1000);
  if (error) return apiError(500, "server_error", "Błąd serwera. Spróbuj ponownie.");

  const sessions = (data ?? []).map((s) => {
    const refs = ((s as unknown as { session_speakers?: SpeakerRef[] }).session_speakers ?? []).filter((r) => r.speakers);
    refs.sort((a, b) => a.position - b.position);
    return {
      id: s.id,
      title: s.title,
      description: s.description,
      track: s.track,
      room: s.room,
      starts_at: s.starts_at,
      ends_at: s.ends_at,
      speakers: refs.map((r) => ({
        id: r.speakers!.id,
        first_name: r.speakers!.first_name,
        last_name: r.speakers!.last_name,
        company: r.speakers!.company,
        role: r.role,
      })),
    };
  });
  return Response.json({ data: sessions }, { headers: { "Cache-Control": "no-store" } });
}

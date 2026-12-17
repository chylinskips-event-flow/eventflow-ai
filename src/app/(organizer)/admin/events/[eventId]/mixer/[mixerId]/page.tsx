import { notFound } from "next/navigation";
import { getOwnEvent } from "@/lib/events";
import {
  getMixer,
  getMixerParticipants,
  getMixerPlan,
  getMixerRounds,
} from "@/lib/mixer/getters";
import { createAdminClient } from "@/lib/supabase/admin";
import { selectAllById } from "@/lib/paginate";
import { MixerDetail } from "./mixer-detail";
import { featureGate } from "@/lib/entitlements";
import { FeatureLockedPage } from "@/components/upgrade-notice";
import { resolveTabKey } from "@/lib/url-tabs";
import { MIXER_DEFAULT_TAB, enabledTabKeys, mixerTabs } from "@/lib/organizer-tabs";

export default async function MixerDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ eventId: string; mixerId: string }>;
  searchParams: Promise<{ tab?: string | string[] }>;
}) {
  const [{ eventId, mixerId }, { tab }] = await Promise.all([params, searchParams]);

  const [event, mixer, participants, plan, rounds] = await Promise.all([
    getOwnEvent(eventId),
    getMixer(mixerId, eventId),
    getMixerParticipants(mixerId, eventId),
    getMixerPlan(mixerId, eventId),
    getMixerRounds(mixerId, eventId),
  ]);

  if (!event || !mixer) notFound();

  const gate = await featureGate(event.organization_id, "business_mixer");
  if (!gate.ok) return <FeatureLockedPage title="Business Mixer" message={gate.message} />;

  // Zatwierdzeni uczestnicy do „Dodaj z listy”: komplet stronami po id (PostgREST oddaje najwyżej
  // 1000 wierszy na zapytanie), alfabetycznie w JS.
  const supabase = createAdminClient();
  const rawAttendees = await selectAllById<{
    id: string;
    first_name: string | null;
    last_name: string | null;
    company: string | null;
  }>("mixer picker attendees", (after, size) => {
    let q = supabase
      .from("attendees")
      .select("id, first_name, last_name, company")
      .eq("event_id", eventId)
      .eq("status", "approved")
      .order("id", { ascending: true })
      .limit(size);
    if (after !== null) q = q.gt("id", after);
    return q;
  });
  const plCollator = new Intl.Collator("pl");
  rawAttendees.sort(
    (a, b) =>
      plCollator.compare(a.last_name ?? "", b.last_name ?? "") ||
      plCollator.compare(a.first_name ?? "", b.first_name ?? "") ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );

  const attendees = rawAttendees.map((a) => ({
    id: a.id,
    name: `${a.first_name ?? ""} ${a.last_name ?? ""}`.trim(),
    company: a.company ?? null,
  }));

  // IDs already in mixer (any status) — to filter out of "add" dialog
  const existingIds = new Set(
    participants.map((p) => p.attendee_id).filter((id): id is string => id != null),
  );

  // „Plan” w szkicu jest nieaktywny — `?tab=plan` otwiera wtedy domyślną zakładkę.
  const activeCount = participants.filter((p) => p.status === "active").length;
  const initialTab = resolveTabKey(
    tab,
    enabledTabKeys(mixerTabs({ status: mixer.status, activeCount })),
    MIXER_DEFAULT_TAB,
  );

  return (
    <MixerDetail
      initialTab={initialTab}
      eventId={eventId}
      mixer={mixer}
      participants={participants}
      plan={plan}
      rounds={rounds}
      allAttendees={attendees}
      existingAttendeeIds={[...existingIds]}
    />
  );
}

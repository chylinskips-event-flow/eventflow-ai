// Stan sesji na żywo dla zalogowanego uczestnika (pytania, głosy, ankieta) jako JSON.
// Strona sesji odpytuje tę trasę co ok. 10 s zamiast router.refresh() całej strony.
// Uczestnik zawsze z cookie (świeżo), dane wspólne sali z krótkiego cache (engagement-live.ts).
import { getCurrentAttendee } from "@/lib/attendee-session";
import { buildParticipantEngagement, readMyPollAnswer, readMyQuestionVotes } from "@/lib/engagement";
import { getSessionAccessCached, getSessionSharedStateCached } from "@/lib/engagement-live";
import { canAskQuestions, canRateSession } from "@/lib/engagement-core";
import type { LiveSnapshot } from "@/lib/engagement-live-core";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Odpowiedź zależy od cookie uczestnika — nie może trafić do żadnego wspólnego cache po drodze.
const NO_STORE = { "Cache-Control": "private, no-store" };

function status(code: number, error: string) {
  return Response.json({ error }, { status: code, headers: NO_STORE });
}

export async function GET(_request: Request, { params }: { params: Promise<{ slug: string; sessionId: string }> }) {
  const { slug, sessionId } = await params;
  if (!UUID.test(sessionId)) return status(404, "not_found");

  try {
    const [attendee, access] = await Promise.all([
      getCurrentAttendee(slug),
      getSessionAccessCached(slug, sessionId),
    ]);
    if (!attendee) return status(401, "unauthorized");
    if (!access || access.event.id !== attendee.event_id || !access.liveQa) return status(404, "not_found");

    const [shared, votedQuestionIds] = await Promise.all([
      getSessionSharedStateCached(sessionId),
      readMyQuestionVotes(sessionId, attendee.id),
    ]);
    const myOptionId = shared.poll ? await readMyPollAnswer(shared.poll.id, attendee.id) : null;
    const { myFeedback, ...engagement } = buildParticipantEngagement(
      shared,
      { votedQuestionIds, myOptionId, myFeedback: null },
      attendee.id,
    );
    void myFeedback;
    const body: LiveSnapshot = {
      ...engagement,
      flags: {
        canAsk: canAskQuestions(access.event.status),
        canRate: canRateSession(access.session, access.event.status, new Date()),
        questionsEnabled: access.session.questions_enabled,
      },
    };
    return Response.json(body, { headers: NO_STORE });
  } catch {
    // Chwilowy błąd bazy: klient zostaje przy tym, co pokazuje, i spróbuje później.
    console.error("[engagement] live state failed");
    return status(503, "unavailable");
  }
}

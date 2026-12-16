import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { ListTodo, Ticket, Trophy } from "lucide-react";
import { getEventBySlugForRegistration } from "@/lib/events";
import { getCurrentAttendee } from "@/lib/attendee-session";
import { getOrigin } from "@/lib/request-origin";
import { buildEventInternalPath } from "@/lib/event-url";
import { createAdminClient } from "@/lib/supabase/admin";
import { throwIfDbError } from "@/lib/db-errors";
import { computeLevel, LEVEL_LABELS } from "@/lib/gamification";
import type { GamificationLevel } from "@/lib/gamification";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { SectionHero, SectionHeroAction, SectionHeroMedia } from "@/components/participant/section-hero";
import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";

const LEVEL_BADGE: Record<GamificationLevel, string> = {
  explorer:   "bg-secondary text-muted-foreground",
  connector:  "bg-coral text-[#171A2B]",
  networker:  "bg-aqua text-[#171A2B]",
  ambassador: "bg-amber-400 text-[#171A2B]",
};

const TOP_LIMIT = 10;

type RankingRow = {
  id: string;
  first_name: string | null;
  last_name: string | null;
  company: string | null;
  avatar_url: string | null;
  points: number;
  created_at: string;
};

type RankKey = { id: string; points: number; created_at: string };

/** Porządek rankingu: więcej punktów, potem wcześniejsza rejestracja, potem id (bez remisów). */
function ranksBefore(a: RankKey, b: RankKey): boolean {
  if (a.points !== b.points) return a.points > b.points;
  if (a.created_at !== b.created_at) return a.created_at < b.created_at;
  return a.id < b.id;
}

/**
 * Ilu zatwierdzonych uczestników jest w rankingu przed danym (porządek jak w ranksBefore). Trzy
 * zliczenia count head — bez wierszy (PostgREST i tak ciąłby odczyt listy do 1000).
 */
async function countAhead(
  supabase: ReturnType<typeof createAdminClient>,
  eventId: string,
  me: RankKey,
): Promise<number> {
  const base = () =>
    supabase
      .from("attendees")
      .select("id", { count: "exact", head: true })
      .eq("event_id", eventId)
      .eq("status", "approved");
  const [more, sameEarlier, sameTime] = await Promise.all([
    base().gt("points", me.points),
    base().eq("points", me.points).lt("created_at", me.created_at),
    // Ta sama chwila rejestracji (np. import gości jednym zapytaniem) — rozstrzyga id.
    base().eq("points", me.points).eq("created_at", me.created_at).lt("id", me.id),
  ]);
  throwIfDbError("ranking position", more.error);
  throwIfDbError("ranking position", sameEarlier.error);
  throwIfDbError("ranking position", sameTime.error);
  return (more.count ?? 0) + (sameEarlier.count ?? 0) + (sameTime.count ?? 0);
}

/** Bezpiecznik: ukrytych przed dziesiątym widocznym bywa kilku; powyżej limitu — miejsca bez przesunięcia. */
const HIDDEN_AHEAD_MAX = 500;

function RankBadge({ rank }: { rank: number }) {
  if (rank === 1)
    return <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-amber-400 text-xs font-bold text-[#171A2B]">1</span>;
  if (rank === 2)
    return <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-slate-300 text-xs font-bold text-slate-700">2</span>;
  if (rank === 3)
    return <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-amber-700 text-xs font-bold text-white">3</span>;
  return <span className="w-8 shrink-0 text-center text-sm text-muted-foreground">#{rank}</span>;
}

export default async function RankingPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const origin = getOrigin(await headers());
  const eventRoot = buildEventInternalPath(slug, "", origin) || "/";
  const attendee = await getCurrentAttendee(slug);
  if (!attendee) redirect(eventRoot);

  const event = await getEventBySlugForRegistration(slug);
  if (!event) redirect(eventRoot);
  if (!event.gamification_enabled) redirect(eventRoot);

  const supabase = createAdminClient();
  const myPoints = attendee.points ?? 0;

  // Miejsce liczymy wśród WSZYSTKICH zatwierdzonych (także ukrytych w networkingu), a Top 10
  // pokazuje tylko widocznych — z ich miejscem globalnym. Bez czytania całej listy: PostgREST
  // i tak tnie odczyt do 1000 wierszy (dalsi uczestnicy widzieli „—”).
  const [topRes, myRank] = await Promise.all([
    supabase
      .from("attendees")
      .select("id, first_name, last_name, company, avatar_url, points, created_at")
      .eq("event_id", event.id)
      .eq("status", "approved")
      .eq("networking_visible", true)
      .order("points", { ascending: false })
      .order("created_at", { ascending: true })
      .order("id", { ascending: true })
      .limit(TOP_LIMIT),
    // getCurrentAttendee zwraca tylko zatwierdzonego, więc należy do rankingu.
    countAhead(supabase, event.id, { id: attendee.id, points: myPoints, created_at: attendee.created_at }).then(
      (n) => n + 1,
    ),
  ]);
  throwIfDbError("ranking top", topRes.error);
  const top10 = (topRes.data ?? []) as RankingRow[];

  // Miejsce globalne wierszy Top 10 = pozycja wśród widocznych + ukryci przed nim. Jedno zapytanie:
  // ukryci z co najmniej tyloma punktami co dziesiąty widoczny (zwykle nikt albo kilka osób).
  const globalRankMap = new Map<string, number>();
  const last = top10[top10.length - 1];
  let hidden: RankKey[] = [];
  if (last) {
    const hiddenRes = await supabase
      .from("attendees")
      .select("id, points, created_at")
      .eq("event_id", event.id)
      .eq("status", "approved")
      .eq("networking_visible", false)
      .gte("points", last.points)
      .order("points", { ascending: false })
      .order("created_at", { ascending: true })
      .order("id", { ascending: true })
      .limit(HIDDEN_AHEAD_MAX);
    throwIfDbError("ranking hidden", hiddenRes.error);
    hidden = (hiddenRes.data ?? []) as RankKey[];
  }
  top10.forEach((r, i) => {
    const hiddenAhead = hidden.filter((h) => ranksBefore(h, r)).length;
    globalRankMap.set(r.id, i + 1 + hiddenAhead);
  });

  const myLevel = computeLevel(myPoints);

  const inTop10 = top10.some((r) => r.id === attendee.id);

  const lotteryTickets =
    event.lottery_points_per_ticket && event.lottery_points_per_ticket > 0
      ? Math.floor(myPoints / event.lottery_points_per_ticket)
      : null;

  return (
    <main className="mx-auto flex w-full max-w-2xl flex-col gap-6 p-4 pb-8">
      <SectionHero
        eyebrow={event.name}
        backgroundSrc={event.banner_url}
        headline="Ranking"
        subtitle="Najaktywniejsi uczestnicy wydarzenia."
        backHref={eventRoot}
        media={<SectionHeroMedia icon={Trophy} />}
        actions={
          <SectionHeroAction href={buildEventInternalPath(slug, "/quests", origin)}>
            <ListTodo className="size-4" aria-hidden="true" /> Twoje zadania
          </SectionHeroAction>
        }
      />

      {/* Twoja pozycja — bez imienia i nazwiska (wiersz z nazwiskiem jest w rankingu niżej). */}
      <Card className="bg-primary/5 ring-1 ring-primary/20">
        <CardContent className="grid grid-cols-3 divide-x text-center">
          <div className="flex flex-col gap-0.5 px-2">
            <span className="text-xs text-muted-foreground">Twoje miejsce</span>
            <span className="text-2xl font-bold tabular-nums">{myRank !== null ? `#${myRank}` : "—"}</span>
          </div>
          <div className="flex flex-col gap-0.5 px-2">
            <span className="text-xs text-muted-foreground">Punkty</span>
            <span className="text-2xl font-bold tabular-nums">{myPoints}</span>
          </div>
          <div className="flex flex-col items-center gap-1 px-2">
            <span className="text-xs text-muted-foreground">Poziom</span>
            <span className={cn("rounded-full px-2.5 py-1 text-xs font-semibold", LEVEL_BADGE[myLevel])}>
              {LEVEL_LABELS[myLevel]}
            </span>
          </div>
          {lotteryTickets !== null && (
            <p className="col-span-3 mt-4 flex items-center justify-center gap-2 border-t pt-3 text-sm">
              <Ticket className="size-4 text-primary" aria-hidden="true" />
              <span>
                Losy w loterii: <strong className="tabular-nums">{lotteryTickets}</strong>
                <span className="text-muted-foreground"> · 1 los za każde {event.lottery_points_per_ticket} pkt</span>
              </span>
            </p>
          )}
        </CardContent>
      </Card>

      <h2 className="-mb-2 text-xs font-semibold tracking-wider text-muted-foreground uppercase">Top 10</h2>

      {/* TOP 10 */}
      {top10.length === 0 ? (
        <Card>
          <CardContent className="py-8 text-center text-muted-foreground">
            Ranking pojawi się, gdy uczestnicy zdobędą pierwsze punkty.
          </CardContent>
        </Card>
      ) : (
        <div className="flex flex-col gap-2">
          {top10.map((r) => {
            const globalRank = globalRankMap.get(r.id) ?? 0;
            const fullName = [r.first_name, r.last_name].filter(Boolean).join(" ");
            const initials = [r.first_name?.[0], r.last_name?.[0]].filter(Boolean).join("");
            const level = computeLevel(r.points);
            const isSelf = r.id === attendee.id;

            return (
              <Card
                key={r.id}
                className={cn(
                  isSelf && "border-primary bg-primary/5",
                  !isSelf && globalRank <= 3 && "bg-gradient-to-r from-amber-50/80 to-card dark:from-amber-950/20",
                )}
              >
                <CardContent className="flex items-center gap-3 py-3">
                  <RankBadge rank={globalRank} />
                  <Avatar className="size-10 shrink-0">
                    <AvatarImage src={r.avatar_url ?? undefined} alt={fullName} />
                    <AvatarFallback>{initials || "?"}</AvatarFallback>
                  </Avatar>
                  <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <span className="font-medium leading-tight break-words">
                      {fullName || "Uczestnik"}
                      {isSelf && <span className="ml-1 text-xs text-primary">(Ty)</span>}
                    </span>
                    <span className="flex min-w-0 items-center gap-1.5">
                      <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold", LEVEL_BADGE[level] ?? "bg-secondary text-muted-foreground")}>
                        {LEVEL_LABELS[level]}
                      </span>
                      {r.company && <span className="truncate text-xs text-muted-foreground">{r.company}</span>}
                    </span>
                  </div>
                  <span className="shrink-0 text-sm font-bold tabular-nums">{r.points} pkt</span>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {/* Własna pozycja gdy poza TOP 10 */}
      {!inTop10 && myRank !== null && (
        <Card className="border-primary/40 bg-primary/5">
          <CardContent className="flex items-center gap-3 py-3">
            <RankBadge rank={myRank} />
            <Avatar className="size-10 shrink-0">
              <AvatarImage src={attendee.avatar_url ?? undefined} alt="" />
              <AvatarFallback>
                {[attendee.first_name?.[0], attendee.last_name?.[0]].filter(Boolean).join("") || "?"}
              </AvatarFallback>
            </Avatar>
            <div className="flex flex-1 flex-col min-w-0">
              <span className="font-medium">
                {[attendee.first_name, attendee.last_name].filter(Boolean).join(" ") || "Ty"}
                <span className="ml-1 text-xs text-primary">(Ty)</span>
              </span>
              <span className="text-xs text-muted-foreground">Twoja pozycja</span>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${LEVEL_BADGE[myLevel] ?? "bg-secondary text-muted-foreground"}`}>
                {LEVEL_LABELS[myLevel]}
              </span>
              <span className="text-sm font-bold tabular-nums">{myPoints} pkt</span>
            </div>
          </CardContent>
        </Card>
      )}

    </main>
  );
}

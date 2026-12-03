"use client";

import { useState, useTransition } from "react";
import { Coffee, MapPin, Pencil, Timer, Trash2, UserRound } from "lucide-react";
import { deleteSession } from "./actions";
import type { Session } from "@/lib/sessions";
import {
  formatDay,
  formatTime,
  getDateGroupKey,
  pluralizePl,
} from "@/lib/format";
import type { Speaker } from "@/lib/speakers";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { SessionFormDialog } from "./session-form-dialog";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";

// Każda sala dostaje stały kolor (wg kolejności w ustawieniach), żeby równoległe
// sesje dało się rozróżnić na pierwszy rzut oka.
const ROOM_TONES = [
  "bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-200",
  "bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-200",
  "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200",
  "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200",
  "bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-200",
];

function minutesBetween(from: string | null, to: string | null): number | null {
  if (!from || !to) return null;
  return Math.round((new Date(to).getTime() - new Date(from).getTime()) / 60000);
}

function formatDuration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m} min`;
  return m === 0 ? `${h} h` : `${h} h ${m} min`;
}

function speakerName(speaker: Speaker): string {
  return [speaker.first_name, speaker.last_name].filter(Boolean).join(" ");
}

function speakerInitials(speaker: Speaker): string {
  return [speaker.first_name?.[0], speaker.last_name?.[0]].filter(Boolean).join("") || "?";
}

function SessionRow({
  eventId,
  session,
  speakers,
  existingSessions,
  roomNames,
  timezone,
}: {
  eventId: string;
  session: Session;
  speakers: Speaker[];
  existingSessions: Session[];
  roomNames: string[];
  timezone: string | null;
}) {
  const [isDeleteOpen, setIsDeleteOpen] = useState(false);
  const [isDeleting, startDeleteTransition] = useTransition();
  const [deleteError, setDeleteError] = useState<string | null>(null);

  function handleDelete() {
    setDeleteError(null);
    startDeleteTransition(async () => {
      const result = await deleteSession(eventId, session.id);
      if (result.status === "error") {
        setDeleteError(result.message ?? "Nie udało się usunąć sesji.");
        return;
      }
      setIsDeleteOpen(false);
    });
  }

  const start = formatTime(session.starts_at, timezone);
  const end = formatTime(session.ends_at, timezone);
  const duration = minutesBetween(session.starts_at, session.ends_at);
  const roomIndex = session.room ? roomNames.indexOf(session.room) : -1;
  const roomTone =
    roomIndex >= 0 ? ROOM_TONES[roomIndex % ROOM_TONES.length] : "bg-muted text-muted-foreground";
  const presenters = session.speakers.filter((entry) => entry.role !== "moderator");
  const moderators = session.speakers.filter((entry) => entry.role === "moderator");

  return (
    <li className="relative flex gap-3 sm:gap-4">
      <div className="flex w-12 shrink-0 flex-col items-end pt-3 text-right sm:w-16 sm:pt-4">
        <span className="text-sm font-semibold tabular-nums sm:text-base">{start ?? "—"}</span>
        {end && <span className="text-xs text-muted-foreground tabular-nums">{end}</span>}
      </div>
      <div className="relative flex w-3 shrink-0 justify-center" aria-hidden="true">
        <span className="absolute inset-y-0 w-px bg-border" />
        <span className="relative mt-4 size-3 rounded-full border-2 border-primary bg-background sm:mt-5" />
      </div>
      <div
        data-slot="card"
        className="mb-3 flex min-w-0 flex-1 gap-2 rounded-2xl border bg-card p-3 shadow-xs transition-colors hover:border-primary/30 sm:gap-3 sm:p-4"
      >
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <div className="flex flex-wrap gap-1.5">
            {session.room && (
              <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs", roomTone)}>
                <MapPin className="size-3" aria-hidden="true" />
                {session.room}
              </span>
            )}
            {duration !== null && duration > 0 && (
              <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
                <Timer className="size-3" aria-hidden="true" />
                {formatDuration(duration)}
              </span>
            )}
          </div>
          <p className="font-semibold leading-snug">{session.title}</p>
          {session.description && (
            <p className="line-clamp-2 text-xs text-muted-foreground">{session.description}</p>
          )}
          {session.speakers.length === 0 ? (
            <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
              <UserRound className="size-4" aria-hidden="true" />
              Brak prelegenta
            </p>
          ) : (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
              {[...presenters, ...moderators].map((entry) => (
                <span key={`${entry.role}-${entry.speaker.id}`} className="flex min-w-0 items-center gap-1.5 text-sm">
                  {entry.speaker.photo_url ? (
                    // eslint-disable-next-line @next/next/no-img-element -- zdjęcie z publicznego bucketu
                    <img
                      src={entry.speaker.photo_url}
                      alt=""
                      className="size-6 shrink-0 rounded-full object-cover"
                    />
                  ) : (
                    <span
                      aria-hidden="true"
                      className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-[10px] font-semibold text-primary"
                    >
                      {speakerInitials(entry.speaker)}
                    </span>
                  )}
                  <span className="min-w-0 leading-tight">
                    {entry.role === "moderator" && (
                      <span className="text-muted-foreground">Moderator: </span>
                    )}
                    {speakerName(entry.speaker)}
                  </span>
                </span>
              ))}
            </div>
          )}
        </div>
        <div className="flex shrink-0 items-start gap-1 max-sm:flex-col">
          <SessionFormDialog
            eventId={eventId}
            eventTimezone={timezone}
            session={session}
            speakers={speakers}
            existingSessions={existingSessions}
            roomNames={roomNames}
            trigger={
              <Button variant="outline" size="icon-sm" aria-label={`Edytuj sesję: ${session.title}`}>
                <Pencil aria-hidden="true" />
              </Button>
            }
          />
          <AlertDialog
            open={isDeleteOpen}
            onOpenChange={(open) => {
              if (isDeleting) return;
              setIsDeleteOpen(open);
            }}
          >
            <AlertDialogTrigger asChild>
              <Button
                variant="ghost"
                size="icon-sm"
                className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                aria-label={`Usuń sesję: ${session.title}`}
              >
                <Trash2 aria-hidden="true" />
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Usunąć sesję?</AlertDialogTitle>
                <AlertDialogDescription>
                  Usunięcie sesji „{session.title}” jest nieodwracalne.
                </AlertDialogDescription>
              </AlertDialogHeader>
              {deleteError && (
                <p className="text-sm text-destructive">{deleteError}</p>
              )}
              <AlertDialogFooter>
                <AlertDialogCancel disabled={isDeleting}>Anuluj</AlertDialogCancel>
                <Button variant="destructive" onClick={handleDelete} disabled={isDeleting}>
                  {isDeleting ? "Usuwanie..." : "Usuń"}
                </Button>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      </div>
    </li>
  );
}

/** Wolny czas między sesjami tego samego dnia (tylko gdy żadna sesja go nie zajmuje). */
function BreakRow({ minutes }: { minutes: number }) {
  return (
    <li className="flex gap-3 sm:gap-4" aria-label={`Przerwa ${formatDuration(minutes)}`}>
      <div className="w-12 shrink-0 sm:w-16" />
      <div className="relative flex w-3 shrink-0 justify-center" aria-hidden="true">
        <span className="absolute inset-y-0 w-px border-l border-dashed" />
      </div>
      <p className="mb-3 inline-flex items-center gap-1.5 self-center rounded-full border border-dashed px-2.5 py-0.5 text-xs text-muted-foreground">
        <Coffee className="size-3.5" aria-hidden="true" />
        Przerwa · {formatDuration(minutes)}
      </p>
    </li>
  );
}

export function SessionList({
  eventId,
  sessions,
  speakers,
  roomNames,
  timezone,
}: {
  eventId: string;
  sessions: Session[];
  speakers: Speaker[];
  roomNames: string[];
  timezone: string | null;
}) {
  const groups = new Map<string, Session[]>();
  for (const session of sessions) {
    const key = getDateGroupKey(session.starts_at, timezone);
    const group = groups.get(key) ?? [];
    group.push(session);
    groups.set(key, group);
  }

  return (
    <div className="flex flex-col gap-6">
      {Array.from(groups.entries()).map(([key, group]) => {
        let busyUntil: string | null = null;
        return (
          <section key={key} className="flex flex-col gap-3">
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-semibold first-letter:uppercase">
                {key === "no-date"
                  ? "Bez ustalonej daty"
                  : formatDay(group[0].starts_at, timezone)}
              </h2>
              <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
                {group.length} {pluralizePl(group.length, ["sesja", "sesje", "sesji"])}
              </span>
            </div>
            <ol className="flex flex-col">
              {group.flatMap((session) => {
                const items = [];
                const gap = minutesBetween(busyUntil, session.starts_at);
                if (gap !== null && gap > 0) {
                  items.push(<BreakRow key={`break-${session.id}`} minutes={gap} />);
                }
                if (session.ends_at && (!busyUntil || new Date(session.ends_at) > new Date(busyUntil))) {
                  busyUntil = session.ends_at;
                }
                items.push(
                  <SessionRow
                    key={session.id}
                    eventId={eventId}
                    session={session}
                    speakers={speakers}
                    existingSessions={sessions}
                    roomNames={roomNames}
                    timezone={timezone}
                  />,
                );
                return items;
              })}
            </ol>
          </section>
        );
      })}
    </div>
  );
}

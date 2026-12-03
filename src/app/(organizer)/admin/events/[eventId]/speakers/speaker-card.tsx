"use client";

import { useState, useTransition } from "react";
import { Building2, CalendarDays, Pencil, Trash2 } from "lucide-react";
import { deleteSpeaker } from "./actions";
import type { Speaker } from "@/lib/speakers";
import { pluralizePl } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { SpeakerFormDialog } from "./speaker-form-dialog";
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

export function SpeakerCard({
  eventId,
  speaker,
  sessionCount = 0,
  moderatedCount = 0,
}: {
  eventId: string;
  speaker: Speaker;
  sessionCount?: number;
  moderatedCount?: number;
}) {
  const [isDeleteOpen, setIsDeleteOpen] = useState(false);
  const [isDeleting, startDeleteTransition] = useTransition();
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const fullName = [speaker.first_name, speaker.last_name]
    .filter(Boolean)
    .join(" ");
  const initials = [speaker.first_name?.[0], speaker.last_name?.[0]]
    .filter(Boolean)
    .join("");

  function handleDelete() {
    setDeleteError(null);
    startDeleteTransition(async () => {
      const result = await deleteSpeaker(eventId, speaker.id);
      if (result.status === "error") {
        setDeleteError(result.message ?? "Nie udało się usunąć prelegenta.");
        return;
      }
      setIsDeleteOpen(false);
    });
  }

  return (
    <div
      data-slot="card"
      className="flex h-full gap-2 rounded-2xl border bg-card p-3 shadow-xs transition-colors hover:border-primary/30 sm:gap-3 sm:p-4"
    >
      <div className="flex min-w-0 flex-1 gap-3 sm:gap-4">
        {speaker.photo_url ? (
          // eslint-disable-next-line @next/next/no-img-element -- zdjęcie z publicznego bucketu
          <img
            src={speaker.photo_url}
            alt={fullName}
            className="size-14 shrink-0 rounded-xl border object-cover"
          />
        ) : (
          <span
            aria-hidden="true"
            className="flex size-14 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-lg font-semibold text-primary"
          >
            {initials || "?"}
          </span>
        )}
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <p className="truncate font-semibold leading-tight">{fullName}</p>
          {speaker.company && (
            <p className="flex min-w-0 items-center gap-1 text-sm text-muted-foreground">
              <Building2 className="size-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">{speaker.company}</span>
            </p>
          )}
          {speaker.bio && (
            <p className="line-clamp-2 text-xs text-muted-foreground">{speaker.bio}</p>
          )}
          <div className="mt-1 flex flex-wrap gap-1.5">
            <span
              className={cn(
                "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs",
                sessionCount > 0
                  ? "bg-primary/10 text-primary"
                  : "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200",
              )}
            >
              <CalendarDays className="size-3" aria-hidden="true" />
              {sessionCount > 0
                ? `${sessionCount} ${pluralizePl(sessionCount, ["sesja", "sesje", "sesji"])}`
                : "Bez sesji w agendzie"}
            </span>
            {moderatedCount > 0 && (
              <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
                Moderator
              </span>
            )}
          </div>
        </div>
      </div>
      <div className="flex shrink-0 items-start gap-1 max-sm:flex-col">
        <SpeakerFormDialog
          eventId={eventId}
          speaker={speaker}
          trigger={
            <Button variant="outline" size="icon-sm" aria-label={`Edytuj prelegenta: ${fullName}`}>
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
              aria-label={`Usuń prelegenta: ${fullName}`}
            >
              <Trash2 aria-hidden="true" />
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>
                {sessionCount > 0 ? "Najpierw zdejmij prelegenta z agendy" : "Usunąć prelegenta?"}
              </AlertDialogTitle>
              <AlertDialogDescription>
                {sessionCount > 0
                  ? `${fullName} jest przypisany do ${sessionCount} ${pluralizePl(sessionCount, ["sesji", "sesji", "sesji"])}. Usuń go z tych sesji w Agendzie, a potem wróć tutaj.`
                  : `Usunięcie prelegenta ${fullName} jest nieodwracalne.`}
              </AlertDialogDescription>
            </AlertDialogHeader>
            {deleteError && (
              <p className="text-sm text-destructive">{deleteError}</p>
            )}
            <AlertDialogFooter>
              <AlertDialogCancel disabled={isDeleting}>
                Anuluj
              </AlertDialogCancel>
              <Button
                variant="destructive"
                onClick={handleDelete}
                disabled={isDeleting || sessionCount > 0}
              >
                {isDeleting ? "Usuwanie..." : "Usuń"}
              </Button>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </div>
  );
}

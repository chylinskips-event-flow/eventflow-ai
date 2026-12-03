"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { deleteSection, moveSection } from "./actions";
import type { EventContentSection } from "@/lib/event-content";
import { Button } from "@/components/ui/button";
import { ArrowDown, ArrowUp, Pencil, Trash2 } from "lucide-react";
import { SectionFormDialog } from "./section-form-dialog";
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

export function SectionCard({
  eventId,
  section,
  index,
  isFirst,
  isLast,
}: {
  eventId: string;
  section: EventContentSection;
  /** Pozycja na liście (od 0) — numer przy sekcji. */
  index: number;
  isFirst: boolean;
  isLast: boolean;
}) {
  const router = useRouter();
  const [isDeleteOpen, setIsDeleteOpen] = useState(false);
  const [isDeleting, startDeleteTransition] = useTransition();
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [isMoving, startMoveTransition] = useTransition();
  const [moveError, setMoveError] = useState<string | null>(null);

  function handleDelete() {
    setDeleteError(null);
    startDeleteTransition(async () => {
      const result = await deleteSection(eventId, section.id);
      if (result.status === "error") {
        setDeleteError(result.message ?? "Nie udało się usunąć sekcji.");
        return;
      }
      setIsDeleteOpen(false);
    });
  }

  function handleMove(direction: "up" | "down") {
    setMoveError(null);
    startMoveTransition(async () => {
      const result = await moveSection(eventId, section.id, direction);
      if (result.status === "error") {
        setMoveError(result.message ?? "Nie udało się zmienić kolejności.");
        return;
      }
      router.refresh();
    });
  }

  return (
    <div
      data-slot="card"
      className="flex flex-col gap-3 rounded-2xl border bg-card p-3 shadow-xs transition-colors hover:border-primary/30 sm:flex-row sm:items-center sm:gap-4 sm:p-4"
    >
      <div className="flex min-w-0 flex-1 items-start gap-3">
        <div className="flex shrink-0 flex-col items-center gap-0.5">
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            disabled={isFirst || isMoving}
            onClick={() => handleMove("up")}
            aria-label={`Przesuń wyżej: ${section.title}`}
          >
            <ArrowUp className="size-4" aria-hidden="true" />
          </Button>
          <span className="text-xs font-semibold tabular-nums text-muted-foreground">{index + 1}</span>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            disabled={isLast || isMoving}
            onClick={() => handleMove("down")}
            aria-label={`Przesuń niżej: ${section.title}`}
          >
            <ArrowDown className="size-4" aria-hidden="true" />
          </Button>
        </div>

        {section.image_url && (
          // eslint-disable-next-line @next/next/no-img-element -- zdjęcie z publicznego bucketu
          <img
            src={section.image_url}
            alt={section.title}
            className="size-16 shrink-0 rounded-xl border object-cover"
          />
        )}

        <div className="flex min-w-0 flex-1 flex-col gap-1 pt-1">
          <span className="font-medium leading-snug">{section.title}</span>
          <span className="line-clamp-2 text-sm text-muted-foreground">
            {section.body}
          </span>
          {moveError && (
            <p className="text-xs text-destructive">{moveError}</p>
          )}
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-1 max-sm:pl-11">
          <SectionFormDialog
            eventId={eventId}
            section={section}
            trigger={
              <Button variant="ghost" size="icon" aria-label={`Edytuj sekcję: ${section.title}`} title="Edytuj">
                <Pencil className="size-4" aria-hidden="true" />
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
                size="icon"
                className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                aria-label={`Usuń sekcję: ${section.title}`}
                title="Usuń"
              >
                <Trash2 className="size-4" aria-hidden="true" />
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Usunąć sekcję?</AlertDialogTitle>
                <AlertDialogDescription>
                  Usunięcie sekcji „{section.title}” jest nieodwracalne.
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
                  disabled={isDeleting}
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

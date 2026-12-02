"use client";

import { useState, useTransition } from "react";
import { toggleQuestActive, deleteQuest } from "./actions";
import { QuestFormDialog, type QuestForEdit } from "./quest-form-dialog";
import type { Partner } from "@/lib/partners";
import { Button } from "@/components/ui/button";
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
import { cn } from "@/lib/utils";
import { Handshake, KeyRound, ListChecks, Pencil, QrCode, Trash2, UserRoundCheck, type LucideIcon } from "lucide-react";

const TYPE_LABELS: Record<string, string> = {
  booth_visit:          "Odwiedziny stoiska",
  booth_quiz:           "Quiz przy stoisku",
  booth_password:       "Hasło przy stoisku",
  networking_contacts:  "Networking",
  profile_complete:     "Profil",
};

const TYPE_ICONS: Record<string, LucideIcon> = {
  booth_visit: QrCode,
  booth_quiz: ListChecks,
  booth_password: KeyRound,
  networking_contacts: Handshake,
  profile_complete: UserRoundCheck,
};

const TYPE_COLORS: Record<string, string> = {
  booth_visit:         "bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-300",
  booth_quiz:          "bg-purple-100 text-purple-800 dark:bg-purple-900/40 dark:text-purple-300",
  booth_password:      "bg-orange-100 text-orange-800 dark:bg-orange-900/40 dark:text-orange-300",
  networking_contacts: "bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-300",
  profile_complete:    "bg-yellow-100 text-yellow-800 dark:bg-yellow-900/40 dark:text-yellow-300",
};

export function QuestCard({
  eventId,
  quest,
  partners,
  partnerName,
}: {
  eventId: string;
  quest: QuestForEdit;
  partners: Partner[];
  partnerName: string | null;
}) {
  const [isToggling, startToggle] = useTransition();
  const [isDeleting, startDelete] = useTransition();
  const [isDeleteOpen, setIsDeleteOpen] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  function handleToggle(checked: boolean) {
    startToggle(async () => {
      await toggleQuestActive(eventId, quest.id, checked);
    });
  }

  function handleDelete() {
    setDeleteError(null);
    startDelete(async () => {
      const result = await deleteQuest(eventId, quest.id);
      if (result.status === "error") {
        setDeleteError(result.message ?? "Nie udało się usunąć questa.");
        return;
      }
      setIsDeleteOpen(false);
    });
  }

  const Icon = TYPE_ICONS[quest.type] ?? ListChecks;
  const typeColor = TYPE_COLORS[quest.type] ?? "bg-muted text-muted-foreground";

  return (
    <div
      data-slot="card"
      className={cn(
        "flex flex-col gap-3 rounded-2xl border bg-card p-3 shadow-xs transition-colors hover:border-primary/30 sm:flex-row sm:items-center sm:gap-4 sm:p-4",
        !quest.is_active && "bg-muted/30",
      )}
    >
      <div className={cn("flex min-w-0 flex-1 items-start gap-3", !quest.is_active && "opacity-60")}>
        <span className={cn("flex size-10 shrink-0 items-center justify-center rounded-xl", typeColor)} aria-hidden="true">
          <Icon className="size-5" />
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="font-medium leading-snug">{quest.title}</span>
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <span className={cn("shrink-0 rounded-full px-2 py-0.5 font-medium", typeColor)}>
              {TYPE_LABELS[quest.type] ?? quest.type}
            </span>
            {quest.points_value !== null && quest.points_value !== undefined && (
              <span className="shrink-0 rounded-full bg-primary/10 px-2 py-0.5 font-semibold text-primary">
                {quest.points_value} pkt
              </span>
            )}
            {partnerName && <span className="text-muted-foreground">Partner: {partnerName}</span>}
            {quest.target_value != null && (
              <span className="text-muted-foreground">Cel: {quest.target_value} kontaktów</span>
            )}
          </div>
          {quest.description && <p className="line-clamp-2 text-sm text-muted-foreground">{quest.description}</p>}
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-1 max-sm:pl-13">
        <Button
          variant="outline"
          size="sm"
          onClick={() => handleToggle(!quest.is_active)}
          disabled={isToggling}
          aria-pressed={quest.is_active}
          title={quest.is_active ? "Kliknij, aby wyłączyć quest" : "Kliknij, aby włączyć quest"}
          className={cn(
            "mr-1 rounded-full",
            quest.is_active
              ? "border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-300"
              : "text-muted-foreground",
          )}
        >
          <span
            className={cn("size-1.5 rounded-full", quest.is_active ? "bg-emerald-500" : "bg-muted-foreground/50")}
            aria-hidden="true"
          />
          {quest.is_active ? "Aktywny" : "Nieaktywny"}
        </Button>
        <QuestFormDialog
          eventId={eventId}
          quest={quest}
          partners={partners}
          trigger={
            <Button variant="ghost" size="icon" disabled={isDeleting} aria-label={`Edytuj quest: ${quest.title}`} title="Edytuj">
              <Pencil className="size-4" />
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
              aria-label={`Usuń quest: ${quest.title}`}
              title="Usuń"
              className="text-muted-foreground hover:text-destructive"
            >
              <Trash2 className="size-4" />
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Usunąć quest?</AlertDialogTitle>
              <AlertDialogDescription>
                Usunięcie questa „{quest.title}” jest nieodwracalne. Skasuje
                też historię jego zaliczenia przez uczestników.
              </AlertDialogDescription>
            </AlertDialogHeader>
            {deleteError && <p className="text-sm text-destructive">{deleteError}</p>}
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
  );
}

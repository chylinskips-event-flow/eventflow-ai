"use client";

import { useState, useTransition } from "react";
import { deleteReward } from "./actions";
import { RewardFormDialog, type RewardForEdit } from "./reward-form-dialog";
import { RewardImageUpload } from "./reward-image-upload";
import { Gift, ImagePlus, Pencil, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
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

export function RewardCard({
  eventId,
  reward,
  redemptionCount,
}: {
  eventId: string;
  reward: RewardForEdit;
  redemptionCount: number;
}) {
  const [isDeleteOpen, setIsDeleteOpen] = useState(false);
  const [isDeleting, startDelete] = useTransition();
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [showUpload, setShowUpload] = useState(false);

  function handleDelete() {
    setDeleteError(null);
    startDelete(async () => {
      const result = await deleteReward(eventId, reward.id);
      if (result.status === "error") {
        setDeleteError(result.message ?? "Nie udało się usunąć nagrody.");
        return;
      }
      setIsDeleteOpen(false);
    });
  }

  const stockLabel =
    reward.stock === null ? "Nieograniczony" : `${reward.stock} szt.`;
  const stockTone =
    reward.stock === null
      ? "bg-muted text-muted-foreground"
      : reward.stock <= 0
        ? "bg-destructive/10 text-destructive"
        : reward.stock <= 3
          ? "bg-amber-100 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300"
          : "bg-emerald-50 text-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-300";

  return (
    <div
      data-slot="card"
      className="flex flex-col gap-3 rounded-2xl border bg-card p-3 shadow-xs transition-colors hover:border-primary/30 sm:p-4"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-4">
        <div className="flex min-w-0 flex-1 items-start gap-3">
          {reward.image_url ? (
            // eslint-disable-next-line @next/next/no-img-element -- zdjęcie z publicznego bucketu
            <img
              src={reward.image_url}
              alt={reward.name}
              className="size-14 shrink-0 rounded-xl border object-cover"
            />
          ) : (
            <span
              className="flex size-14 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300"
              aria-hidden="true"
            >
              <Gift className="size-6" />
            </span>
          )}

          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="font-medium leading-snug">{reward.name}</span>
              {reward.badge_label && (
                <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-semibold text-primary">
                  {reward.badge_label}
                </span>
              )}
            </div>
            {reward.description && (
              <p className="line-clamp-2 text-sm text-muted-foreground">{reward.description}</p>
            )}
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <span className="rounded-full bg-primary px-2 py-0.5 font-semibold text-primary-foreground">
                {reward.points_required} pkt
              </span>
              <span className={cn("rounded-full px-2 py-0.5 font-medium", stockTone)}>
                Magazyn: {stockLabel}
              </span>
              <span className="px-1 text-muted-foreground">Wydano: {redemptionCount}</span>
            </div>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1 max-sm:pl-17">
          <Button
            variant={showUpload ? "secondary" : "ghost"}
            size="icon"
            aria-expanded={showUpload}
            aria-label={`${reward.image_url ? "Zmień zdjęcie" : "Dodaj zdjęcie"}: ${reward.name}`}
            title={reward.image_url ? "Zmień zdjęcie" : "Dodaj zdjęcie"}
            onClick={() => setShowUpload((v) => !v)}
          >
            <ImagePlus className="size-4" aria-hidden="true" />
          </Button>
          <RewardFormDialog
            eventId={eventId}
            reward={reward}
            trigger={
              <Button variant="ghost" size="icon" aria-label={`Edytuj nagrodę: ${reward.name}`} title="Edytuj">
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
                className="text-destructive hover:text-destructive"
                aria-label={`Usuń nagrodę: ${reward.name}`}
                title="Usuń"
              >
                <Trash2 className="size-4" aria-hidden="true" />
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Usunąć nagrodę?</AlertDialogTitle>
                <AlertDialogDescription>
                  Usunięcie nagrody „{reward.name}” jest nieodwracalne. Skasuje też
                  historię jej wydań.
                </AlertDialogDescription>
              </AlertDialogHeader>
              {deleteError && (
                <p className="text-sm text-destructive">{deleteError}</p>
              )}
              <AlertDialogFooter>
                <AlertDialogCancel disabled={isDeleting}>Anuluj</AlertDialogCancel>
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

      {showUpload && <RewardImageUpload eventId={eventId} rewardId={reward.id} />}
    </div>
  );
}

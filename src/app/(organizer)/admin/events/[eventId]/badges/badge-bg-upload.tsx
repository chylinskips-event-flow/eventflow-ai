"use client";

import { useActionState, useState, useTransition } from "react";
import { Trash2 } from "lucide-react";
import { removeEventBadgeBg, uploadEventBadgeBg, type EventFormState } from "../actions";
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
import { validateImageFile, ORGANIZER_IMAGE_MAX_BYTES } from "@/lib/upload-validation";
import { Button } from "@/components/ui/button";
import { FileInput } from "@/components/ui/file-input";
import { Label } from "@/components/ui/label";

const initialState: EventFormState = { status: "idle" };

export function BadgeBgUpload({
  eventId,
  badgeBgUrl,
}: {
  eventId: string;
  badgeBgUrl: string | null;
}) {
  const [state, formAction, isPending] = useActionState(
    uploadEventBadgeBg.bind(null, eventId),
    initialState,
  );
  const [clientError, setClientError] = useState<string | null>(null);
  const [removeState, setRemoveState] = useState<EventFormState>(initialState);
  const [removeOpen, setRemoveOpen] = useState(false);
  const [isRemoving, startRemove] = useTransition();

  function handleRemove() {
    startRemove(async () => {
      const result = await removeEventBadgeBg(eventId);
      setRemoveState(result);
      if (result.status === "success") setRemoveOpen(false);
    });
  }

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    const input = e.currentTarget.elements.namedItem("badge_bg") as HTMLInputElement | null;
    const file = input?.files?.[0];
    if (!file) return;
    const error = validateImageFile(file, ORGANIZER_IMAGE_MAX_BYTES);
    if (error) {
      e.preventDefault();
      setClientError(error);
    } else {
      setClientError(null);
    }
  }

  return (
    <form action={formAction} onSubmit={handleSubmit} className="flex flex-col gap-3">
      <div className="flex flex-col gap-2">
        <Label htmlFor="badge_bg">{badgeBgUrl ? "Nowy plik tła" : "Plik tła"}</Label>
        <FileInput id="badge_bg" name="badge_bg" accept="image/jpeg,image/png,image/webp" />
        <p className="text-xs text-muted-foreground">
          Zalecany rozmiar: <strong>1240 × 1748 px</strong> (A6 przy 300 dpi, proporcje 105:148). Mniejszy obraz
          zostanie powiększony. JPEG, PNG lub WebP, maks. 4 MB.
        </p>
      </div>
      {clientError && <p className="text-sm text-destructive">{clientError}</p>}
      {state.status === "error" && <p className="text-sm text-destructive">{state.message}</p>}
      {state.status === "success" && badgeBgUrl && <p className="text-sm text-muted-foreground">{state.message}</p>}
      {removeState.status === "success" && !badgeBgUrl && (
        <p className="text-sm text-muted-foreground" role="status">
          {removeState.message}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" disabled={isPending || isRemoving} variant="outline">
          {isPending ? "Wgrywanie..." : badgeBgUrl ? "Zmień tło" : "Wgraj tło"}
        </Button>
        {badgeBgUrl && (
          <AlertDialog
            open={removeOpen}
            onOpenChange={(open) => {
              if (isRemoving) return;
              setRemoveOpen(open);
              if (open) setRemoveState(initialState);
            }}
          >
            <AlertDialogTrigger asChild>
              <Button type="button" variant="ghost" className="text-destructive hover:text-destructive" disabled={isPending}>
                <Trash2 aria-hidden="true" /> Usuń tło
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Usunąć tło identyfikatora?</AlertDialogTitle>
                <AlertDialogDescription>
                  Identyfikatory wrócą do nagłówka w kolorze akcentu z nazwą wydarzenia. Plik tła zostanie
                  usunięty — żeby wrócić do niego, trzeba będzie wgrać go ponownie.
                </AlertDialogDescription>
              </AlertDialogHeader>
              {removeState.status === "error" && <p className="text-sm text-destructive">{removeState.message}</p>}
              <AlertDialogFooter>
                <AlertDialogCancel disabled={isRemoving}>Anuluj</AlertDialogCancel>
                <Button variant="destructive" onClick={handleRemove} disabled={isRemoving}>
                  {isRemoving ? "Usuwanie..." : "Usuń tło"}
                </Button>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        )}
      </div>
    </form>
  );
}

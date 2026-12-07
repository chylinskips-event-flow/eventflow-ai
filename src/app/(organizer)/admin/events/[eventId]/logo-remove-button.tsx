"use client";

import { useState, useTransition } from "react";
import { Trash2 } from "lucide-react";
import { removeEventLogo, type EventFormState } from "./actions";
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

/** „Usuń logo” z potwierdzeniem. Bez logo pokazuje tylko komunikat po usunięciu. */
export function LogoRemoveButton({
  eventId,
  hasLogo,
  disabled,
}: {
  eventId: string;
  hasLogo: boolean;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<EventFormState>({ status: "idle" });
  const [isRemoving, startRemove] = useTransition();

  function handleRemove() {
    startRemove(async () => {
      const result = await removeEventLogo(eventId);
      setState(result);
      if (result.status === "success") setOpen(false);
    });
  }

  if (!hasLogo) {
    return state.status === "success" ? (
      <p className="w-full text-sm text-muted-foreground" role="status">
        {state.message}
      </p>
    ) : null;
  }

  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (isRemoving) return;
        setOpen(next);
        if (next) setState({ status: "idle" });
      }}
    >
      <AlertDialogTrigger asChild>
        <Button type="button" variant="ghost" className="text-destructive hover:text-destructive" disabled={disabled}>
          <Trash2 aria-hidden="true" /> Usuń logo
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Usunąć logo wydarzenia?</AlertDialogTitle>
          <AlertDialogDescription>
            Logo zniknie ze strony wydarzenia i z identyfikatorów, a w nagłówku zostanie sama nazwa. Plik logo
            zostanie usunięty; żeby wrócić do niego, trzeba będzie wgrać go ponownie.
          </AlertDialogDescription>
        </AlertDialogHeader>
        {state.status === "error" && <p className="text-sm text-destructive">{state.message}</p>}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={isRemoving}>Anuluj</AlertDialogCancel>
          <Button variant="destructive" onClick={handleRemove} disabled={isRemoving}>
            {isRemoving ? "Usuwanie..." : "Usuń logo"}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

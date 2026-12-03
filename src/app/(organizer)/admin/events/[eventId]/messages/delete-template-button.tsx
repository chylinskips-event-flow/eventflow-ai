"use client";

import { RotateCcw } from "lucide-react";
import { useTransition } from "react";
import { deleteTemplate } from "./actions";
import type { MessageTemplateType } from "@/lib/message-templates";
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

export function DeleteTemplateButton({
  eventId,
  templateType,
}: {
  eventId: string;
  templateType: MessageTemplateType;
}) {
  const [isPending, startTransition] = useTransition();

  function handleRestore() {
    startTransition(async () => {
      await deleteTemplate(eventId, templateType);
    });
  }

  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button variant="ghost" size="sm" disabled={isPending} className="text-muted-foreground" title="Przywróć domyślny">
          <RotateCcw className="size-4" aria-hidden="true" />
          <span className="max-sm:sr-only">Przywróć domyślny</span>
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Przywrócić domyślny szablon?</AlertDialogTitle>
          <AlertDialogDescription>
            Własna konfiguracja tego szablonu zostanie usunięta. Komunikaty
            będą wysyłane z treścią domyślną.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={isPending}>Anuluj</AlertDialogCancel>
          <Button
            variant="destructive"
            onClick={handleRestore}
            disabled={isPending}
          >
            {isPending ? "Przywracanie..." : "Przywróć domyślny"}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

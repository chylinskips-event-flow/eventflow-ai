"use client";

import { useTransition } from "react";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";
import { toggleTicketType, deleteTicketType, deleteDiscountCode } from "./actions";

export function TicketTypeToggle({
  eventId,
  ticketTypeId,
  enabled,
}: {
  eventId: string;
  ticketTypeId: string;
  enabled: boolean;
}) {
  const [, startTransition] = useTransition();

  return (
    <Switch
      aria-label="Sprzedaż włączona"
      checked={enabled}
      onCheckedChange={(v: boolean) => {
        startTransition(() => {
          toggleTicketType(eventId, ticketTypeId, v);
        });
      }}
    />
  );
}

export function DeleteTicketTypeButton({
  eventId,
  ticketTypeId,
  name,
}: {
  eventId: string;
  ticketTypeId: string;
  name: string;
}) {
  const [, startTransition] = useTransition();

  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label={`Usuń typ biletu: ${name}`}
          className="size-8 text-destructive hover:text-destructive"
        >
          <Trash2 className="size-3.5" />
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Usuń typ biletu</AlertDialogTitle>
          <AlertDialogDescription>
            Czy na pewno chcesz usunąć „{name}”? Operacja jest nieodwracalna.
            Typu biletu, który ma zamówienia, nie można usunąć — wyłącz wtedy
            jego sprzedaż. Kody rabatowe przypisane do tego typu zostaną wyłączone.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Anuluj</AlertDialogCancel>
          <AlertDialogAction
            className="bg-destructive hover:bg-destructive/90"
            onClick={() => {
              startTransition(async () => {
                const result = await deleteTicketType(eventId, ticketTypeId);
                if (!result.ok) toast.error(result.message);
              });
            }}
          >
            Usuń
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export function DeleteDiscountCodeButton({
  eventId,
  codeId,
  code,
}: {
  eventId: string;
  codeId: string;
  code: string;
}) {
  const [, startTransition] = useTransition();

  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label={`Usuń kod rabatowy: ${code}`}
          className="size-8 text-destructive hover:text-destructive"
        >
          <Trash2 className="size-3.5" />
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Usuń kod rabatowy</AlertDialogTitle>
          <AlertDialogDescription>
            Czy na pewno chcesz usunąć kod „{code}”?
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Anuluj</AlertDialogCancel>
          <AlertDialogAction
            className="bg-destructive hover:bg-destructive/90"
            onClick={() => {
              startTransition(() => {
                deleteDiscountCode(eventId, codeId);
              });
            }}
          >
            Usuń
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

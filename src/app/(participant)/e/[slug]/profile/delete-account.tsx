"use client";

import { useState, useTransition } from "react";
import { deleteMyAttendeeData } from "./actions";
import type { DeletionEffect } from "@/lib/no-show-core";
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

/**
 * Samoobsługowe usunięcie danych. Sukces akcji kończy się server-side
 * redirectem (?deleted=1), więc do klienta wraca tylko ewentualny błąd.
 */
export function DeleteAccount({ slug, effect = "none" }: { slug: string; effect?: DeletionEffect }) {
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function handleDelete() {
    setError(null);
    startTransition(async () => {
      try {
        // Sukces i brak sesji kończą się redirectem; wraca tylko komunikat błędu.
        const result = await deleteMyAttendeeData(slug);
        if (result?.error) setError(result.error);
      } catch (err) {
        // redirect() rzuca kontrolowany wyjątek (NEXT_REDIRECT) — nie jest
        // błędem, przepuszczamy go dalej. Łapiemy tylko realne porażki.
        if (err instanceof Error && err.message.includes("NEXT_REDIRECT")) {
          throw err;
        }
        setError(
          err instanceof Error
            ? err.message
            : "Nie udało się usunąć danych. Spróbuj ponownie.",
        );
      }
    });
  }

  // To samo sprawdza akcja; tu tylko wyjaśnienie zamiast przycisku.
  if (effect === "blocked") {
    return (
      <p className="text-sm text-muted-foreground">
        Minął termin bezpłatnego odwołania rezerwacji, a organizator może potrzebować Twoich danych do rozliczenia
        opłaty za nieobecność. W sprawie ich usunięcia napisz do organizatora.
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted-foreground">
        Usunięcie danych jest nieodwracalne. Skasujemy Twój profil, zdjęcie,
        agendę oraz wszystkie nawiązane kontakty. Aby ponownie uczestniczyć,
        będzie konieczna nowa rejestracja.
        {effect === "cancels" && " Usunięcie danych oznacza też odwołanie rezerwacji, teraz bez opłaty."}
      </p>
      <AlertDialog>
        <AlertDialogTrigger asChild>
          <Button variant="destructive" className="w-fit" disabled={isPending}>
            Usuń moje dane
          </Button>
        </AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Usunąć wszystkie Twoje dane?</AlertDialogTitle>
            <AlertDialogDescription>
              Tej operacji nie można cofnąć. Twój profil i wszystkie powiązane
              dane (agenda, kontakty, sugestie) zostaną trwale usunięte.
              {effect === "cancels" && " Twoja rezerwacja zostanie odwołana bez opłaty."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isPending}>Anuluj</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDelete}
              disabled={isPending}
              className="bg-destructive text-white hover:bg-destructive/90"
            >
              {isPending ? "Usuwanie..." : "Usuń trwale"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      {error && <p className="text-sm text-destructive">{error}</p>}
    </div>
  );
}

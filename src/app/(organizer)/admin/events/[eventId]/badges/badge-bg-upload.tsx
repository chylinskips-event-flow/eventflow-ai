"use client";

import { useActionState, useState } from "react";
import { uploadEventBadgeBg, type EventFormState } from "../actions";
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
    <div className="flex flex-col gap-4 rounded-2xl border bg-card p-4 shadow-xs sm:p-5">
      <div className="flex flex-col gap-1">
        <h3 className="text-sm font-semibold">Tło identyfikatora</h3>
        <p className="text-sm text-muted-foreground">
          Własne tło wgrane tutaj zastąpi jednolity pasek koloru na identyfikatorach PDF.
          Nazwa wydarzenia jest wtedy ukryta (zakładamy, że jest w grafice tła), a logo
          z sekcji „Branding” wyświetli się automatycznie w nagłówku.
        </p>
      </div>
      <form
        action={formAction}
        onSubmit={handleSubmit}
        className="flex flex-col gap-4 sm:flex-row sm:items-start"
      >
        {badgeBgUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- tło z publicznego bucketu
          <img
            src={badgeBgUrl}
            alt="Tło identyfikatora"
            className="w-32 shrink-0 rounded-xl border object-cover shadow-sm"
            style={{ aspectRatio: "105/148" }}
          />
        ) : (
          <div
            aria-hidden="true"
            className="flex w-32 shrink-0 flex-col overflow-hidden rounded-xl border bg-background shadow-sm"
            style={{ aspectRatio: "105/148" }}
          >
            <div className="h-1/4 bg-primary" />
            <div className="flex flex-1 flex-col items-center justify-center gap-1.5 p-2">
              <span className="h-2 w-16 rounded-full bg-foreground/70" />
              <span className="h-1.5 w-12 rounded-full bg-muted-foreground/40" />
              <span className="mt-2 size-8 rounded bg-muted" />
            </div>
          </div>
        )}
        <div className="flex min-w-0 flex-1 flex-col gap-3">
          <div className="flex flex-col gap-2">
            <Label htmlFor="badge_bg">Plik tła</Label>
            <FileInput
              id="badge_bg"
              name="badge_bg"
              accept="image/jpeg,image/png,image/webp"
            />
            <p className="text-xs text-muted-foreground">
              Zalecany rozmiar: <strong>1240 × 1748 px</strong> (A6 przy 300 dpi,
              proporcje 105:148). Mniejszy obraz zostanie powiększony. JPEG, PNG lub WebP, maks. 4 MB.
            </p>
          </div>
          {clientError && (
            <p className="text-sm text-destructive">{clientError}</p>
          )}
          {state.status === "error" && (
            <p className="text-sm text-destructive">{state.message}</p>
          )}
          {state.status === "success" && (
            <p className="text-sm text-muted-foreground">{state.message}</p>
          )}
          <Button type="submit" disabled={isPending} variant="outline" className="self-start">
            {isPending ? "Wgrywanie..." : "Wgraj tło"}
          </Button>
        </div>
      </form>
    </div>
  );
}

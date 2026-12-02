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
      {state.status === "success" && <p className="text-sm text-muted-foreground">{state.message}</p>}
      <Button type="submit" disabled={isPending} variant="outline" className="self-start">
        {isPending ? "Wgrywanie..." : badgeBgUrl ? "Zmień tło" : "Wgraj tło"}
      </Button>
    </form>
  );
}

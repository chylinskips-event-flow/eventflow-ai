"use client";

import { useActionState, useState } from "react";
import { uploadSpeakerPhoto, type SpeakerFormState } from "./actions";
import { validateImageFile, ORGANIZER_IMAGE_MAX_BYTES } from "@/lib/upload-validation";
import { Button } from "@/components/ui/button";
import { FileInput } from "@/components/ui/file-input";
import { Label } from "@/components/ui/label";

const initialState: SpeakerFormState = { status: "idle" };

export function SpeakerPhotoUpload({
  eventId,
  speakerId,
}: {
  eventId: string;
  speakerId: string;
}) {
  const [state, formAction, isPending] = useActionState(
    uploadSpeakerPhoto.bind(null, eventId, speakerId),
    initialState,
  );
  const [clientError, setClientError] = useState<string | null>(null);

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    const input = event.currentTarget.elements.namedItem(
      "photo",
    ) as HTMLInputElement | null;
    const file = input?.files?.[0];
    if (!file) return;
    const error = validateImageFile(file, ORGANIZER_IMAGE_MAX_BYTES);
    if (error) {
      event.preventDefault();
      setClientError(error);
    } else {
      setClientError(null);
    }
  }

  return (
    <form
      action={formAction}
      onSubmit={handleSubmit}
      className="flex flex-col gap-2 rounded-xl bg-muted/50 p-3"
    >
      <Label htmlFor="photo">Zdjęcie prelegenta</Label>
      <p className="text-xs text-muted-foreground">JPG, PNG lub WebP. Zastąpi obecne zdjęcie.</p>
      <div className="flex flex-wrap items-center gap-2">
        <FileInput
          id="photo"
          name="photo"
          accept="image/jpeg,image/png,image/webp"
        />
        <Button type="submit" variant="outline" disabled={isPending}>
          {isPending ? "Wgrywanie..." : "Wgraj"}
        </Button>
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
    </form>
  );
}

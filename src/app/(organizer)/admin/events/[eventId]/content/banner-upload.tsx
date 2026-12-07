"use client";

import { useActionState, useState } from "react";
import { uploadEventBanner, type ContentFormState } from "./actions";
import { validateImageFile, ORGANIZER_IMAGE_MAX_BYTES } from "@/lib/upload-validation";
import { Button } from "@/components/ui/button";
import { FileInput } from "@/components/ui/file-input";
import { Label } from "@/components/ui/label";
import { ImageIcon } from "lucide-react";

const initialState: ContentFormState = { status: "idle" };

export function BannerUpload({
  eventId,
  bannerUrl,
}: {
  eventId: string;
  bannerUrl: string | null;
}) {
  const [state, formAction, isPending] = useActionState(
    uploadEventBanner.bind(null, eventId),
    initialState,
  );
  const [clientError, setClientError] = useState<string | null>(null);

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    const input = event.currentTarget.elements.namedItem(
      "banner",
    ) as HTMLInputElement | null;
    const file = input?.files?.[0];
    if (!file) return; // brak pliku obsłuży serwer
    const error = validateImageFile(file, ORGANIZER_IMAGE_MAX_BYTES);
    if (error) {
      event.preventDefault();
      setClientError(error);
    } else {
      setClientError(null);
    }
  }

  return (
    <section className="flex flex-col overflow-hidden rounded-2xl border bg-card shadow-xs">
      <div className="relative aspect-[3/1] w-full bg-muted sm:aspect-[4/1]">
        {bannerUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- baner z publicznego bucketu
          <img src={bannerUrl} alt="Baner eventu" className="size-full object-cover object-top" />
        ) : (
          <div className="flex size-full flex-col items-center justify-center gap-1 bg-[linear-gradient(135deg,var(--muted),color-mix(in_oklab,var(--primary)_12%,var(--muted)))] text-muted-foreground">
            <ImageIcon className="size-7" aria-hidden="true" />
            <span className="text-xs">Brak banera. Strona użyje koloru wydarzenia</span>
          </div>
        )}
      </div>
      <form
        action={formAction}
        onSubmit={handleSubmit}
        className="flex flex-col gap-3 p-4 sm:p-5"
      >
        <h2 className="text-sm font-semibold">Baner eventu</h2>
        <div className="flex flex-col gap-2">
          <Label htmlFor="banner">Plik banera</Label>
          <FileInput
            id="banner"
            name="banner"
            accept="image/jpeg,image/png,image/webp"
          />
          <p className="text-xs text-muted-foreground">
            Zalecany rozmiar: 1920×960px (proporcje 2:1). Zdjęcie zostanie
            wykadrowane od góry na szerokich ekranach, więc najważniejsze
            elementy umieść w górnej połowie.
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
          {isPending ? "Wgrywanie..." : bannerUrl ? "Wgraj nowy baner" : "Wgraj baner"}
        </Button>
      </form>
    </section>
  );
}

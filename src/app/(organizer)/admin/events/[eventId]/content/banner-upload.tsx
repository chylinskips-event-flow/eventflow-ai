"use client";

import { useActionState, useEffect, useState } from "react";
import { BrandLivePreview } from "../brand-live-preview";
import { uploadEventBanner, type ContentFormState } from "./actions";
import { validateImageFile, ORGANIZER_IMAGE_MAX_BYTES } from "@/lib/upload-validation";
import { Button } from "@/components/ui/button";
import { FileInput } from "@/components/ui/file-input";
import { Label } from "@/components/ui/label";
import { ImageIcon } from "lucide-react";

const initialState: ContentFormState = { status: "idle" };

export function BannerUpload({
  eventId,
  eventSlug,
  bannerUrl,
}: {
  eventId: string;
  eventSlug: string;
  bannerUrl: string | null;
}) {
  // Wybrany, jeszcze niewgrany plik — od razu w ramce i w podglądzie strony. Związany z zapisanym
  // banerem, przy którym go wybrano: po wgraniu podgląd wraca do stanu z bazy.
  const [pick, setPick] = useState<{ url: string; savedBanner: string | null } | null>(null);
  const pickedUrl = pick && pick.savedBanner === bannerUrl ? pick.url : null;
  useEffect(() => {
    return () => {
      if (pick) URL.revokeObjectURL(pick.url);
    };
  }, [pick]);
  const shownUrl = pickedUrl ?? bannerUrl;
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
        {shownUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- baner z publicznego bucketu albo wybrany plik
          <img src={shownUrl} alt="Baner eventu" className="size-full object-cover object-top" />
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
            onFileChange={(file) =>
              setPick(file && file.type.startsWith("image/") ? { url: URL.createObjectURL(file), savedBanner: bannerUrl } : null)
            }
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
        {pickedUrl && (
          <p className="text-sm text-muted-foreground">Podgląd wybranego pliku. Wgraj baner, żeby zapisać zmianę.</p>
        )}
        <Button type="submit" disabled={isPending} variant="outline" className="self-start">
          {isPending ? "Wgrywanie..." : bannerUrl ? "Wgraj nowy baner" : "Wgraj baner"}
        </Button>
      </form>
      {pickedUrl && (
        <div className="border-t p-4 sm:p-5">
          <BrandLivePreview
            slug={eventSlug}
            bannerUrl={pickedUrl}
            forceBannerLayout={!bannerUrl}
            description="Strona wydarzenia z wybranym banerem, jeszcze przed wgraniem."
          />
        </div>
      )}
    </section>
  );
}

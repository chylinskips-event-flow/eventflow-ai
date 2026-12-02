import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { Clock, Images } from "lucide-react";
import { getOrigin } from "@/lib/request-origin";
import { buildEventInternalPath } from "@/lib/event-url";
import { galleryInfoText } from "@/lib/gallery";
import { listParticipantPhotos, resolveParticipantGallery } from "@/lib/gallery-participant";
import { SectionHero } from "@/components/participant/section-hero";
import { Card, CardContent } from "@/components/ui/card";
import { ParticipantGallery } from "./participant-gallery";

export const metadata: Metadata = { title: "Zdjęcia", robots: { index: false, follow: false } };

export default async function ParticipantPhotosPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const origin = getOrigin(await headers());
  const eventRoot = buildEventInternalPath(slug, "", origin) || "/";

  const ctx = await resolveParticipantGallery(slug);
  if (ctx.state === "no_session") redirect(eventRoot);
  if (ctx.state === "unavailable") notFound();

  const hero = (subtitle?: string) => (
    <SectionHero eyebrow={ctx.event.name} backgroundSrc={ctx.event.banner_url} headline="Zdjęcia" subtitle={subtitle} backHref={eventRoot} />
  );

  if (ctx.state !== "open") {
    const comingSoon = ctx.state === "coming_soon";
    return (
      <main className="mx-auto flex w-full max-w-2xl flex-col gap-6 p-4">
        {hero()}
        <Card>
          <CardContent className="flex flex-col items-center gap-3 py-8 text-center">
            {comingSoon ? <Clock className="size-8 text-muted-foreground" /> : <Images className="size-8 text-muted-foreground" />}
            <p className="text-muted-foreground">
              {comingSoon
                ? "Galeria pojawi się wkrótce. Zajrzyj tu po wydarzeniu."
                : "Zdjęcia są dostępne dla osób, które były na wydarzeniu."}
            </p>
          </CardContent>
        </Card>
      </main>
    );
  }

  const initial = await listParticipantPhotos(ctx.event.id, ctx.attendee.id);

  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-5 p-4">
      {hero(galleryInfoText(ctx.settings))}
      <ParticipantGallery slug={slug} initial={initial} />
    </main>
  );
}

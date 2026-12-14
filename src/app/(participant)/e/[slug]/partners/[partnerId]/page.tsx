import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { Building2, Download, ExternalLink, FileText, Gift, Globe, MapPin } from "lucide-react";
import { getEventBySlugForRegistration } from "@/lib/events";
import { isDraftEvent, NEUTRAL_EVENT_METADATA } from "@/lib/event-metadata";
import { getCurrentAttendee } from "@/lib/attendee-session";
import { getOrigin } from "@/lib/request-origin";
import { buildEventInternalPath } from "@/lib/event-url";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Partner } from "@/lib/partners";
import { partnerTierLabel } from "@/lib/partner-options";
import { getPartnerMaterials } from "@/lib/partner-portal";
import { MATERIAL_TYPES, SOCIAL_KEYS, SOCIAL_LABELS, formatBytes, parseSocialLinks } from "@/lib/partner-portal-core";
import { Card, CardContent } from "@/components/ui/card";
import { isPartnersVisible } from "@/lib/event-stages";
import { SectionHero } from "@/components/participant/section-hero";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Props = { params: Promise<{ slug: string; partnerId: string }> };

async function loadPartner(slug: string, partnerId: string) {
  if (!UUID.test(partnerId)) return null;
  const event = await getEventBySlugForRegistration(slug);
  // Partnerzy ukryci do premiery etapu (event-stages.ts) — wizytówka nie istnieje.
  if (!event || !isPartnersVisible(event)) return null;
  const { data } = await createAdminClient()
    .from("partners")
    .select("*")
    .eq("id", partnerId)
    .eq("event_id", event.id)
    .maybeSingle();
  return data ? { event, partner: data as Partner } : null;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug, partnerId } = await params;
  const loaded = await loadPartner(slug, partnerId);
  if (!loaded) return {};
  if (isDraftEvent(loaded.event)) return NEUTRAL_EVENT_METADATA;
  return { title: `${loaded.partner.name} · ${loaded.event.name}` };
}

function hostOf(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

export default async function PartnerProfilePage({ params }: Props) {
  const { slug, partnerId } = await params;
  const origin = getOrigin(await headers());
  const eventRoot = buildEventInternalPath(slug, "", origin) || "/";

  const loaded = await loadPartner(slug, partnerId);
  if (!loaded) notFound();
  const { event, partner } = loaded;
  const isPublic = event.status === "published" || event.status === "live";
  if (!isPublic && !(await getCurrentAttendee(slug))) redirect(eventRoot);

  const materials = await getPartnerMaterials(partner.id, { approvedOnly: true });
  const social = parseSocialLinks(partner.social_links);
  const socialEntries = SOCIAL_KEYS.filter((k) => social[k]);
  const tier = partnerTierLabel(partner.tier);

  const linkClass =
    "inline-flex items-center gap-1.5 rounded-full border bg-background px-3 py-1.5 text-sm font-medium transition-colors hover:bg-muted";

  return (
    <main className="mx-auto flex w-full max-w-2xl flex-col gap-5 p-4 pb-10">
      <SectionHero
        eyebrow={event.name}
        backgroundSrc={event.banner_url}
        callout={tier ? `Partner ${tier}` : undefined}
        headline={partner.name}
        backHref={buildEventInternalPath(slug, "/partners", origin)}
        backLabel="Partnerzy"
      />

      <Card>
        <CardContent className={partner.logo_url ? "flex flex-col gap-4 sm:flex-row sm:items-center" : "flex items-center gap-4"}>
          <div
            className={
              partner.logo_url
                ? "flex h-20 w-full shrink-0 items-center justify-center rounded-xl border bg-white p-3 sm:w-40"
                : "flex size-16 shrink-0 items-center justify-center rounded-xl bg-muted"
            }
          >
            {partner.logo_url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={partner.logo_url} alt={partner.name} className="max-h-full max-w-full object-contain" />
            ) : (
              <Building2 className="size-8 text-muted-foreground" aria-hidden="true" />
            )}
          </div>
          <div className="flex min-w-0 flex-col gap-3">
            {partner.booth_location && (
              <p className="flex items-center gap-2 text-sm">
                <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  <MapPin className="size-4" aria-hidden="true" />
                </span>
                <span>
                  <span className="block text-xs text-muted-foreground">Gdzie nas znajdziesz</span>
                  <span className="font-medium">Stoisko {partner.booth_location}</span>
                </span>
              </p>
            )}
            {(partner.website_url || socialEntries.length > 0) && (
              <div className="flex flex-wrap gap-2">
                {partner.website_url && (
                  <a href={partner.website_url} target="_blank" rel="noopener noreferrer nofollow" className={linkClass}>
                    <Globe className="size-3.5" aria-hidden="true" /> {hostOf(partner.website_url)}
                  </a>
                )}
                {socialEntries.map((k) => (
                  <a key={k} href={social[k]} target="_blank" rel="noopener noreferrer nofollow" className={linkClass}>
                    <ExternalLink className="size-3.5" aria-hidden="true" /> {SOCIAL_LABELS[k]}
                  </a>
                ))}
              </div>
            )}
            {!partner.booth_location && !partner.website_url && socialEntries.length === 0 && (
              <p className="text-sm text-muted-foreground">Partner wydarzenia {event.name}.</p>
            )}
          </div>
        </CardContent>
      </Card>

      {partner.offer && (
        <section className="flex gap-3 rounded-2xl border border-primary/30 bg-primary/5 p-4 sm:p-5">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground">
            <Gift className="size-5" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <h2 className="font-semibold">Oferta dla uczestników</h2>
            <p className="mt-1 whitespace-pre-line break-words text-sm leading-relaxed">{partner.offer}</p>
          </div>
        </section>
      )}

      {partner.description && (
        <Card>
          <CardContent className="flex flex-col gap-2">
            <h2 className="font-semibold">O firmie</h2>
            <p className="whitespace-pre-line break-words text-sm leading-relaxed text-muted-foreground">
              {partner.description}
            </p>
          </CardContent>
        </Card>
      )}

      {materials.length > 0 && (
        <Card>
          <CardContent className="flex flex-col gap-3">
            <h2 className="font-semibold">Materiały do pobrania</h2>
            <ul className="flex flex-col gap-2">
              {materials.map((m) => (
                <li key={m.id}>
                  <a
                    href={buildEventInternalPath(slug, `/partners/${partner.id}/materials/${m.id}`, origin)}
                    className="group flex items-center gap-3 rounded-xl border p-3 transition-colors hover:bg-muted/50"
                  >
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                      <FileText className="size-5" aria-hidden="true" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{m.title}</span>
                      <span className="text-xs text-muted-foreground">
                        {MATERIAL_TYPES[m.mime_type] ?? "Plik"} · {formatBytes(m.size_bytes)}
                      </span>
                    </span>
                    <Download className="size-5 shrink-0 text-primary" aria-hidden="true" />
                  </a>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}
    </main>
  );
}

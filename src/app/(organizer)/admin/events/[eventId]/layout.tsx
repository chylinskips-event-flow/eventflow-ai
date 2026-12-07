import { getCurrentAuthUser } from "@/lib/auth-user";
import { ExternalLink } from "lucide-react";
import { headers } from "next/headers";
import { getOwnEvent } from "@/lib/events";
import { getCurrentMembership } from "@/lib/organizations";
import { hasOrgWideAccess } from "@/lib/org-roles";
import { getOrigin } from "@/lib/request-origin";
import { buildEventApexUrl } from "@/lib/event-url";
import { signOut } from "../../../actions";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { EventSidebar } from "./event-sidebar";
import { EventTour, TourButton } from "./event-tour";
import { ShareEventDialog } from "@/components/share-event-dialog";
import { PendingContent } from "@/components/navigation-progress";
import { AdminPageSkeleton } from "@/components/page-skeletons";

const STATUS_LABELS: Record<string, string> = {
  draft:     "Szkic",
  published: "Opublikowany",
  live:      "Na żywo",
  completed: "Zakończony",
  archived:  "Zarchiwizowany",
};

const STATUS_VARIANTS: Record<string, "secondary" | "success" | "indigo"> = {
  draft:     "secondary",
  published: "success",
  live:      "indigo",
  completed: "secondary",
  archived:  "secondary",
};

export default async function EventLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ eventId: string }>;
}) {
  const { eventId } = await params;

  // Layout obejmuje też recepcję (strona recepcji); pozostałe strony same wymagają roli organizatora.
  const [event, user, origin, membership] = await Promise.all([
    getOwnEvent(eventId, "reception"),
    getCurrentAuthUser(),
    headers().then(getOrigin),
    getCurrentMembership(),
  ]);
  const receptionOnly = membership?.role === "reception";
  // Edycje i płatności dotyczą całej organizacji — bez nich przy dostępie do wybranych wydarzeń.
  const orgWide = membership ? hasOrgWideAccess(membership.role, membership.eventIds) : false;

  return (
    <div className="flex min-h-screen bg-muted/30">
      {/* Ciemny sidebar — fixed, zawsze widoczny na md+ */}
      {/* Na wydruku (logistyka stoisk, QR) tylko treść strony. */}
      <div className="print:hidden">
        <EventSidebar
          eventId={eventId}
          gamificationEnabled={event?.gamification_enabled ?? false}
          hasLottery={
            (event?.gamification_enabled ?? false) &&
            event?.lottery_points_per_ticket != null
          }
          userEmail={user?.email ?? null}
          receptionOnly={receptionOnly}
          orgWide={orgWide}
          signOut={signOut}
          event={
            event
              ? {
                  name: event.name,
                  status: event.status,
                  primaryColor: event.primary_color,
                  logoUrl: event.logo_url,
                }
              : null
          }
        />
      </div>

      {/* Workspace — przesuwa się za sidebar na desktop.
          overflow-x-clip (nie hidden): hidden tworzy kontener przewijania i psuje
          sticky (nagłówek, sub-nav Ustawień). min-w-0 — clip nie zeruje min-width elementu flex. */}
      <div className="flex min-h-screen min-w-0 flex-1 flex-col overflow-x-clip md:pl-64 print:pl-0">
        {/* Workspace header — jeden rząd o stałej wysokości h-14 (56 px): nazwa + status w jednej
            linii, przyciski obok (na telefonie same ikony). Recepcja przykleja swój panel pod nim (top-14). */}
        <header data-workspace-header className="print:hidden sticky top-0 z-20 flex h-14 items-center justify-between gap-3 border-b bg-background px-4 md:px-6">
          {/* pl-12 na mobile — robi miejsce na hamburger z EventSidebar */}
          <div className="flex min-w-0 items-center gap-2 pl-12 md:pl-0">
            <span className="truncate text-sm font-semibold leading-tight" title={event?.name ?? undefined}>
              {event?.name ?? "Wydarzenie"}
            </span>
            {event?.status && (
              <Badge
                variant={STATUS_VARIANTS[event.status] ?? "secondary"}
                className={event.status === "live" ? "animate-pulse" : undefined}
              >
                {STATUS_LABELS[event.status] ?? event.status}
              </Badge>
            )}
          </div>
          {event?.slug && !receptionOnly && (
            <div data-tour="top-actions" className="flex shrink-0 items-center gap-2">
              <TourButton />
              <ShareEventDialog
                compactOnMobile
                url={buildEventApexUrl(event.slug, origin)}
                eventName={event.name ?? ""}
                slug={event.slug}
                disabled={event.status === "draft"}
              />
              <Button asChild variant="outline" size="sm">
                <a
                  href={`/e/${event.slug}?preview=1`}
                  target="_blank"
                  rel="noopener noreferrer"
                  title="Podgląd strony wydarzenia"
                >
                  <ExternalLink className="size-4" />
                  <span className="max-sm:sr-only">Podgląd</span>
                </a>
              </Button>
            </div>
          )}
        </header>

        {/* Treść strony */}
        <div className="flex-1 px-4 sm:px-0">
          <PendingContent scope={`/admin/events/${eventId}`} skeleton={<AdminPageSkeleton />}>
            {children}
          </PendingContent>
        </div>
      </div>
      <EventTour />
    </div>
  );
}

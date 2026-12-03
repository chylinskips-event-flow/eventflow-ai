"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import {
  AlertCircle,
  Building2,
  Download,
  MapPin,
  MoreHorizontal,
  Pencil,
  QrCode,
  Trash2,
  Truck,
  UserCog,
} from "lucide-react";
import { deletePartner } from "./actions";
import type { Partner } from "@/lib/partners";
import type { PortalAccessSummary } from "@/lib/partner-portal-core";
import { requestStatusLabel, type RequestStatus } from "@/lib/booth-requests-core";
import { pluralizePl } from "@/lib/format";
import { partnerTierLabel } from "@/lib/partner-options";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { PartnerFormDialog } from "./partner-form-dialog";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

const TIER_BADGE_CLASSES: Record<string, string> = {
  gold: "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300",
  silver: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300",
  bronze:
    "bg-orange-100 text-orange-800 dark:bg-orange-900/40 dark:text-orange-300",
  partner: "bg-primary/10 text-primary",
};

type PortalStatus =
  | { kind: "pending"; count: number }
  | { kind: PortalAccessSummary };

const STATUS_BADGE: Record<
  PortalAccessSummary,
  { label: string; variant: "success" | "indigo" | "secondary" }
> = {
  active: { label: "Aktywny", variant: "success" },
  invited: { label: "Zaproszony", variant: "indigo" },
  none: { label: "Brak dostępu", variant: "secondary" },
};

const BOOTH_BADGE: Record<RequestStatus["kind"], "secondary" | "warning" | "indigo" | "success" | "destructive"> = {
  none: "secondary",
  pending: "warning",
  partial: "indigo",
  approved: "success",
  rejected: "destructive",
};

// Oczekujące akceptacje mają pierwszeństwo — to jedyny stan wymagający akcji organizatora.
function portalStatus(
  pendingReviews: number,
  access: PortalAccessSummary,
): PortalStatus {
  return pendingReviews > 0
    ? { kind: "pending", count: pendingReviews }
    : { kind: access };
}

export function PartnerCard({
  eventId,
  partner,
  checkinCount,
  leadCount,
  legacyLeadCount,
  leadsV2,
  pendingReviews,
  portalAccess,
  boothStatus,
}: {
  eventId: string;
  partner: Partner;
  checkinCount: number;
  leadCount: number;
  /** Faza B włączona: leady ze starego checkboxa (archiwum) — tylko eksport w menu „⋯”. */
  legacyLeadCount: number;
  leadsV2: boolean;
  pendingReviews: number;
  portalAccess: PortalAccessSummary;
  /** null = statusy wniosków nie wczytały się (baner błędu nad listą). */
  boothStatus: RequestStatus | null;
}) {
  const [isDeleteOpen, setIsDeleteOpen] = useState(false);
  const [isDeleting, startDeleteTransition] = useTransition();
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const tierLabel = partnerTierLabel(partner.tier);

  function handleDelete() {
    setDeleteError(null);
    startDeleteTransition(async () => {
      const result = await deletePartner(eventId, partner.id);
      if (result.status === "error") {
        setDeleteError(result.message ?? "Nie udało się usunąć partnera.");
        return;
      }
      setIsDeleteOpen(false);
    });
  }

  const status = portalStatus(pendingReviews, portalAccess);
  const panelHref = `/admin/events/${eventId}/partners/${partner.id}`;

  return (
    <div
      data-slot="card"
      className="flex h-full flex-col gap-3 rounded-2xl border bg-card p-3 shadow-xs transition-colors hover:border-primary/30 sm:p-4"
    >
      <div className="flex items-start gap-3">
        <div className="flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-xl border bg-background p-1.5">
          {partner.logo_url ? (
            // eslint-disable-next-line @next/next/no-img-element -- logo w Storage; next/image wymaga konfiguracji domen
            <img
              src={partner.logo_url}
              alt={partner.name}
              className="size-full object-contain"
            />
          ) : (
            <span className="flex size-full items-center justify-center rounded-lg bg-primary/10 text-primary">
              <Building2 className="size-5" aria-hidden="true" />
            </span>
          )}
        </div>

        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <div className="flex min-w-0 items-center gap-2">
            <span className="truncate font-semibold" title={partner.name}>
              {partner.name}
            </span>
            {tierLabel && (
              <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-xs font-medium", TIER_BADGE_CLASSES[partner.tier ?? ""])}>
                {tierLabel}
              </span>
            )}
          </div>
          <p className="flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
            <MapPin className="size-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate">{partner.booth_location || "Stoisko bez lokalizacji"}</span>
          </p>
        </div>

        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={`Więcej akcji: ${partner.name}`}
            >
              <MoreHorizontal />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {/* Stary eksport (zgody z check-inu). Przy Fazie B nowe leady pobiera partner
                w swoim panelu; tu zostaje archiwum, jeśli istnieje. */}
            {(leadsV2 ? legacyLeadCount : leadCount) > 0 && (
              <>
                <DropdownMenuItem asChild>
                  <a
                    href={`/admin/events/${eventId}/partners/${partner.id}/leads.csv`}
                    download
                  >
                    <Download />
                    {leadsV2 ? `Leady CSV — archiwum (${legacyLeadCount})` : "Leady CSV"}
                  </a>
                </DropdownMenuItem>
                <DropdownMenuSeparator />
              </>
            )}
            <DropdownMenuItem
              variant="destructive"
              onSelect={() => {
                setDeleteError(null);
                setIsDeleteOpen(true);
              }}
            >
              <Trash2 /> Usuń
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <dl className="grid grid-cols-2 gap-2">
        <div className="rounded-xl bg-muted/50 px-3 py-2">
          <dt className="text-xs text-muted-foreground">Wizyty na stoisku</dt>
          <dd className="text-lg leading-tight font-semibold tabular-nums">{checkinCount}</dd>
        </div>
        <div className="rounded-xl bg-muted/50 px-3 py-2">
          <dt className="text-xs text-muted-foreground">
            {pluralizePl(leadCount, ["Lead", "Leady", "Leady"])}
          </dt>
          <dd className="text-lg leading-tight font-semibold tabular-nums">{leadCount}</dd>
        </div>
      </dl>

      {/* flex-wrap + max-w-full/truncate: na wąskim ekranie plakietki zawijają się do
          kolejnej linii (a bardzo długie skracają), zamiast wystawać poza kartę. */}
      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
        {status.kind === "pending" ? (
          <Badge asChild variant="warning" className="max-w-full">
            <Link href={panelHref} className="hover:underline">
              <AlertCircle /> <span className="truncate">Do akceptacji ({status.count})</span>
            </Link>
          </Badge>
        ) : (
          <Badge variant={STATUS_BADGE[status.kind].variant} className="max-w-full">
            <span className="truncate">Panel: {STATUS_BADGE[status.kind].label.toLowerCase()}</span>
          </Badge>
        )}
        {boothStatus && (boothStatus.kind !== "none" || portalAccess === "active") && (
          <Badge asChild variant={BOOTH_BADGE[boothStatus.kind]} className="max-w-full">
            <Link href={panelHref} className="hover:underline">
              <Truck /> <span className="truncate">Stoisko: {requestStatusLabel(boothStatus)}</span>
            </Link>
          </Badge>
        )}
      </div>

      <div className="mt-auto flex items-center gap-1 border-t pt-3">
        <Button asChild variant="outline" size="sm" className="flex-1 sm:flex-none">
          <Link href={panelHref}>
            <UserCog /> Panel partnera
          </Link>
        </Button>
        <Button asChild variant="ghost" size="sm">
          <a
            href={`/admin/events/${eventId}/partners/${partner.id}/booth-qr`}
            target="_blank"
            rel="noopener noreferrer"
          >
            <QrCode /> QR stoiska
          </a>
        </Button>
        <PartnerFormDialog
          eventId={eventId}
          partner={partner}
          trigger={
            <Button variant="ghost" size="icon-sm" className="ml-auto" aria-label={`Edytuj partnera: ${partner.name}`}>
              <Pencil />
            </Button>
          }
        />
      </div>

        <AlertDialog
          open={isDeleteOpen}
          onOpenChange={(open) => {
            if (isDeleting) return;
            setIsDeleteOpen(open);
          }}
        >
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Usunąć partnera?</AlertDialogTitle>
              <AlertDialogDescription>
                Usunięcie partnera {partner.name} jest nieodwracalne. Skasuje też
                jego check-iny i zadania przy stoisku.
              </AlertDialogDescription>
            </AlertDialogHeader>
            {deleteError && (
              <p className="text-sm text-destructive">{deleteError}</p>
            )}
            <AlertDialogFooter>
              <AlertDialogCancel disabled={isDeleting}>
                Anuluj
              </AlertDialogCancel>
              <Button
                variant="destructive"
                onClick={handleDelete}
                disabled={isDeleting}
              >
                {isDeleting ? "Usuwanie..." : "Usuń"}
              </Button>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
    </div>
  );
}

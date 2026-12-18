"use client";

import { useActionState } from "react";
import { DoorOpen, Ticket } from "lucide-react";
import {
  PARTNER_ATTENDEE_QUOTA_MAX,
  quotaLabel,
  ticketStatusText,
  type PartnerAttendeeView,
} from "@/lib/partner-attendees-core";
import { formatDateTime } from "@/lib/format";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyList, FormCard, SectionIntro } from "@/components/admin-section";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { setPartnerAttendeeQuota, type PortalAdminState } from "./actions";

const idle: PortalAdminState = { status: "idle" };

/**
 * Bilety partnera w szczegółach partnera: limit osób (ustawia organizator) i lista osób dodanych
 * przez partnera. Osoby są zwykłymi uczestnikami (status zatwierdzony, bilet QR) — usuwa się je
 * na liście uczestników, jak każdego innego.
 */
export function PartnerAttendeesAdmin({
  eventId,
  partnerId,
  quota,
  attendees,
  timezone,
}: {
  eventId: string;
  partnerId: string;
  quota: number;
  attendees: PartnerAttendeeView[];
  timezone: string | null;
}) {
  const [state, formAction, isPending] = useActionState(
    (prev: PortalAdminState, fd: FormData) => setPartnerAttendeeQuota(eventId, partnerId, prev, fd),
    idle,
  );
  const checkedIn = attendees.filter((a) => a.checked_in_at).length;

  return (
    <section className="flex flex-col gap-4">
      <h2 className="sr-only">Bilety partnera</h2>
      <SectionIntro>
        Partner dodaje w swoim panelu osoby (np. obsługę stoiska). Każda od razu dostaje bilet z kodem QR i jest
        meldowana na recepcji jak inni uczestnicy. Bilety partnera nie zmniejszają puli biletów w sprzedaży, ale liczą
        się do limitu uczestników w Twoim planie.
      </SectionIntro>
      <FormCard title="Limit osób partnera">
        <form action={formAction} className="flex flex-col gap-2 sm:flex-row sm:items-end">
          <div className="flex flex-col gap-2">
            <Label htmlFor="attendee-quota">Ile osób może dodać partner</Label>
            <Input
              id="attendee-quota"
              name="attendee_quota"
              type="number"
              inputMode="numeric"
              min={0}
              max={PARTNER_ATTENDEE_QUOTA_MAX}
              step={1}
              required
              defaultValue={quota}
              className="sm:w-40"
            />
          </div>
          <Button type="submit" disabled={isPending}>
            {isPending ? "Zapisywanie…" : "Zapisz limit"}
          </Button>
        </form>
        <p className="text-xs text-muted-foreground">0 = partner nie może dodawać osób. Zmniejszenie limitu nikogo nie usuwa.</p>
        {state.message && (
          <p
            role={state.status === "error" ? "alert" : "status"}
            className={cn("text-sm", state.status === "error" ? "text-destructive" : "text-muted-foreground")}
          >
            {state.message}
          </p>
        )}
      </FormCard>

      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-semibold">Osoby od partnera</h3>
        <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground tabular-nums">
          {quotaLabel(quota, attendees.length)}
        </span>
        {attendees.length > 0 && <span className="text-xs text-muted-foreground">na miejscu: {checkedIn}</span>}
      </div>
      {attendees.length === 0 ? (
        <EmptyList icon={Ticket} title="Partner nie dodał jeszcze nikogo." />
      ) : (
        <ul className="flex flex-col gap-2">
          {attendees.map((a) => {
            const name = [a.first_name, a.last_name].filter(Boolean).join(" ") || "–";
            const sent = formatDateTime(a.ticket_sent_at, timezone);
            return (
              <li key={a.id} className="flex flex-wrap items-center gap-3 rounded-2xl border bg-card p-3 shadow-xs">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{name}</span>
                    {a.checked_in_at && (
                      <Badge variant="success">
                        <DoorOpen className="size-3" aria-hidden="true" /> Na miejscu
                      </Badge>
                    )}
                  </div>
                  <p className="break-all text-sm text-muted-foreground">{a.email}</p>
                  <p className="text-xs text-muted-foreground">{ticketStatusText(sent, "organizer")}</p>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

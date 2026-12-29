"use client";

import { useActionState, useState, useTransition } from "react";
import { toast } from "sonner";
import { DoorOpen, Mail, Ticket, Trash2, UserRound } from "lucide-react";
import {
  PARTNER_ATTENDEE_BULK_MAX,
  quotaLabel,
  remainingSlots,
  ticketStatusText,
  type PartnerAttendeeView,
} from "@/lib/partner-attendees-core";
import { formatDateTime } from "@/lib/format";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import type { PartnerActionState } from "./actions";
import {
  addPartnerAttendeeAction,
  addPartnerAttendeeListAction,
  removePartnerAttendeeAction,
  resendPartnerTicketAction,
} from "./attendee-actions";

const idle: PartnerActionState = { status: "idle" };

function Message({ state }: { state: PartnerActionState }) {
  if (!state.message) return null;
  return (
    <p role={state.status === "error" ? "alert" : "status"} className={cn("text-sm", state.status === "error" ? "text-destructive" : "text-muted-foreground")}>
      {state.message}
    </p>
  );
}

/**
 * Zakładka „Bilety partnera”: osoby, dla których partner zgłasza wejście na wydarzenie. Każda dostaje
 * od razu mail z biletem (kod QR), a recepcja melduje ją jak każdego uczestnika. Limit miejsc ustawia
 * organizator; bilety partnera nie zmniejszają puli biletów w sprzedaży.
 */
export function PartnerAttendeesCard({
  partnerId,
  quota,
  attendees,
  timezone,
}: {
  partnerId: string;
  quota: number;
  attendees: PartnerAttendeeView[];
  timezone: string | null;
}) {
  const used = attendees.length;
  const free = remainingSlots(quota, used);

  if (quota === 0 && used === 0) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Bilety partnera</CardTitle>
          <CardDescription>Osoby z Twojej firmy, które wejdą na wydarzenie na bilet partnera.</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex items-start gap-3 rounded-xl border bg-muted/40 p-4 text-sm">
            <Ticket className="mt-0.5 size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
            <div>
              <p className="font-medium">Organizator nie przydzielił Ci jeszcze miejsc.</p>
              <p className="text-muted-foreground">Gdy to zrobi, dodasz tu osoby, a każda dostanie bilet z kodem QR na wejście.</p>
            </div>
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Bilety partnera</CardTitle>
        <CardDescription>
          Dodaj osoby z Twojej firmy (np. obsługę stoiska). Każda od razu dostanie e-mailem bilet z kodem QR,
          a recepcja odhaczy ją na wejściu. Podajesz dane tych osób organizatorowi — poinformujemy je o tym w mailu.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        <div className="flex flex-wrap items-center gap-3 rounded-xl border bg-background p-3 text-sm">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <Ticket className="size-4" aria-hidden="true" />
          </span>
          <p className="min-w-0 flex-1">
            Wykorzystane miejsca: <strong data-testid="partner-attendee-quota">{quotaLabel(quota, used)}</strong>
            {free === 0 && <span className="text-muted-foreground"> · brak wolnych miejsc</span>}
          </p>
        </div>

        {/* Formularze zostają też przy pełnym limicie (przycisk wyłączony): po dodaniu osoby na ostatnie
            wolne miejsce strona się odświeża, a komunikat wyniku (np. o limicie maili) musi zostać widoczny. */}
        <AddPersonForm partnerId={partnerId} full={free === 0} />
        <AddListForm partnerId={partnerId} free={free} />

        {attendees.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nie dodano jeszcze nikogo.</p>
        ) : (
          <ul className="flex flex-col gap-2" aria-label="Osoby z biletem partnera">
            {attendees.map((a) => (
              <PersonRow key={a.id} partnerId={partnerId} person={a} timezone={timezone} />
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

function AddPersonForm({ partnerId, full }: { partnerId: string; full: boolean }) {
  const [formKey, setFormKey] = useState(0);
  const [state, formAction, isPending] = useActionState(async (prev: PartnerActionState, fd: FormData) => {
    const res = await addPartnerAttendeeAction(partnerId, prev, fd);
    if (res.status === "success") setFormKey((k) => k + 1);
    return res;
  }, idle);
  return (
    <form key={formKey} action={formAction} className="flex flex-col gap-3 rounded-lg border p-4">
      <p className="text-sm font-medium">Dodaj osobę</p>
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="pa-first">Imię</Label>
          <Input id="pa-first" name="first_name" required maxLength={100} autoComplete="off" />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="pa-last">Nazwisko</Label>
          <Input id="pa-last" name="last_name" required maxLength={100} autoComplete="off" />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="pa-email">E-mail</Label>
          <Input id="pa-email" name="email" type="email" required maxLength={254} autoComplete="off" />
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={isPending || full}>
          {isPending ? "Dodawanie…" : "Dodaj i wyślij bilet"}
        </Button>
        {full && state.status === "idle" && (
          <p className="text-sm text-muted-foreground">Brak wolnych miejsc — usuń kogoś albo poproś organizatora o więcej.</p>
        )}
        <Message state={state} />
      </div>
    </form>
  );
}

function AddListForm({ partnerId, free }: { partnerId: string; free: number }) {
  const [open, setOpen] = useState(false);
  const [formKey, setFormKey] = useState(0);
  const [state, formAction, isPending] = useActionState(async (prev: PartnerActionState, fd: FormData) => {
    const res = await addPartnerAttendeeListAction(partnerId, prev, fd);
    if (res.status === "success") setFormKey((k) => k + 1);
    return res;
  }, idle);
  if (!open) {
    return (
      <div>
        <Button type="button" variant="outline" size="sm" disabled={free === 0} onClick={() => setOpen(true)}>
          Wklej listę osób
        </Button>
      </div>
    );
  }
  return (
    <form key={formKey} action={formAction} className="flex flex-col gap-3 rounded-lg border p-4">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="pa-list">Lista osób</Label>
        <Textarea
          id="pa-list"
          name="list"
          rows={5}
          placeholder={"Imię;Nazwisko;E-mail\nAnna;Kowalska;anna@firma.pl"}
        />
        <p className="text-xs text-muted-foreground">
          Skopiuj z Excela albo wklej CSV: imię, nazwisko i e-mail w każdym wierszu. Najwyżej {Math.min(free, PARTNER_ATTENDEE_BULK_MAX)} os.
          naraz (wolne miejsca: {free}).
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={isPending || free === 0}>
          {isPending ? "Dodawanie…" : "Dodaj z listy"}
        </Button>
        <Message state={state} />
      </div>
    </form>
  );
}

function PersonRow({ partnerId, person, timezone }: { partnerId: string; person: PartnerAttendeeView; timezone: string | null }) {
  const [isPending, startTransition] = useTransition();
  const name = [person.first_name, person.last_name].filter(Boolean).join(" ") || "–";
  const sent = formatDateTime(person.ticket_sent_at, timezone);
  return (
    <li className="flex flex-wrap items-center gap-3 rounded-lg border p-3">
      <UserRound className="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium">{name}</span>
          {person.checked_in_at ? (
            <Badge variant="success">
              <DoorOpen className="size-3" aria-hidden="true" /> Na miejscu
            </Badge>
          ) : (
            <Badge variant="secondary">Jeszcze nie na miejscu</Badge>
          )}
        </div>
        <p className="break-all text-xs text-muted-foreground">{person.email}</p>
        <p className="text-xs text-muted-foreground">{ticketStatusText(sent, "partner")}</p>
      </div>
      <div className="flex items-center gap-1">
        <Button
          size="sm"
          variant="ghost"
          disabled={isPending}
          aria-label={`Wyślij bilet ponownie: ${name}`}
          title="Wyślij bilet ponownie"
          onClick={() =>
            startTransition(async () => {
              const res = await resendPartnerTicketAction(partnerId, person.id);
              if (res.status === "error") toast.error(res.message ?? "Nie udało się wysłać biletu.");
              else toast.success(res.message ?? "Wysłano.");
            })
          }
        >
          <Mail className="size-4" />
        </Button>
        {!person.checked_in_at && (
          <Button
            size="sm"
            variant="ghost"
            disabled={isPending}
            aria-label={`Usuń: ${name}`}
            title="Usuń"
            onClick={() => {
              if (!window.confirm(`Usunąć ${name}? Bilet przestanie działać, a miejsce wróci do puli.`)) return;
              startTransition(async () => {
                const res = await removePartnerAttendeeAction(partnerId, person.id);
                if (res.status === "error") toast.error(res.message ?? "Nie udało się usunąć.");
                else toast.success(res.message ?? "Usunięto.");
              });
            }}
          >
            <Trash2 className="size-4" />
          </Button>
        )}
      </div>
    </li>
  );
}

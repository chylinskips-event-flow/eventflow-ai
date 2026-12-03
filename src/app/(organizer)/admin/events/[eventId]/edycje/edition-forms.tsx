"use client";

import { useActionState, useState } from "react";
import { CopyPlus, Link2, Unlink } from "lucide-react";
import { EventAddressField } from "@/components/event-address-field";
import { RequiredMark } from "@/components/required-mark";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { DateTimePicker } from "@/components/ui/datetime-picker";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { EDITION_COPY_OPTIONS } from "@/lib/event-series-core";
import { slugify } from "@/lib/slug";
import { cn } from "@/lib/utils";
import {
  attachEventToSeries,
  createNextEdition,
  leaveSeries,
  renameSeries,
  type EditionFormState,
} from "./actions";

const IDLE: EditionFormState = { status: "idle" };
const SELECT =
  "h-10 w-full rounded-md border bg-background px-3 text-sm shadow-xs focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none";

function FieldError({ message }: { message?: string | null }) {
  return message ? <p className="text-sm text-destructive">{message}</p> : null;
}

function Status({ state }: { state: EditionFormState }) {
  if (state.status === "idle" || !state.message || state.field) return null;
  return (
    <p
      role={state.status === "error" ? "alert" : "status"}
      className={cn("text-sm", state.status === "error" ? "text-destructive" : "text-emerald-700 dark:text-emerald-300")}
    >
      {state.message}
    </p>
  );
}

/** Formularz „Utwórz kolejną edycję”: nazwa, adres, termin i zakres kopii. */
export function NextEditionForm({
  eventId,
  defaults,
}: {
  eventId: string;
  defaults: { name: string; startsAt: string; endsAt: string; timezoneLabel: string };
}) {
  const [state, action, pending] = useActionState(createNextEdition.bind(null, eventId), IDLE);
  const [name, setName] = useState(defaults.name);
  const [slug, setSlug] = useState(slugify(defaults.name));
  const [slugTouched, setSlugTouched] = useState(false);
  const [startsAt, setStartsAt] = useState(defaults.startsAt);
  const [endsAt, setEndsAt] = useState(defaults.endsAt);
  const err = (field: NonNullable<EditionFormState["field"]>) =>
    state.status === "error" && state.field === field ? state.message : null;

  return (
    <form action={action} className="flex flex-col gap-5">
      <div className="flex flex-col gap-2">
        <Label htmlFor="edition_name">
          Nazwa nowej edycji
          <RequiredMark />
        </Label>
        <Input
          id="edition_name"
          name="name"
          value={name}
          maxLength={200}
          onChange={(e) => {
            setName(e.target.value);
            if (!slugTouched) setSlug(slugify(e.target.value));
          }}
        />
        <FieldError message={err("name")} />
      </div>
      <EventAddressField
        id="edition_slug"
        value={slug}
        onChange={(v) => {
          setSlugTouched(true);
          setSlug(v);
        }}
        requiredMark
        error={err("slug")}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-2">
          <Label htmlFor="edition_starts_at">
            Początek
            <RequiredMark />
          </Label>
          <DateTimePicker id="edition_starts_at" name="starts_at" value={startsAt} onChange={setStartsAt} />
          <FieldError message={err("starts_at")} />
        </div>
        <div className="flex min-w-0 flex-col gap-2">
          <Label htmlFor="edition_ends_at">
            Koniec
            <RequiredMark />
          </Label>
          <DateTimePicker id="edition_ends_at" name="ends_at" value={endsAt} onChange={setEndsAt} />
          <FieldError message={err("ends_at")} />
        </div>
      </div>
      <p className="-mt-2 text-xs text-muted-foreground">Strefa czasowa jak w tym wydarzeniu: {defaults.timezoneLabel}.</p>

      <fieldset className="flex flex-col gap-3">
        <legend className="mb-1 text-sm font-medium">Co skopiować</legend>
        <p className="text-xs text-muted-foreground">
          Ustawienia, wygląd i miejsce kopiujemy zawsze. Nowa edycja startuje jako szkic.
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          {EDITION_COPY_OPTIONS.map((o) => (
            <label key={o.key} className="flex items-start gap-2.5 rounded-xl border p-3 text-sm has-[[data-state=checked]]:border-primary/40 has-[[data-state=checked]]:bg-primary/5">
              <Checkbox name={`copy_${o.key}`} defaultChecked className="mt-0.5" />
              <span className="flex flex-col gap-0.5">
                <span className="font-medium">{o.label}</span>
                <span className="text-xs text-muted-foreground">{o.description}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <Status state={state} />
      <Button type="submit" disabled={pending} className="w-full sm:w-fit">
        <CopyPlus className="size-4" aria-hidden="true" />
        {pending ? "Tworzenie edycji…" : "Utwórz edycję"}
      </Button>
    </form>
  );
}

export function SeriesNameForm({ eventId, name }: { eventId: string; name: string }) {
  const [state, action, pending] = useActionState(renameSeries.bind(null, eventId), IDLE);
  return (
    <form action={action} className="flex flex-col gap-2">
      <Label htmlFor="series_name">Nazwa serii</Label>
      <div className="flex flex-col gap-2 sm:flex-row">
        <Input id="series_name" name="series_name" defaultValue={name} maxLength={120} className="sm:max-w-sm" />
        <Button type="submit" variant="outline" disabled={pending}>
          {pending ? "Zapisywanie…" : "Zapisz"}
        </Button>
      </div>
      <FieldError message={state.status === "error" && state.field === "series_name" ? state.message : null} />
      <Status state={state} />
    </form>
  );
}

export function AttachEventForm({
  eventId,
  events,
}: {
  eventId: string;
  events: { id: string; name: string; label: string }[];
}) {
  const [state, action, pending] = useActionState(attachEventToSeries.bind(null, eventId), IDLE);
  return (
    <form action={action} className="flex flex-col gap-2">
      <Label htmlFor="attach_event">Dołącz istniejące wydarzenie</Label>
      <div className="flex flex-col gap-2 sm:flex-row">
        <select id="attach_event" name="event_id" defaultValue="" className={cn(SELECT, "sm:max-w-sm")}>
          <option value="" disabled>
            — wybierz wydarzenie —
          </option>
          {events.map((e) => (
            <option key={e.id} value={e.id}>
              {e.label}
            </option>
          ))}
        </select>
        <Button type="submit" variant="outline" disabled={pending}>
          <Link2 className="size-4" aria-hidden="true" />
          {pending ? "Dołączanie…" : "Dołącz"}
        </Button>
      </div>
      <FieldError message={state.status === "error" && state.field === "event" ? state.message : null} />
      <Status state={state} />
    </form>
  );
}

export function LeaveSeriesButton({ eventId }: { eventId: string }) {
  const [state, action, pending] = useActionState(async () => leaveSeries(eventId), IDLE);
  return (
    <form
      action={action}
      onSubmit={(e) => {
        if (!window.confirm("Odłączyć to wydarzenie od serii? Dane wydarzenia zostają bez zmian.")) e.preventDefault();
      }}
      className="flex flex-col gap-2"
    >
      <Button type="submit" variant="ghost" size="sm" disabled={pending} className="w-fit text-muted-foreground">
        <Unlink className="size-4" aria-hidden="true" />
        Odłącz to wydarzenie od serii
      </Button>
      <Status state={state} />
    </form>
  );
}

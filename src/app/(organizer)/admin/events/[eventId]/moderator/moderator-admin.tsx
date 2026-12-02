"use client";

import { useActionState, useState, useTransition } from "react";
import { toast } from "sonner";
import { Check, ChevronDown, Copy, ExternalLink, KeyRound, Link2Off, Megaphone, NotebookPen, Trash2, type LucideIcon } from "lucide-react";
import { ALERT_MAX_LENGTH, MODERATOR_NOTE_MAX_LENGTH } from "@/lib/moderator-core";
import { formatDateTime } from "@/lib/format";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { TabbedSections } from "@/components/tabbed-sections";
import { MODERATOR_DEFAULT_TAB, MODERATOR_TABS, type ModeratorTabKey } from "@/lib/organizer-tabs";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import {
  createAlert,
  createModeratorLink,
  deleteAlert,
  revokeModeratorLink,
  saveModeratorNote,
  type ModeratorAdminState,
} from "./actions";

const idle: ModeratorAdminState = { status: "idle" };
const ALL_ROOMS = "__all__";

type LinkView = { id: string; label: string; room: string | null; revoked: boolean; url: string };
type AlertView = {
  id: string;
  content: string;
  room: string | null;
  is_important: boolean;
  announced_at: string | null;
  announced_by: string | null;
};
type SessionView = { id: string; title: string; meta: string; note: string };

export function ModeratorAdmin({
  eventId,
  rooms,
  links,
  alerts,
  script,
  sessions,
  timezone,
  initialTab,
}: {
  eventId: string;
  rooms: string[];
  links: LinkView[];
  alerts: AlertView[];
  script: string;
  sessions: SessionView[];
  timezone: string | null;
  /** Zakładka z `?tab=` (resolveTabKey na serwerze). */
  initialTab: ModeratorTabKey;
}) {
  return (
    <TabbedSections
      tabs={[...MODERATOR_TABS]}
      initialTab={initialTab}
      defaultTab={MODERATOR_DEFAULT_TAB}
      idPrefix="moderator"
      ariaLabel="Sekcje panelu prowadzących"
      panels={{
        linki: <LinksSection eventId={eventId} rooms={rooms} links={links} />,
        komunikaty: <AlertsSection eventId={eventId} rooms={rooms} alerts={alerts} timezone={timezone} />,
        scenariusz: <NotesSection eventId={eventId} script={script} sessions={sessions} />,
      }}
    />
  );
}

function useAdminAction() {
  const [isPending, startTransition] = useTransition();
  const run = (fn: () => Promise<ModeratorAdminState>) =>
    startTransition(async () => {
      const res = await fn();
      if (res.status === "error") toast.error(res.message ?? "Coś poszło nie tak.");
    });
  return { isPending, run };
}

/** Sala: lista z wyborem, wartość trafia do formularza ukrytym polem `room` („” = wszystkie sale). */
function RoomSelect({ id, rooms }: { id: string; rooms: string[] }) {
  const [value, setValue] = useState(ALL_ROOMS);
  return (
    <>
      <Select value={value} onValueChange={setValue}>
        <SelectTrigger id={id} className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL_ROOMS}>Wszystkie sale</SelectItem>
          {rooms.map((r) => (
            <SelectItem key={r} value={r}>
              {r}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <input type="hidden" name="room" value={value === ALL_ROOMS ? "" : value} />
    </>
  );
}

/** Wstęp zakładki: krótki opis zamiast powtórzonego tytułu karty. */
function SectionIntro({ children }: { children: React.ReactNode }) {
  return <p className="max-w-prose text-sm text-muted-foreground">{children}</p>;
}

/** Karta formularza dodawania (jedna warstwa obramowania). */
function FormCard({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-3 rounded-2xl border bg-card p-4 shadow-xs sm:p-5">
      <h2 className="text-sm font-semibold">{title}</h2>
      {children}
    </div>
  );
}

function EmptyList({ icon: Icon, title, text }: { icon: LucideIcon; title: string; text: string }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed px-6 py-8 text-center">
      <span className="flex size-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
        <Icon className="size-5" aria-hidden="true" />
      </span>
      <p className="text-sm font-medium">{title}</p>
      <p className="max-w-sm text-xs text-muted-foreground">{text}</p>
    </div>
  );
}

function FormMessage({ state }: { state: ModeratorAdminState }) {
  if (!state.message) return null;
  return (
    <p className={cn("text-sm", state.status === "error" ? "text-destructive" : "text-muted-foreground")}>
      {state.message}
    </p>
  );
}

// ── Linki ──────────────────────────────────────────────────────────────────

function LinksSection({ eventId, rooms, links }: { eventId: string; rooms: string[]; links: LinkView[] }) {
  const [formKey, setFormKey] = useState(0);
  const [state, formAction, isPending] = useActionState(
    async (prev: ModeratorAdminState, formData: FormData) => {
      const res = await createModeratorLink(eventId, prev, formData);
      if (res.status === "success") setFormKey((k) => k + 1);
      return res;
    },
    idle,
  );
  const active = links.filter((l) => !l.revoked);
  const revoked = links.filter((l) => l.revoked);

  return (
    <div className="flex flex-col gap-4">
      <SectionIntro>
        Osobny link dla każdej sali (albo jeden na wszystkie). Kto ma link, ten widzi panel —
        przekaż go tylko prowadzącemu. Link można w każdej chwili unieważnić.
      </SectionIntro>

      <FormCard title="Nowy link">
        <form key={formKey} action={formAction} className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="flex flex-1 flex-col gap-2">
            <Label htmlFor="link-label">Prowadzący</Label>
            <Input id="link-label" name="label" required maxLength={100} placeholder="Np. Anna — Sala A" />
          </div>
          <div className="flex flex-col gap-2 sm:w-48">
            <Label htmlFor="link-room">Sala</Label>
            <RoomSelect id="link-room" rooms={rooms} />
          </div>
          <Button type="submit" disabled={isPending}>
            {isPending ? "Tworzenie…" : "Utwórz link"}
          </Button>
        </form>
        <FormMessage state={state} />
      </FormCard>

      {active.length === 0 ? (
        <EmptyList
          icon={KeyRound}
          title="Brak aktywnych linków."
          text="Utwórz link dla prowadzącego — otworzy panel sali na telefonie lub tablecie, bez zakładania konta."
        />
      ) : (
        <ul className="flex flex-col gap-2">
          {active.map((l) => (
            <LinkRow key={l.id} eventId={eventId} link={l} />
          ))}
        </ul>
      )}
      {revoked.length > 0 && (
        <details className="rounded-xl px-1 text-sm">
          <summary className="cursor-pointer text-muted-foreground">Unieważnione ({revoked.length})</summary>
          <ul className="mt-2 flex flex-col gap-1 text-muted-foreground">
            {revoked.map((l) => (
              <li key={l.id} className="line-through">
                {l.label} · {l.room ?? "wszystkie sale"}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

function LinkRow({ eventId, link }: { eventId: string; link: LinkView }) {
  const { isPending, run } = useAdminAction();
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link.url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Nie udało się skopiować — zaznacz link ręcznie.");
    }
  };

  return (
    <li className="flex flex-col gap-3 rounded-2xl border bg-card p-3 shadow-xs sm:flex-row sm:items-center sm:p-4">
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <span
          aria-hidden="true"
          className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-sm font-semibold text-primary uppercase"
        >
          {link.label.trim()[0] ?? "?"}
        </span>
        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium">{link.label}</span>
            <Badge variant="secondary">{link.room ?? "Wszystkie sale"}</Badge>
          </div>
          <code className="truncate text-xs text-muted-foreground" title={link.url}>
            {link.url}
          </code>
        </div>
      </div>
      <div className="flex shrink-0 flex-wrap gap-1.5">
        <Button size="sm" variant="outline" onClick={copy} className="max-sm:flex-1">
          {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
          {copied ? "Skopiowano" : "Kopiuj"}
        </Button>
        <Button size="sm" variant="outline" asChild className="max-sm:flex-1">
          <a href={link.url} target="_blank" rel="noopener noreferrer">
            <ExternalLink className="size-4" />
            Otwórz
          </a>
        </Button>
        <Button
          size="sm"
          variant="ghost"
          disabled={isPending}
          className="text-muted-foreground hover:text-destructive"
          onClick={() => {
            if (window.confirm(`Unieważnić link „${link.label}”? Prowadzący straci dostęp do panelu.`)) {
              run(() => revokeModeratorLink(eventId, link.id));
            }
          }}
        >
          <Link2Off className="size-4" />
          Unieważnij
        </Button>
      </div>
    </li>
  );
}

// ── Komunikaty ─────────────────────────────────────────────────────────────

function AlertsSection({
  eventId,
  rooms,
  alerts,
  timezone,
}: {
  eventId: string;
  rooms: string[];
  alerts: AlertView[];
  timezone: string | null;
}) {
  const [formKey, setFormKey] = useState(0);
  const [state, formAction, isPending] = useActionState(
    async (prev: ModeratorAdminState, formData: FormData) => {
      const res = await createAlert(eventId, prev, formData);
      if (res.status === "success") setFormKey((k) => k + 1);
      return res;
    },
    idle,
  );

  return (
    <div className="flex flex-col gap-4">
      <SectionIntro>
        Ważne rzeczy do przekazania ze sceny (zmiana sali, przerwa, zguba, konkurs). Pojawiają się
        od razu w panelu prowadzącego; po ogłoszeniu prowadzący je odhacza.
      </SectionIntro>

      <FormCard title="Nowy komunikat">
        <form key={formKey} action={formAction} className="flex flex-col gap-3">
          <div className="flex flex-col gap-2">
            <Label htmlFor="alert-content">Treść</Label>
            <Textarea
              id="alert-content"
              name="content"
              required
              rows={3}
              maxLength={ALERT_MAX_LENGTH}
              placeholder="Np. Lunch przesunięty na 13:15. Prosimy o zajęcie miejsc przed panelem."
            />
          </div>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="flex flex-col gap-2 sm:w-48">
              <Label htmlFor="alert-room">Sala</Label>
              <RoomSelect id="alert-room" rooms={rooms} />
            </div>
            <div className="flex items-center gap-2 sm:pb-2">
              <Checkbox id="alert-important" name="important" />
              <Label htmlFor="alert-important" className="font-normal">
                Ważne (wyróżnione)
              </Label>
            </div>
            <Button type="submit" disabled={isPending} className="sm:ml-auto">
              {isPending ? "Dodawanie…" : "Dodaj komunikat"}
            </Button>
          </div>
          <FormMessage state={state} />
        </form>
      </FormCard>

      {alerts.length === 0 ? (
        <EmptyList
          icon={Megaphone}
          title="Brak komunikatów."
          text="Dodany komunikat od razu trafi do panelu prowadzącego wybranej sali."
        />
      ) : (
        <ul className="flex flex-col gap-2">
          {alerts.map((a) => (
            <AlertRow key={a.id} eventId={eventId} alert={a} timezone={timezone} />
          ))}
        </ul>
      )}
    </div>
  );
}

function AlertRow({ eventId, alert, timezone }: { eventId: string; alert: AlertView; timezone: string | null }) {
  const { isPending, run } = useAdminAction();
  return (
    <li
      className={cn(
        "flex items-start gap-3 rounded-2xl border bg-card p-3 shadow-xs sm:p-4",
        alert.is_important && !alert.announced_at && "border-amber-400 bg-amber-50 dark:bg-amber-950/30",
        alert.announced_at && "opacity-60",
      )}
    >
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <p className="whitespace-pre-line break-words text-sm">{alert.content}</p>
        <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
          <Badge variant="secondary">{alert.room ?? "Wszystkie sale"}</Badge>
          {alert.is_important && <Badge variant="warning">Ważne</Badge>}
          {alert.announced_at ? (
            <Badge variant="success">
              Ogłoszone {formatDateTime(alert.announced_at, timezone)}
              {alert.announced_by ? ` · ${alert.announced_by}` : ""}
            </Badge>
          ) : (
            <span>Czeka na ogłoszenie</span>
          )}
        </div>
      </div>
      <Button
        size="sm"
        variant="ghost"
        disabled={isPending}
        aria-label="Usuń komunikat"
        className="shrink-0 text-muted-foreground hover:text-destructive"
        onClick={() => {
          if (window.confirm("Usunąć komunikat?")) run(() => deleteAlert(eventId, alert.id));
        }}
      >
        <Trash2 className="size-4" />
      </Button>
    </li>
  );
}

// ── Scenariusz i notatki ───────────────────────────────────────────────────

function NotesSection({
  eventId,
  script,
  sessions,
}: {
  eventId: string;
  script: string;
  sessions: SessionView[];
}) {
  return (
    <div className="flex flex-col gap-4">
      <SectionIntro>
        Widoczne tylko w panelu prowadzącego (nie dla uczestników). Scenariusz dotyczy całego
        wydarzenia, notatki — konkretnych sesji (np. zapowiedź prelegenta, kolejność paneli).
      </SectionIntro>
      <FormCard title="Scenariusz wydarzenia">
        <NoteForm eventId={eventId} sessionId={null} label="Scenariusz wydarzenia" hideLabel initial={script} rows={8} />
      </FormCard>
      {sessions.length === 0 ? (
        <EmptyList
          icon={NotebookPen}
          title="Brak sesji w agendzie."
          text="Notatki do sesji pojawią się tu, gdy dodasz sesje w Agendzie."
        />
      ) : (
        <div className="flex flex-col gap-2">
          <h2 className="px-1 text-sm font-semibold">Notatki do sesji</h2>
          <ul className="flex flex-col divide-y overflow-hidden rounded-2xl border bg-card shadow-xs">
            {sessions.map((s) => (
              <li key={s.id}>
                <details className="group" open={!!s.note}>
                  <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-3 text-sm transition-colors hover:bg-muted/40 [&::-webkit-details-marker]:hidden">
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate font-medium">{s.title}</span>
                      <span className="truncate text-xs text-muted-foreground">{s.meta}</span>
                    </span>
                    {s.note && <Badge variant="indigo">notatka</Badge>}
                    <ChevronDown className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden="true" />
                  </summary>
                  <div className="border-t bg-muted/20 px-4 py-3">
                    <NoteForm eventId={eventId} sessionId={s.id} label="Notatka dla prowadzącego" initial={s.note} rows={4} />
                  </div>
                </details>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function NoteForm({
  eventId,
  sessionId,
  label,
  hideLabel,
  initial,
  rows,
}: {
  eventId: string;
  sessionId: string | null;
  label: string;
  /** Etykieta tylko dla czytników ekranu (gdy tytuł karty mówi to samo). */
  hideLabel?: boolean;
  initial: string;
  rows: number;
}) {
  const [state, formAction, isPending] = useActionState(
    (prev: ModeratorAdminState, formData: FormData) => saveModeratorNote(eventId, sessionId, prev, formData),
    idle,
  );
  const id = `note-${sessionId ?? "script"}`;
  return (
    <form action={formAction} className="flex flex-col gap-2">
      <Label htmlFor={id} className={hideLabel ? "sr-only" : undefined}>
        {label}
      </Label>
      <Textarea id={id} name="content" rows={rows} defaultValue={initial} maxLength={MODERATOR_NOTE_MAX_LENGTH} />
      <div className="flex items-center gap-3">
        <Button type="submit" size="sm" disabled={isPending}>
          {isPending ? "Zapisywanie…" : "Zapisz"}
        </Button>
        <FormMessage state={state} />
      </div>
    </form>
  );
}

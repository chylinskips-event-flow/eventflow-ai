"use client";

import { useState, useTransition } from "react";
import { CalendarRange, Copy, Mail, RotateCw, Trash2, UserPlus, X } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { INVITABLE_ROLES, ORG_ROLE_DESCRIPTION, ORG_ROLE_LABEL, type InvitableRole } from "@/lib/org-roles";
import type { OrgEventOption, TeamInvitation, TeamMember } from "@/lib/team";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  changeTeamMemberAccess,
  changeTeamMemberRole,
  inviteTeamMember,
  removeTeamMember,
  resendTeamInvitation,
  revokeTeamInvitation,
  type TeamActionState,
} from "./actions";

const idle: TeamActionState = { status: "idle" };

function formatDate(iso: string) {
  return new Intl.DateTimeFormat("pl-PL", { dateStyle: "medium", timeZone: "Europe/Warsaw" }).format(new Date(iso));
}

function report(result: TeamActionState) {
  if (result.status === "success") toast.success(result.message);
  else if (result.status === "error") toast.error(result.message);
}

export function TeamPanel({
  ownerEmail,
  members,
  invitations,
  events,
}: {
  ownerEmail: string | null;
  members: TeamMember[];
  invitations: TeamInvitation[];
  events: OrgEventOption[];
}) {
  return (
    <>
      <InviteForm events={events} />

      <section className="flex flex-col gap-3 rounded-2xl border bg-card p-5 shadow-sm" aria-labelledby="members-title">
        <h2 id="members-title" className="text-base font-semibold">
          Osoby w zespole ({members.length + 1})
        </h2>
        <ul className="flex flex-col divide-y overflow-hidden rounded-xl border">
          <li className="flex flex-wrap items-center gap-x-4 gap-y-2 p-3 text-sm">
            <span className="min-w-0 flex-1 break-all font-medium">{ownerEmail ?? "Ty"}</span>
            <Badge>{ORG_ROLE_LABEL.owner}</Badge>
          </li>
          {members.map((m) => (
            <MemberRow key={m.userId} member={m} events={events} />
          ))}
        </ul>
        {members.length === 0 && (
          <p className="text-sm text-muted-foreground">Na razie jesteś tu sam(a). Zaproś pierwszą osobę formularzem powyżej.</p>
        )}
      </section>

      {invitations.length > 0 && (
        <section className="flex flex-col gap-3 rounded-2xl border bg-card p-5 shadow-sm" aria-labelledby="invites-title">
          <h2 id="invites-title" className="text-base font-semibold">
            Wysłane zaproszenia ({invitations.length})
          </h2>
          <ul className="flex flex-col divide-y overflow-hidden rounded-xl border">
            {invitations.map((inv) => (
              <InvitationRow key={inv.id} invitation={inv} events={events} />
            ))}
          </ul>
        </section>
      )}

      <section className="flex flex-col gap-3 rounded-2xl border bg-card p-5 shadow-sm" aria-labelledby="roles-title">
        <h2 id="roles-title" className="text-base font-semibold">
          Co może każda rola
        </h2>
        <dl className="grid gap-3 text-sm sm:grid-cols-[10rem_1fr]">
          {(["owner", ...INVITABLE_ROLES] as const).map((role) => (
            <div key={role} className="contents">
              <dt className="font-medium">{ORG_ROLE_LABEL[role]}</dt>
              <dd className="text-muted-foreground">{ORG_ROLE_DESCRIPTION[role]}</dd>
            </div>
          ))}
        </dl>
      </section>
    </>
  );
}

function InviteForm({ events }: { events: OrgEventOption[] }) {
  // Wysyłka przez onSubmit (nie action), żeby po błędzie formularz zachował wpisany adres i wybór.
  const [state, setState] = useState<TeamActionState>(idle);
  const [isPending, startTransition] = useTransition();
  const [role, setRole] = useState<InvitableRole>("organizer");
  const [formKey, setFormKey] = useState(0);
  const error = state.status === "error" ? state.message : null;
  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    startTransition(async () => {
      const result = await inviteTeamMember(idle, formData);
      setState(result);
      if (result.status === "success") {
        setRole("organizer");
        setFormKey((k) => k + 1);
      }
    });
  };

  return (
    <section className="flex flex-col gap-4 rounded-2xl border bg-card p-5 shadow-sm" aria-labelledby="invite-title">
      <h2 id="invite-title" className="flex items-center gap-2 text-base font-semibold">
        <UserPlus className="size-5 text-primary" aria-hidden="true" />
        Zaproś osobę
      </h2>
      <form key={formKey} onSubmit={submit} className="flex flex-col gap-4">
        <div className="flex flex-col gap-2">
          <Label htmlFor="invite-email">E-mail</Label>
          <Input
            id="invite-email"
            name="email"
            type="email"
            inputMode="email"
            autoComplete="off"
            placeholder="anna@firma.pl"
            required
            className="h-11"
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? "invite-error" : undefined}
          />
        </div>
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 text-sm font-medium">Rola</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {INVITABLE_ROLES.map((r) => (
              <label
                key={r}
                className="flex cursor-pointer gap-3 rounded-xl border p-3 text-sm transition-colors has-[:checked]:border-primary has-[:checked]:bg-primary/5"
              >
                <input
                  type="radio"
                  name="role"
                  value={r}
                  checked={role === r}
                  onChange={() => setRole(r)}
                  className="mt-0.5 size-4 accent-[var(--primary)]"
                />
                <span className="flex flex-col gap-0.5">
                  <span className="font-medium">{ORG_ROLE_LABEL[r]}</span>
                  <span className="text-muted-foreground">{ORG_ROLE_DESCRIPTION[r]}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        <EventScopePicker events={events} idPrefix="invite" />
        {error && (
          <p id="invite-error" role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        {state.status === "success" && (
          <div role="status" className="flex flex-col gap-2 rounded-xl bg-emerald-50 px-3 py-2 text-sm text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
            <p className="font-medium">{state.message}</p>
            {state.inviteUrl && <InviteLink url={state.inviteUrl} />}
          </div>
        )}
        <Button type="submit" disabled={isPending} className="h-11 w-fit">
          <Mail className="size-4" aria-hidden="true" />
          {isPending ? "Wysyłanie..." : "Wyślij zaproszenie"}
        </Button>
      </form>
    </section>
  );
}

function InviteLink({ url }: { url: string }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <code className="min-w-0 flex-1 break-all rounded-lg bg-background/70 px-2 py-1 text-xs">{url}</code>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => navigator.clipboard.writeText(url).then(() => toast.success("Link skopiowany."), () => {})}
      >
        <Copy className="size-4" aria-hidden="true" />
        Kopiuj link
      </Button>
    </div>
  );
}

function MemberRow({ member, events }: { member: TeamMember; events: OrgEventOption[] }) {
  const [isPending, startTransition] = useTransition();
  const name = member.email ?? "Konto bez adresu";

  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 p-3 text-sm">
      {/* Na telefonie adres w całej szerokości, przyciski w wierszu pod nim. */}
      <div className="flex min-w-0 basis-full flex-col gap-0.5 sm:basis-0 sm:flex-1">
        <span className="break-all font-medium">{name}</span>
        <span className="text-xs text-muted-foreground">
          {scopeSummary(member.eventIds, events)} · w zespole od {formatDate(member.createdAt)}
        </span>
      </div>
      <AccessDialog member={member} events={events} name={name} />
      <label className="sr-only" htmlFor={`role-${member.userId}`}>
        Rola: {name}
      </label>
      <select
        id={`role-${member.userId}`}
        value={member.role}
        disabled={isPending}
        onChange={(e) => {
          const role = e.target.value;
          startTransition(async () => report(await changeTeamMemberRole(member.userId, role)));
        }}
        className="h-9 rounded-lg border bg-background px-2 text-sm"
      >
        {INVITABLE_ROLES.map((r) => (
          <option key={r} value={r}>
            {ORG_ROLE_LABEL[r]}
          </option>
        ))}
      </select>
      <AlertDialog>
        <AlertDialogTrigger asChild>
          <Button type="button" variant="ghost" size="sm" disabled={isPending} aria-label={`Usuń z zespołu: ${name}`}>
            <Trash2 className="size-4" aria-hidden="true" />
            <span className="max-sm:sr-only">Usuń</span>
          </Button>
        </AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Usunąć z zespołu?</AlertDialogTitle>
            <AlertDialogDescription>
              {name} straci dostęp do panelu organizacji od razu. Dane wydarzeń zostają bez zmian.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Anuluj</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => startTransition(async () => report(await removeTeamMember(member.userId)))}
            >
              Usuń z zespołu
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </li>
  );
}

function InvitationRow({ invitation, events }: { invitation: TeamInvitation; events: OrgEventOption[] }) {
  const [isPending, startTransition] = useTransition();
  const [link, setLink] = useState<string | null>(null);
  const expired = invitation.expired;

  return (
    <li className="flex flex-col gap-2 p-3 text-sm">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="flex min-w-0 basis-full flex-col gap-0.5 sm:basis-0 sm:flex-1">
          <span className="break-all font-medium">{invitation.email}</span>
          <span className="text-xs text-muted-foreground">
            {ORG_ROLE_LABEL[invitation.role]} · {scopeSummary(invitation.eventIds, events)} ·{" "}
            {expired ? "wygasło" : `ważne do ${formatDate(invitation.expiresAt)}`}
          </span>
        </div>
        {expired ? <Badge variant="outline">Wygasło</Badge> : <Badge variant="secondary">Czeka</Badge>}
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={isPending}
          onClick={() =>
            startTransition(async () => {
              const result = await resendTeamInvitation(invitation.id);
              report(result);
              if (result.status === "success" && result.inviteUrl) setLink(result.inviteUrl);
            })
          }
        >
          <RotateCw className="size-4" aria-hidden="true" />
          Wyślij ponownie
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={isPending}
          aria-label={`Anuluj zaproszenie: ${invitation.email}`}
          onClick={() => startTransition(async () => report(await revokeTeamInvitation(invitation.id)))}
        >
          <X className="size-4" aria-hidden="true" />
          <span className="max-sm:sr-only">Anuluj</span>
        </Button>
      </div>
      {link && <InviteLink url={link} />}
    </li>
  );
}

function scopeSummary(eventIds: string[] | null, events: OrgEventOption[]): string {
  if (!eventIds) return "wszystkie wydarzenia";
  const names = events.filter((e) => eventIds.includes(e.id)).map((e) => e.name);
  if (names.length === 0) return "brak dostępnych wydarzeń";
  return names.length <= 2 ? names.join(", ") : `${names.length} wydarzenia`;
}

/** Zakres dostępu: wszystkie wydarzenia (także przyszłe) albo wybrane z listy. */
function EventScopePicker({
  events,
  idPrefix,
  initial = null,
}: {
  events: OrgEventOption[];
  idPrefix: string;
  initial?: string[] | null;
}) {
  const [selected, setSelected] = useState(initial !== null);
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-2 text-sm font-medium">Dostęp do wydarzeń</legend>
      <div className="flex flex-col gap-2 text-sm">
        <label className="flex cursor-pointer items-start gap-3">
          <input
            type="radio"
            name="scope"
            value="all"
            checked={!selected}
            onChange={() => setSelected(false)}
            className="mt-0.5 size-4 accent-[var(--primary)]"
          />
          <span>
            <span className="font-medium">Wszystkie wydarzenia</span>
            <span className="block text-muted-foreground">Także te, które dodasz później.</span>
          </span>
        </label>
        <label className="flex cursor-pointer items-start gap-3">
          <input
            type="radio"
            name="scope"
            value="selected"
            checked={selected}
            onChange={() => setSelected(true)}
            disabled={events.length === 0}
            className="mt-0.5 size-4 accent-[var(--primary)]"
          />
          <span>
            <span className="font-medium">Wybrane wydarzenia</span>
            <span className="block text-muted-foreground">
              Bez dodawania nowych wydarzeń, edycji i ustawień płatności.
            </span>
          </span>
        </label>
      </div>
      {selected && (
        <ul className="ml-7 flex max-h-56 flex-col gap-1.5 overflow-y-auto rounded-xl border p-3 text-sm">
          {events.map((e) => (
            <li key={e.id}>
              <label className="flex cursor-pointer items-center gap-2" htmlFor={`${idPrefix}-ev-${e.id}`}>
                <input
                  id={`${idPrefix}-ev-${e.id}`}
                  type="checkbox"
                  name="event_ids"
                  value={e.id}
                  defaultChecked={initial?.includes(e.id) ?? false}
                  className="size-4 accent-[var(--primary)]"
                />
                <span className="min-w-0 break-words">{e.name}</span>
              </label>
            </li>
          ))}
        </ul>
      )}
    </fieldset>
  );
}

function AccessDialog({ member, events, name }: { member: TeamMember; events: OrgEventOption[]; name: string }) {
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<TeamActionState>(idle);
  const [isPending, startTransition] = useTransition();
  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    startTransition(async () => {
      const result = await changeTeamMemberAccess(member.userId, idle, formData);
      setState(result);
      report(result);
      if (result.status === "success") setOpen(false);
    });
  };
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button type="button" variant="ghost" size="sm" aria-label={`Zmień dostęp: ${name}`}>
          <CalendarRange className="size-4" aria-hidden="true" />
          <span className="max-sm:sr-only">Dostęp</span>
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Dostęp do wydarzeń</DialogTitle>
          <DialogDescription className="break-all">{name}</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="flex flex-col gap-4">
          <EventScopePicker events={events} idPrefix={`m-${member.userId}`} initial={member.eventIds} />
          {state.status === "error" && (
            <p role="alert" className="text-sm text-destructive">
              {state.message}
            </p>
          )}
          <DialogFooter>
            <Button type="submit" disabled={isPending}>
              {isPending ? "Zapisywanie..." : "Zapisz dostęp"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

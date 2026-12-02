"use client";

import { useActionState, useState, useTransition } from "react";
import { toast } from "sonner";
import { ArrowRight, Check, Copy, ExternalLink, FileText, Mail, Phone, UserRound, UserX, Users, X } from "lucide-react";
import type { PartnerContact, PartnerMaterial, ProfileDraft } from "@/lib/partner-portal";
import {
  ACCESS_STATUS_LABELS,
  PROFILE_FIELD_LABELS,
  SOCIAL_KEYS,
  SOCIAL_LABELS,
  formatBytes,
  type AccessStatus,
  type ProfileFields,
} from "@/lib/partner-portal-core";
import { formatDateTime } from "@/lib/format";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyList, FormCard, SectionIntro } from "@/components/admin-section";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import {
  approvePartnerDraft,
  invitePartnerUser,
  rejectPartnerDraft,
  revokePartnerAccess,
  reviewPartnerMaterial,
  type PortalAdminState,
} from "./actions";

const idle: PortalAdminState = { status: "idle" };

type AccessView = {
  id: string;
  email: string;
  status: AccessStatus;
  invited_at: string;
  last_seen_at: string | null;
  inviteUrl: string | null;
};

const STATUS_VARIANT: Record<AccessStatus, "success" | "secondary" | "warning" | "outline"> = {
  active: "success",
  invited: "warning",
  expired: "outline",
  revoked: "secondary",
};

function useAdminAction() {
  const [isPending, startTransition] = useTransition();
  const run = (fn: () => Promise<PortalAdminState>) =>
    startTransition(async () => {
      const res = await fn();
      if (res.status === "error") toast.error(res.message ?? "Coś poszło nie tak.");
      else if (res.message) toast.success(res.message);
    });
  return { isPending, run };
}

function CopyButton({ value, label = "Kopiuj link" }: { value: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      type="button"
      size="sm"
      variant="outline"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        } catch {
          toast.error("Nie udało się skopiować — zaznacz link ręcznie.");
        }
      }}
    >
      {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
      {copied ? "Skopiowano" : label}
    </Button>
  );
}

// ── Dostęp ─────────────────────────────────────────────────────────────────

export function AccessSection({
  eventId,
  partnerId,
  access,
  timezone,
}: {
  eventId: string;
  partnerId: string;
  access: AccessView[];
  timezone: string | null;
}) {
  const [formKey, setFormKey] = useState(0);
  const [state, formAction, isPending] = useActionState(
    async (prev: PortalAdminState, formData: FormData) => {
      const res = await invitePartnerUser(eventId, partnerId, prev, formData);
      if (res.status === "success") setFormKey((k) => k + 1);
      return res;
    },
    idle,
  );
  const current = access.filter((a) => a.status !== "revoked");
  const revoked = access.filter((a) => a.status === "revoked");

  return (
    <section className="flex flex-col gap-4">
      <h2 className="sr-only">Dostęp do panelu partnera</h2>
      <SectionIntro>
        Zaproś osobę z firmy partnera — dostanie e-mail z linkiem i zaloguje się bez hasła
        (jednorazowy link na swój adres). Partner widzi tylko swój panel.
      </SectionIntro>
      <FormCard title="Zaproś osobę od partnera">
        <form key={formKey} action={formAction} className="flex flex-col gap-2 sm:flex-row sm:items-end">
          <div className="flex flex-1 flex-col gap-2">
            <Label htmlFor="invite-email">E-mail osoby od partnera</Label>
            <Input id="invite-email" name="email" type="email" required placeholder="marketing@firma.pl" />
          </div>
          <Button type="submit" disabled={isPending}>
            <Mail aria-hidden="true" />
            {isPending ? "Wysyłanie…" : "Zaproś"}
          </Button>
        </form>
        {state.message && (
          <div
            className={cn(
              "flex flex-col gap-2 rounded-xl p-3 text-sm",
              state.status === "error" ? "bg-destructive/10 text-destructive" : "bg-emerald-50 text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-100",
            )}
          >
            <p>{state.message}</p>
            {state.inviteUrl && (
              <div className="flex flex-wrap items-center gap-2">
                <code className="break-all rounded-md bg-background px-2 py-1 text-xs text-foreground">{state.inviteUrl}</code>
                <CopyButton value={state.inviteUrl} />
              </div>
            )}
          </div>
        )}
      </FormCard>

      <div className="flex items-center gap-2">
        <h3 className="text-sm font-semibold">Osoby z dostępem</h3>
        <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground tabular-nums">{current.length}</span>
      </div>
      {current.length === 0 ? (
        <EmptyList icon={Users} title="Nikt jeszcze nie ma dostępu." text="Zaproś pierwszą osobę formularzem powyżej." />
      ) : (
        <ul className="flex flex-col gap-2">
          {current.map((a) => (
            <AccessRow key={a.id} eventId={eventId} partnerId={partnerId} access={a} timezone={timezone} />
          ))}
        </ul>
      )}
      {revoked.length > 0 && (
        <details className="rounded-xl bg-muted/40 px-3 py-2 text-sm">
          <summary className="cursor-pointer text-muted-foreground">Unieważnione ({revoked.length})</summary>
          <ul className="mt-2 flex flex-col gap-1 text-muted-foreground">
            {revoked.map((a) => (
              <li key={a.id} className="break-all line-through">{a.email}</li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

function AccessRow({
  eventId,
  partnerId,
  access,
  timezone,
}: {
  eventId: string;
  partnerId: string;
  access: AccessView;
  timezone: string | null;
}) {
  const { isPending, run } = useAdminAction();
  return (
    <li className="flex flex-col gap-3 rounded-2xl border bg-card p-3 shadow-xs sm:flex-row sm:items-center sm:px-4">
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <span
          aria-hidden="true"
          className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-sm font-semibold text-primary uppercase"
        >
          {access.email[0]}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium break-all">{access.email}</span>
            <Badge variant={STATUS_VARIANT[access.status]}>{ACCESS_STATUS_LABELS[access.status]}</Badge>
          </div>
          <p className="text-xs text-muted-foreground">
            Zaproszono {formatDateTime(access.invited_at, timezone)}
            {access.last_seen_at ? ` · ostatnio w panelu ${formatDateTime(access.last_seen_at, timezone)}` : ""}
          </p>
        </div>
      </div>
      <div className="flex flex-wrap gap-1 max-sm:pl-13">
        {access.inviteUrl && <CopyButton value={access.inviteUrl} label="Kopiuj link zaproszenia" />}
        <Button
          size="sm"
          variant="ghost"
          className="text-destructive hover:bg-destructive/10 hover:text-destructive"
          disabled={isPending}
          onClick={() => {
            if (window.confirm(`Unieważnić dostęp ${access.email}? Osoba natychmiast straci dostęp do panelu.`)) {
              run(() => revokePartnerAccess(eventId, partnerId, access.id));
            }
          }}
        >
          <UserX className="size-4" />
          Unieważnij
        </Button>
      </div>
    </li>
  );
}

// ── Zmiany profilu ─────────────────────────────────────────────────────────

function FieldValue({ field, profile }: { field: keyof ProfileFields; profile: ProfileFields }) {
  if (field === "logo_url") {
    return profile.logo_url ? (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={profile.logo_url} alt="" className="h-14 w-auto max-w-40 rounded border bg-white object-contain p-1" />
    ) : (
      <span className="text-muted-foreground">—</span>
    );
  }
  if (field === "social_links") {
    const entries = SOCIAL_KEYS.filter((k) => profile.social_links[k]);
    if (entries.length === 0) return <span className="text-muted-foreground">—</span>;
    return (
      <ul className="flex flex-col gap-0.5">
        {entries.map((k) => (
          <li key={k} className="break-all">
            {SOCIAL_LABELS[k]}: {profile.social_links[k]}
          </li>
        ))}
      </ul>
    );
  }
  const value = profile[field];
  return value ? (
    <span className="whitespace-pre-line break-words">{value}</span>
  ) : (
    <span className="text-muted-foreground">—</span>
  );
}

export function DraftSection({
  eventId,
  partnerId,
  published,
  draft,
  changed,
}: {
  eventId: string;
  partnerId: string;
  published: ProfileFields;
  draft: ProfileDraft | null;
  changed: (keyof ProfileFields)[];
}) {
  const { isPending, run } = useAdminAction();
  const [rejectState, rejectAction, rejecting] = useActionState(
    (prev: PortalAdminState, fd: FormData) => rejectPartnerDraft(eventId, partnerId, prev, fd),
    idle,
  );

  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-base font-semibold">Zmiany w wizytówce</h2>
        {draft?.status === "pending" && <Badge variant="warning">Do akceptacji</Badge>}
        {draft?.status === "rejected" && <Badge variant="secondary">Odrzucone — czeka na poprawki</Badge>}
      </div>
      <SectionIntro className="-mt-2">
        Zmiany partnera trafiają na stronę wydarzenia dopiero po Twojej akceptacji.
      </SectionIntro>
      {!draft ? (
        <EmptyList icon={Check} title="Brak zmian do przejrzenia." text="Gdy partner zaproponuje nową wersję wizytówki, zobaczysz ją tutaj obok obecnej." />
      ) : (
        <>
          {changed.length === 0 ? (
            <p className="rounded-xl bg-muted/40 p-3 text-sm text-muted-foreground">Zgłoszona wersja nie różni się od opublikowanej.</p>
          ) : (
            <ul className="flex flex-col gap-3">
              {changed.map((f) => (
                <li key={f} className="flex flex-col gap-2 rounded-2xl border bg-card p-3 text-sm shadow-xs sm:p-4">
                  <span className="font-semibold">{PROFILE_FIELD_LABELS[f]}</span>
                  <div className="grid items-stretch gap-2 sm:grid-cols-[1fr_auto_1fr]">
                    <div className="rounded-xl bg-muted/50 p-3">
                      <p className="mb-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">Teraz</p>
                      <FieldValue field={f} profile={published} />
                    </div>
                    <ArrowRight className="hidden size-4 self-center text-muted-foreground sm:block" aria-hidden="true" />
                    <div className="rounded-xl bg-amber-50 p-3 ring-1 ring-amber-200 dark:bg-amber-950/30 dark:ring-amber-900">
                      <p className="mb-1 text-xs font-medium uppercase tracking-wide text-amber-700 dark:text-amber-400">Proponowane</p>
                      <FieldValue field={f} profile={draft} />
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
          {draft.status === "rejected" && draft.review_note && (
            <p className="rounded-xl bg-muted/40 p-3 text-sm text-muted-foreground">Twoja uwaga: {draft.review_note}</p>
          )}
          {draft.status === "pending" && (
            <FormCard title="Decyzja" className="border-amber-300 dark:border-amber-900">
              <Button
                className="w-fit"
                disabled={isPending}
                onClick={() => run(() => approvePartnerDraft(eventId, partnerId, draft.submitted_at))}
              >
                <Check className="size-4" />
                Akceptuj i opublikuj
              </Button>
              <form action={rejectAction} className="flex flex-col gap-2 border-t pt-3">
                <input type="hidden" name="seen_submitted_at" value={draft.submitted_at} />
                <Label htmlFor="reject-note">Albo odrzuć z uwagą dla partnera</Label>
                <Textarea id="reject-note" name="note" rows={2} maxLength={1000} placeholder="Np. Prosimy o logo na przezroczystym tle." />
                <Button type="submit" variant="outline" className="w-fit" disabled={rejecting}>
                  <X className="size-4" />
                  Odrzuć
                </Button>
                {rejectState.message && (
                  <p className={cn("text-sm", rejectState.status === "error" ? "text-destructive" : "text-muted-foreground")}>
                    {rejectState.message}
                  </p>
                )}
              </form>
            </FormCard>
          )}
        </>
      )}
    </section>
  );
}

// ── Materiały ──────────────────────────────────────────────────────────────

const MATERIAL_STATUS = {
  pending: { label: "Do akceptacji", variant: "warning" },
  approved: { label: "Opublikowany", variant: "success" },
  rejected: { label: "Odrzucony", variant: "secondary" },
} as const;

export function MaterialsSection({
  eventId,
  partnerId,
  materials,
}: {
  eventId: string;
  partnerId: string;
  materials: PartnerMaterial[];
}) {
  return (
    <section className="flex flex-col gap-4">
      <h2 className="sr-only">Materiały do pobrania</h2>
      <SectionIntro>Pliki od partnera do pobrania na stronie wydarzenia. Uczestnicy widzą tylko materiały zaakceptowane przez Ciebie.</SectionIntro>
      {materials.length === 0 ? (
        <EmptyList icon={FileText} title="Partner nie dodał materiałów." />
      ) : (
        <ul className="flex flex-col gap-2">
          {materials.map((m) => (
            <MaterialRow key={m.id} eventId={eventId} partnerId={partnerId} material={m} />
          ))}
        </ul>
      )}
    </section>
  );
}

function MaterialRow({ eventId, partnerId, material }: { eventId: string; partnerId: string; material: PartnerMaterial }) {
  const { isPending, run } = useAdminAction();
  const s = MATERIAL_STATUS[material.status];
  return (
    <li
      className={cn(
        "flex flex-col gap-3 rounded-2xl border bg-card p-3 shadow-xs sm:flex-row sm:items-center sm:px-4",
        material.status === "pending" && "border-amber-300 dark:border-amber-900",
      )}
    >
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
          <FileText className="size-5" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-medium">{material.title}</p>
            <Badge variant={s.variant}>{s.label}</Badge>
          </div>
          <p className="text-xs text-muted-foreground break-all">
            {material.file_name} · {formatBytes(material.size_bytes)}
          </p>
        </div>
      </div>
      <div className="flex flex-wrap gap-1 max-sm:pl-13">
        <Button size="sm" variant="outline" asChild>
          <a href={`/admin/events/${eventId}/partners/${partnerId}/materials/${material.id}`} target="_blank" rel="noopener noreferrer">
            <ExternalLink className="size-4" />
            Podgląd
          </a>
        </Button>
        {material.status !== "approved" && (
          <Button size="sm" disabled={isPending} onClick={() => run(() => reviewPartnerMaterial(eventId, partnerId, material.id, "approved"))}>
            <Check className="size-4" />
            Akceptuj
          </Button>
        )}
        {material.status !== "rejected" && (
          <Button size="sm" variant="ghost" disabled={isPending} onClick={() => run(() => reviewPartnerMaterial(eventId, partnerId, material.id, "rejected"))}>
            {material.status === "approved" ? "Wycofaj" : "Odrzuć"}
          </Button>
        )}
      </div>
    </li>
  );
}

// ── Kontakt ────────────────────────────────────────────────────────────────

export function ContactSection({ contact }: { contact: PartnerContact | null }) {
  const rows = [
    { label: "Osoba", value: contact?.contact_name, icon: UserRound, href: null },
    { label: "E-mail", value: contact?.contact_email, icon: Mail, href: contact?.contact_email ? `mailto:${contact.contact_email}` : null },
    { label: "Telefon", value: contact?.contact_phone, icon: Phone, href: contact?.contact_phone ? `tel:${contact.contact_phone.replace(/\s+/g, "")}` : null },
  ].filter((r) => r.value);
  return (
    <section className="flex flex-col gap-4">
      <h2 className="sr-only">Osoba kontaktowa (wewnętrznie)</h2>
      <SectionIntro>Osoba kontaktowa do spraw organizacyjnych. Uzupełnia ją partner w swoim panelu; uczestnicy jej nie widzą.</SectionIntro>
      {rows.length === 0 ? (
        <EmptyList icon={UserRound} title="Brak danych kontaktowych." />
      ) : (
        <dl className="grid gap-2 sm:grid-cols-3">
          {rows.map(({ label, value, icon: Icon, href }) => (
            <div key={label} className="flex min-w-0 items-center gap-3 rounded-2xl border bg-card p-3 shadow-xs">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <Icon className="size-5" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <dt className="text-xs text-muted-foreground">{label}</dt>
                <dd className="break-all text-sm font-medium">
                  {href ? (
                    <a href={href} className="text-primary hover:underline">{value}</a>
                  ) : (
                    value
                  )}
                </dd>
              </div>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}

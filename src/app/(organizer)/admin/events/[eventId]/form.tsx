"use client";

import { useActionState, useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { CheckCircle2, Info, PencilLine, Radio, Rocket, Archive, Settings, ImageIcon } from "lucide-react";
import { FormCard, SectionIntro } from "@/components/admin-section";
import { toast } from "sonner";
import {
  updateEvent,
  publishEvent,
  startEvent,
  completeEvent,
  uploadEventLogo,
  unpublishEvent,
  softDeleteEvent,
  type EventFormState,
  type EventDangerState,
} from "./actions";
import type { Event } from "@/lib/events";
import { toDateTimeLocalValue } from "@/lib/format";
import { validateImageFile, ORGANIZER_IMAGE_MAX_BYTES } from "@/lib/upload-validation";
import { EVENT_TYPE_OPTIONS, NO_EVENT_TYPE_VALUE } from "@/lib/event-options";
import { slugify } from "@/lib/slug";
import { EventAddressField } from "@/components/event-address-field";
import { BadgeBgUpload } from "./badges/badge-bg-upload";
import { UpgradeNotice } from "@/components/upgrade-notice";
import { TIMEZONES } from "@/lib/timezones";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FileInput } from "@/components/ui/file-input";
import { DateTimePicker } from "@/components/ui/datetime-picker";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { cn } from "@/lib/utils";
import { PageShell } from "@/components/page-shell";
import { TabbedSections } from "@/components/tabbed-sections";
import {
  BRAND_PRIMARY,
  MIN_TEXT_CONTRAST,
  contrastOnWhite,
  hasCustomEventColor,
  suggestReadableColor,
} from "@/lib/event-theme";
import { SETTINGS_DEFAULT_TAB, SETTINGS_TABS, type SettingsTabKey } from "@/lib/organizer-tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

const STATUS_LABELS: Record<Event["status"], string> = {
  draft: "Szkic",
  published: "Opublikowany",
  live: "Na żywo",
  completed: "Zakończony",
  archived: "Zarchiwizowany",
};

const STATUS_HINTS: Record<Event["status"], string> = {
  draft: "Strona jest jeszcze niewidoczna dla uczestników. Opublikuj ją, gdy będzie gotowa.",
  published: "Strona jest publiczna. W dniu wydarzenia rozpocznij je — uczestnicy zobaczą sekcję na żywo.",
  live: "Wydarzenie trwa — uczestnicy widzą sekcję na żywo.",
  completed: "Wydarzenie zakończone. Uczestnicy zachowują dostęp do swoich danych.",
  archived: "Wydarzenie jest zarchiwizowane.",
};

const STATUS_LOOK: Record<Event["status"], { icon: typeof Rocket; tile: string; dot: string }> = {
  draft: { icon: PencilLine, tile: "bg-muted text-muted-foreground", dot: "bg-muted-foreground/60" },
  published: { icon: Rocket, tile: "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300", dot: "bg-emerald-500" },
  live: { icon: Radio, tile: "bg-rose-50 text-rose-600 dark:bg-rose-950/30 dark:text-rose-300", dot: "bg-rose-500 animate-pulse" },
  completed: { icon: CheckCircle2, tile: "bg-muted text-muted-foreground", dot: "bg-muted-foreground/60" },
  archived: { icon: Archive, tile: "bg-muted text-muted-foreground", dot: "bg-muted-foreground/60" },
};

const initialState: EventFormState = { status: "idle" };

const GENERAL_FORM_ID = "event-general-form";

export function EventEditForm({
  event,
  attendeeCount,
  paidOrderCount,
  subdomainStatus,
  summary,
  overview,
  checklist,
  publishMissing = [],
  generalExtra,
  badgesLockedMessage = null,
  initialTab = SETTINGS_DEFAULT_TAB,
}: {
  event: Event;
  attendeeCount: number;
  paidOrderCount: number;
  subdomainStatus?: React.ReactNode;
  summary?: React.ReactNode;
  /** Kafelki z liczbami wydarzenia nad checklistą. */
  overview?: React.ReactNode;
  /** Checklista startowa — nad resztą treści strony wydarzenia. */
  checklist?: React.ReactNode;
  /** Wymagane kroki checklisty, których brakuje przed publikacją (tytuły) — ostrzeżenie w oknie. */
  publishMissing?: { title: string; href: string }[];
  /** Dodatek na końcu zakładki „Ogólne” (np. przywrócenie checklisty). */
  generalExtra?: React.ReactNode;
  /** Komunikat „dostępne w planie X", gdy identyfikatory są spoza planu. */
  badgesLockedMessage?: string | null;
  /** Zakładka z `?tab=` (resolveTabKey na serwerze). */
  initialTab?: SettingsTabKey;
}) {
  const updateEventForEvent = updateEvent.bind(null, event.id);
  const uploadLogoForEvent = uploadEventLogo.bind(null, event.id);

  const [state, formAction, isPending] = useActionState(
    updateEventForEvent,
    initialState,
  );
  const [logoState, logoFormAction, isLogoPending] = useActionState(
    uploadLogoForEvent,
    initialState,
  );
  const [logoClientError, setLogoClientError] = useState<string | null>(null);
  // Formularz „Ogólne" ma dwa przyciski zapisu (Ogólne + kolor w Branding) — komunikat pokazujemy przy tym, który kliknięto.
  const [lastSubmit, setLastSubmit] = useState<"general" | "branding">("general");

  function handleLogoSubmit(event: React.FormEvent<HTMLFormElement>) {
    const input = event.currentTarget.elements.namedItem(
      "logo",
    ) as HTMLInputElement | null;
    const file = input?.files?.[0];
    if (!file) return;
    const error = validateImageFile(file, ORGANIZER_IMAGE_MAX_BYTES);
    if (error) {
      event.preventDefault();
      setLogoClientError(error);
    } else {
      setLogoClientError(null);
    }
  }

  const [name, setName] = useState(event.name);
  const [slug, setSlug] = useState(event.slug);
  const [slugTouched, setSlugTouched] = useState(true);
  const [timezone, setTimezone] = useState(event.timezone ?? "Europe/Warsaw");
  const [startsAt, setStartsAt] = useState(
    toDateTimeLocalValue(event.starts_at, event.timezone),
  );
  const [endsAt, setEndsAt] = useState(
    toDateTimeLocalValue(event.ends_at, event.timezone),
  );
  const [eventType, setEventType] = useState(
    event.event_type ?? NO_EVENT_TYPE_VALUE,
  );
  const [roomNamesText, setRoomNamesText] = useState(
    (event.room_names ?? []).join("\n"),
  );
  const [interestOptionsText, setInterestOptionsText] = useState(
    (event.interest_options ?? []).join("\n"),
  );
  const [requiresApproval, setRequiresApproval] = useState(
    event.requires_approval,
  );
  const [registrationOpen, setRegistrationOpen] = useState(
    event.registration_open,
  );
  const [gamificationEnabled, setGamificationEnabled] = useState(
    event.gamification_enabled,
  );

  const [isPublishOpen, setIsPublishOpen] = useState(false);
  const [isPublishing, startPublishTransition] = useTransition();
  const [publishError, setPublishError] = useState<string | null>(null);

  function handlePublish() {
    setPublishError(null);
    startPublishTransition(async () => {
      try {
        await publishEvent(event.id);
        setIsPublishOpen(false);
        toast.success("Wydarzenie opublikowane", {
          action: {
            label: "Zobacz stronę",
            onClick: () => window.open(`/e/${event.slug}?preview=1`, "_blank"),
          },
        });
      } catch (err) {
        setPublishError(
          err instanceof Error
            ? err.message
            : "Nie udało się opublikować eventu.",
        );
      }
    });
  }

  const [isStartOpen, setIsStartOpen] = useState(false);
  const [isStarting, startStartTransition] = useTransition();
  const [startError, setStartError] = useState<string | null>(null);

  function handleStart() {
    setStartError(null);
    startStartTransition(async () => {
      try {
        await startEvent(event.id);
        setIsStartOpen(false);
        toast.success("Wydarzenie rozpoczęte – uczestnicy widzą sekcję na żywo", {
          action: {
            label: "Zobacz stronę",
            onClick: () => window.open(`/e/${event.slug}?preview=1`, "_blank"),
          },
        });
      } catch (err) {
        setStartError(
          err instanceof Error
            ? err.message
            : "Nie udało się rozpocząć wydarzenia.",
        );
      }
    });
  }

  const [isCompleteOpen, setIsCompleteOpen] = useState(false);
  const [isCompleting, startCompleteTransition] = useTransition();
  const [completeError, setCompleteError] = useState<string | null>(null);

  function handleComplete() {
    setCompleteError(null);
    startCompleteTransition(async () => {
      try {
        await completeEvent(event.id);
        setIsCompleteOpen(false);
        toast.success("Wydarzenie zakończone");
      } catch (err) {
        setCompleteError(
          err instanceof Error
            ? err.message
            : "Nie udało się zakończyć wydarzenia.",
        );
      }
    });
  }

  const [isUnpublishOpen, setIsUnpublishOpen] = useState(false);
  const [isUnpublishing, startUnpublishTransition] = useTransition();
  const [unpublishError, setUnpublishError] = useState<string | null>(null);

  function handleUnpublish() {
    setUnpublishError(null);
    startUnpublishTransition(async () => {
      const result = await unpublishEvent(event.id);
      if (result.status === "error") {
        setUnpublishError(result.message ?? "Nie udało się cofnąć publikacji.");
        return;
      }
      setIsUnpublishOpen(false);
      toast.success("Publikacja cofnięta — wydarzenie jest teraz szkicem.");
    });
  }

  const [isDeleteOpen, setIsDeleteOpen] = useState(false);
  const [deleteConfirmName, setDeleteConfirmName] = useState("");
  const [isDeleting, startDeleteTransition] = useTransition();
  const [deleteState, setDeleteState] = useState<EventDangerState>({ status: "idle" });

  function handleDelete() {
    setDeleteState({ status: "idle" });
    startDeleteTransition(async () => {
      const result = await softDeleteEvent(event.id, deleteConfirmName);
      if (result.status === "error") {
        setDeleteState(result);
        return;
      }
      // softDeleteEvent redirects on success — nothing to do here.
    });
  }

  function handleNameChange(value: string) {
    setName(value);
    if (!slugTouched) {
      setSlug(slugify(value));
    }
  }

  // Wartość już uporządkowana przez pole adresu (sanitizeSlugInput / slugify przy opuszczeniu pola).
  function handleSlugChange(value: string) {
    setSlugTouched(true);
    setSlug(value);
  }

  // Strona wydarzenia jest (lub była) publiczna — zmiana adresu psuje dotychczasowe linki i QR.
  const addressPublished = event.status !== "draft";

  function confirmAddressChange(e: React.FormEvent<HTMLFormElement>) {
    if (!addressPublished || slugify(slug) === event.slug) return;
    const ok = window.confirm(
      "Stare linki i kody QR będą przekierowywać na nowy adres, a dawnego adresu nie zajmie inne wydarzenie. Zapisać nowy adres?",
    );
    if (!ok) e.preventDefault();
  }

  return (
    <PageShell icon={Settings} title="Ustawienia wydarzenia">
      {overview}
      {checklist}
      {summary}

      {/* Wszystkie zakładki zamontowane (TabbedSections) — kolor w „Branding” należy do formularza
          „Ogólne” (atrybut form) i musi się wysyłać także, gdy aktywna jest inna zakładka. */}
      <TabbedSections
        idPrefix="settings"
        ariaLabel="Sekcje ustawień"
        tabs={[...SETTINGS_TABS]}
        defaultTab={SETTINGS_DEFAULT_TAB}
        initialTab={initialTab}
        panels={{
          ogolne: (
        <SettingsSection
          id="ogolne"
          title="Ogólne"
          description="Podstawowe informacje o wydarzeniu, status publikacji i adres strony."
        >
          <div className="flex flex-col gap-3 rounded-2xl border bg-card p-4 shadow-xs sm:p-5">
            <div className="flex flex-wrap items-center gap-3">
              <StatusTile status={event.status} />
              <div className="min-w-0 flex-1 basis-56">
                <p className="flex items-center gap-2 text-sm">
                  <span className="text-muted-foreground">Status:</span>
                  <span className="inline-flex items-center gap-1.5 font-semibold">
                    <span className={cn("size-2 rounded-full", STATUS_LOOK[event.status].dot)} aria-hidden="true" />
                    {STATUS_LABELS[event.status]}
                  </span>
                </p>
                <p className="mt-0.5 text-xs text-muted-foreground">{STATUS_HINTS[event.status]}</p>
              </div>
              {event.status === "draft" ? (
                <AlertDialog
                  open={isPublishOpen}
                  onOpenChange={(open) => {
                    if (isPublishing) return;
                    setIsPublishOpen(open);
                  }}
                >
                  <AlertDialogTrigger asChild>
                    <Button>Opublikuj event</Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>Opublikować event?</AlertDialogTitle>
                      <AlertDialogDescription>
                        Event stanie się widoczny publicznie. Możesz cofnąć
                        publikację w dowolnym momencie z tego panelu.
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    {publishMissing.length > 0 && (
                      <div
                        role="note"
                        className="flex flex-col gap-2 rounded-md border border-amber-400 bg-amber-50 p-3 text-sm dark:bg-amber-950/30"
                      >
                        <p className="font-medium">
                          Strona nie jest jeszcze gotowa. Brakuje:
                        </p>
                        <ul className="list-disc pl-5">
                          {publishMissing.map((step) => (
                            <li key={step.href}>
                              <Link
                                href={step.href}
                                className="underline"
                                onClick={() => setIsPublishOpen(false)}
                              >
                                {step.title}
                              </Link>
                            </li>
                          ))}
                        </ul>
                        <p className="text-muted-foreground">
                          Możesz opublikować mimo to i uzupełnić resztę później.
                        </p>
                      </div>
                    )}
                    {publishError && (
                      <p className="text-sm text-destructive">{publishError}</p>
                    )}
                    <AlertDialogFooter>
                      <AlertDialogCancel disabled={isPublishing}>
                        Anuluj
                      </AlertDialogCancel>
                      <Button onClick={handlePublish} disabled={isPublishing}>
                        {isPublishing
                          ? "Publikowanie..."
                          : publishMissing.length > 0
                            ? "Opublikuj mimo to"
                            : "Opublikuj"}
                      </Button>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              ) : event.status === "published" ? (
                <AlertDialog
                  open={isStartOpen}
                  onOpenChange={(open) => {
                    if (isStarting) return;
                    setIsStartOpen(open);
                  }}
                >
                  <AlertDialogTrigger asChild>
                    <Button>Rozpocznij wydarzenie</Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>Rozpocząć wydarzenie?</AlertDialogTitle>
                      <AlertDialogDescription>
                        Czy na pewno chcesz rozpocząć wydarzenie? Uczestnicy zobaczą
                        sekcję na żywo.
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    {startError && (
                      <p className="text-sm text-destructive">{startError}</p>
                    )}
                    <AlertDialogFooter>
                      <AlertDialogCancel disabled={isStarting}>
                        Anuluj
                      </AlertDialogCancel>
                      <Button onClick={handleStart} disabled={isStarting}>
                        {isStarting ? "Rozpoczynanie..." : "Rozpocznij"}
                      </Button>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              ) : event.status === "live" ? (
                <AlertDialog
                  open={isCompleteOpen}
                  onOpenChange={(open) => {
                    if (isCompleting) return;
                    setIsCompleteOpen(open);
                  }}
                >
                  <AlertDialogTrigger asChild>
                    <Button>Zakończ wydarzenie</Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>Zakończyć wydarzenie?</AlertDialogTitle>
                      <AlertDialogDescription>
                        Czy na pewno chcesz zakończyć wydarzenie? Sekcja na żywo
                        zniknie, uczestnicy zachowają dostęp do swoich danych.
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    {completeError && (
                      <p className="text-sm text-destructive">{completeError}</p>
                    )}
                    <AlertDialogFooter>
                      <AlertDialogCancel disabled={isCompleting}>
                        Anuluj
                      </AlertDialogCancel>
                      <Button onClick={handleComplete} disabled={isCompleting}>
                        {isCompleting ? "Kończenie..." : "Zakończ"}
                      </Button>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              ) : null}
            </div>
            <div className="flex flex-col gap-2 border-t pt-3 empty:hidden">
              {subdomainStatus}
              {generalExtra}
            </div>
          </div>

          <form
            id={GENERAL_FORM_ID}
            action={formAction}
            onSubmit={confirmAddressChange}
            className="flex flex-col gap-4"
          >
            <FormCard title="Podstawowe informacje">
              <div className="flex flex-col gap-2">
                <Label htmlFor="name">Nazwa wydarzenia</Label>
                <Input
                  id="name"
                  name="name"
                  value={name}
                  onChange={(e) => handleNameChange(e.target.value)}
                  required
                />
              </div>
              <EventAddressField
                value={slug}
                onChange={handleSlugChange}
                eventId={event.id}
                originalSlug={event.slug}
                published={addressPublished}
              />
            </FormCard>

            <FormCard title="Termin i miejsce">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="flex flex-col gap-2">
                  <Label htmlFor="starts_at">Początek</Label>
                  <DateTimePicker
                    id="starts_at"
                    name="starts_at"
                    value={startsAt}
                    onChange={setStartsAt}
                  />
                </div>
                <div className="flex flex-col gap-2">
                  <Label htmlFor="ends_at">Koniec</Label>
                  <DateTimePicker
                    id="ends_at"
                    name="ends_at"
                    value={endsAt}
                    onChange={setEndsAt}
                  />
                </div>
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="timezone">Strefa czasowa</Label>
                <input type="hidden" name="timezone" value={timezone} />
                <Select value={timezone} onValueChange={setTimezone}>
                  <SelectTrigger id="timezone" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {TIMEZONES.map((tz) => (
                      <SelectItem key={tz} value={tz}>
                        {tz}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="location">Lokalizacja (opcjonalnie)</Label>
                <Input
                  id="location"
                  name="location"
                  defaultValue={event.location ?? ""}
                />
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="event_type">Typ wydarzenia (opcjonalnie)</Label>
                <input
                  type="hidden"
                  name="event_type"
                  value={eventType === NO_EVENT_TYPE_VALUE ? "" : eventType}
                />
                <Select value={eventType} onValueChange={setEventType}>
                  <SelectTrigger id="event_type" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NO_EVENT_TYPE_VALUE}>Nie wybrano</SelectItem>
                    {EVENT_TYPE_OPTIONS.map((type) => (
                      <SelectItem key={type} value={type}>
                        {type}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="room_names">Sale (opcjonalnie)</Label>
                <Textarea
                  id="room_names"
                  name="room_names"
                  value={roomNamesText}
                  onChange={(e) => setRoomNamesText(e.target.value)}
                  placeholder={"Sala A\nSala B\nSala konferencyjna"}
                />
                <p className="text-xs text-muted-foreground">
                  Jedna nazwa sali w linii – przyda się przy planowaniu agendy.
                </p>
              </div>
            </FormCard>

            <FormCard title="Rejestracja">
              <div className="flex items-start gap-3 rounded-xl bg-muted/40 p-3">
                <FormCheckbox
                  id="registration_open"
                  name="registration_open"
                  checked={registrationOpen}
                  onCheckedChange={setRegistrationOpen}
                  className="mt-1"
                />
                <div className="flex flex-col gap-1">
                  <Label htmlFor="registration_open" className="font-normal">
                    Rejestracja otwarta
                  </Label>
                  <p className="text-xs text-muted-foreground">
                    Po wyłączeniu strona wydarzenia dalej jest widoczna, ale nowe
                    osoby nie mogą się zapisać ani kupić biletu. Zarejestrowani
                    uczestnicy zachowują dostęp.
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3 rounded-xl bg-muted/40 p-3">
                <FormCheckbox
                  id="requires_approval"
                  name="requires_approval"
                  checked={requiresApproval}
                  onCheckedChange={setRequiresApproval}
                  className="mt-1"
                />
                <div className="flex flex-col gap-1">
                  <Label htmlFor="requires_approval" className="font-normal">
                    Wymagaj zatwierdzenia rejestracji
                  </Label>
                  <p className="text-xs text-muted-foreground">
                    Każda rejestracja będzie wymagać Twojej akceptacji, zanim
                    uczestnik otrzyma dostęp i QR kod. Przydatne np. dla eventów
                    z ograniczeniem dostępu dla konkurencji.
                  </p>
                </div>
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="interest_options">
                  Zainteresowania uczestników (opcjonalnie)
                </Label>
                <Textarea
                  id="interest_options"
                  name="interest_options"
                  value={interestOptionsText}
                  onChange={(e) => setInterestOptionsText(e.target.value)}
                  placeholder={"AI\nSaaS\nMarketing"}
                />
                <p className="text-xs text-muted-foreground">
                  Lista zainteresowań, które uczestnicy mogą wybrać przy
                  rejestracji. Pozostaw pustą, aby użyć domyślnej listy.
                </p>
              </div>
            </FormCard>

            <FormCard title="Grywalizacja">
              <div className="flex items-start gap-3 rounded-xl bg-muted/40 p-3">
                <FormCheckbox
                  id="gamification_enabled"
                  name="gamification_enabled"
                  checked={gamificationEnabled}
                  onCheckedChange={setGamificationEnabled}
                  className="mt-1"
                />
                <div className="flex flex-col gap-1">
                  <Label htmlFor="gamification_enabled" className="font-normal">
                    Grywalizacja włączona
                  </Label>
                  <p className="text-xs text-muted-foreground">
                    Zadania przy stoiskach, punkty i loteria. Gdy wyłączona,
                    uczestnicy nie widzą żadnych elementów grywalizacji.
                  </p>
                </div>
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="lottery_points_per_ticket">
                  Punkty na 1 los loterii (opcjonalnie)
                </Label>
                <Input
                  id="lottery_points_per_ticket"
                  name="lottery_points_per_ticket"
                  type="number"
                  min={1}
                  step={1}
                  defaultValue={event.lottery_points_per_ticket ?? ""}
                  className="w-40"
                />
                <p className="text-xs text-muted-foreground">
                  Ile punktów odpowiada jednemu losowi. Pozostaw puste, aby
                  wyłączyć loterię.
                </p>
              </div>
            </FormCard>

            <div className="sticky bottom-3 z-10 flex flex-wrap items-center justify-end gap-3 rounded-2xl border bg-card/95 p-3 shadow-lg backdrop-blur supports-[backdrop-filter]:bg-card/80">
              <div className="mr-auto min-w-0 text-sm">
                {lastSubmit === "general" && <FormStateMessage state={state} />}
              </div>
              <Button
                type="submit"
                disabled={isPending}
                onClick={() => setLastSubmit("general")}
                className="max-sm:w-full"
              >
                {isPending && lastSubmit === "general"
                  ? "Zapisywanie..."
                  : "Zapisz zmiany"}
              </Button>
            </div>
          </form>
        </SettingsSection>
          ),
          "branding": (
        <SettingsSection
          id="branding"
          title="Branding"
          description="Logo i kolor akcentu widoczne na stronie wydarzenia i identyfikatorach."
        >
          <FormCard title="Logo wydarzenia">
            <form
              action={logoFormAction}
              onSubmit={handleLogoSubmit}
              className="flex flex-col gap-4 sm:flex-row sm:items-start"
            >
              <div className="flex size-24 shrink-0 items-center justify-center overflow-hidden rounded-2xl border bg-[repeating-conic-gradient(var(--muted)_0%_25%,transparent_0%_50%)] bg-[length:16px_16px]">
                {event.logo_url ? (
                  // eslint-disable-next-line @next/next/no-img-element -- logo z publicznego bucketu
                  <img src={event.logo_url} alt={`Logo ${event.name}`} className="size-full object-contain p-2" />
                ) : (
                  <ImageIcon className="size-8 text-muted-foreground/60" aria-hidden="true" />
                )}
              </div>
              <div className="flex min-w-0 flex-1 flex-col gap-3">
                <div className="flex flex-col gap-2">
                  <Label htmlFor="logo">Plik logo</Label>
                  <FileInput id="logo" name="logo" accept="image/jpeg,image/png,image/webp" />
                  <p className="text-xs text-muted-foreground">
                    Najlepiej PNG z przezroczystym tłem, w poziomie lub kwadrat. Widoczne w nagłówku strony i na identyfikatorach.
                  </p>
                </div>
                {logoClientError && <p className="text-sm text-destructive">{logoClientError}</p>}
                <FormStateMessage state={logoState} />
                <Button type="submit" disabled={isLogoPending} variant="outline" className="self-start">
                  {isLogoPending ? "Wgrywanie..." : event.logo_url ? "Wgraj nowe logo" : "Wgraj logo"}
                </Button>
              </div>
            </form>
          </FormCard>

          {/* Pole koloru należy do formularza „Ogólne" (atrybut form) — zapis tą samą akcją co dotąd. */}
          <FormCard title="Kolor akcentu">
            <p className="-mt-1 text-xs text-muted-foreground">
              Kolor przycisków i wyróżnień na stronie wydarzenia. Domyślny fioletowy oznacza kolory Eventro.
              Zapis koloru zapisuje też niezapisane zmiany z zakładki Ogólne.
            </p>
            <div className="flex flex-col gap-2">
              <Label htmlFor="primary_color" className="sr-only">Kolor akcentu</Label>
              <AccentColorField
                formId={GENERAL_FORM_ID}
                eventName={event.name}
                savedColor={
                  hasCustomEventColor(event.primary_color)
                    ? event.primary_color!
                    : BRAND_PRIMARY
                }
              />
            </div>
            {lastSubmit === "branding" && <FormStateMessage state={state} />}
            <Button
              type="submit"
              form={GENERAL_FORM_ID}
              variant="outline"
              disabled={isPending}
              onClick={() => setLastSubmit("branding")}
              className="self-start"
            >
              {isPending && lastSubmit === "branding"
                ? "Zapisywanie..."
                : "Zapisz kolor"}
            </Button>
          </FormCard>
        </SettingsSection>
          ),
          "identyfikatory": (
        <SettingsSection
          id="identyfikatory"
          title="Identyfikatory"
          description="Wygląd identyfikatorów PDF drukowanych dla uczestników."
        >
          {badgesLockedMessage ? (
            <UpgradeNotice message={badgesLockedMessage} />
          ) : (
            <BadgeBgUpload eventId={event.id} badgeBgUrl={event.badge_bg_url ?? null} />
          )}
          <p className="flex items-start gap-3 rounded-2xl border border-dashed bg-card p-4 text-sm text-muted-foreground">
            <Info className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
            <span>
              Generowanie identyfikatorów (PDF) znajdziesz w zakładce{" "}
              <Link
                href={`/admin/events/${event.id}/attendees`}
                className="font-medium text-foreground underline underline-offset-4"
              >
                Uczestnicy
              </Link>
              .
            </span>
          </p>
        </SettingsSection>
          ),
          "strefa-niebezpieczna": (
        <SettingsSection
          id="strefa-niebezpieczna"
          title="Strefa niebezpieczna"
          description="Operacje wpływające na dostępność lub istnienie wydarzenia. Działaj ostrożnie."
          danger
        >
          {(event.status === "published" || event.status === "live") && (
            <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border bg-card p-4 shadow-xs">
              <div className="min-w-0 flex-1 basis-56">
                <p className="font-medium text-sm">Cofnij publikację</p>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Ukryje stronę publiczną i zdejmie subdomenę. Dane zostaną.
                </p>
              </div>
              <AlertDialog
                open={isUnpublishOpen}
                onOpenChange={(open) => {
                  if (isUnpublishing) return;
                  setIsUnpublishOpen(open);
                }}
              >
                <AlertDialogTrigger asChild>
                  <Button variant="outline">Cofnij publikację</Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>Cofnąć publikację?</AlertDialogTitle>
                    <AlertDialogDescription>
                      {attendeeCount > 0
                        ? `Ten event ma ${attendeeCount} zarejestrowanych uczestnik${attendeeCount === 1 ? "a" : "ów"}. `
                        : ""}
                      Cofnięcie publikacji ukryje stronę publiczną i zdejmie
                      subdomenę. Dane zostaną — możesz ponownie opublikować
                      wydarzenie później.
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  {unpublishError && (
                    <p className="text-sm text-destructive">{unpublishError}</p>
                  )}
                  <AlertDialogFooter>
                    <AlertDialogCancel disabled={isUnpublishing}>
                      Anuluj
                    </AlertDialogCancel>
                    <Button
                      variant="destructive"
                      onClick={handleUnpublish}
                      disabled={isUnpublishing}
                    >
                      {isUnpublishing ? "Cofanie..." : "Cofnij publikację"}
                    </Button>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            </div>
          )}
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-destructive/40 bg-destructive/5 p-4">
            <div className="min-w-0 flex-1 basis-56">
              <p className="font-medium text-sm text-destructive">Usuń wydarzenie</p>
              <p className="text-xs text-muted-foreground mt-0.5">
                {paidOrderCount > 0
                  ? `Zablokowane — event ma ${paidOrderCount} opłacone zamówienie(a).`
                  : attendeeCount > 0
                  ? `Trwale usunie dane ${attendeeCount} uczestnik${attendeeCount === 1 ? "a" : "ów"} i wszystkie powiązane rekordy.`
                  : "Trwale usunie to wydarzenie i wszystkie powiązane dane."}
              </p>
            </div>
            <Dialog
              open={isDeleteOpen}
              onOpenChange={(open) => {
                if (isDeleting) return;
                if (!open) setDeleteConfirmName("");
                setDeleteState({ status: "idle" });
                setIsDeleteOpen(open);
              }}
            >
              <DialogTrigger asChild>
                <Button
                  variant="destructive"
                  disabled={paidOrderCount > 0}
                  title={
                    paidOrderCount > 0
                      ? "Nie można usunąć eventu z opłaconymi zamówieniami"
                      : undefined
                  }
                >
                  Usuń wydarzenie
                </Button>
              </DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>Usunąć wydarzenie?</DialogTitle>
                  <DialogDescription>
                    To działanie jest nieodwracalne. Wydarzenie zniknie z listy
                    i strona publiczna przestanie być dostępna.
                    {attendeeCount > 0 && (
                      <> Usunie dane {attendeeCount} uczestnik{attendeeCount === 1 ? "a" : "ów"}, ich bilety, punkty i wszystkie powiązane rekordy.</>
                    )}
                  </DialogDescription>
                </DialogHeader>
                <div className="flex flex-col gap-2 py-2">
                  <Label htmlFor="delete-confirm">
                    Wpisz dokładną nazwę wydarzenia, aby potwierdzić:
                    <span className="ml-1 font-semibold">{event.name}</span>
                  </Label>
                  <Input
                    id="delete-confirm"
                    value={deleteConfirmName}
                    onChange={(e) => setDeleteConfirmName(e.target.value)}
                    placeholder={event.name}
                    autoComplete="off"
                  />
                </div>
                {deleteState.status === "error" && (
                  <p className="text-sm text-destructive">{deleteState.message}</p>
                )}
                <DialogFooter>
                  <Button
                    variant="outline"
                    onClick={() => setIsDeleteOpen(false)}
                    disabled={isDeleting}
                  >
                    Anuluj
                  </Button>
                  <Button
                    variant="destructive"
                    onClick={handleDelete}
                    disabled={isDeleting || deleteConfirmName.trim() !== event.name}
                  >
                    {isDeleting ? "Usuwanie..." : "Usuń trwale"}
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
          </div>
        </SettingsSection>
          ),
        }}
      />
    </PageShell>
  );
}

/**
 * Checkbox formularza „Ogólne”. React 19 po akcji formularza woła form.reset(), a Radix
 * Checkbox na reset przywraca stan z chwili montowania (i woła onCheckedChange). Kolejny zapis,
 * np. „Zapisz kolor”, wysłałby wtedy starą wartość. Dlatego stan zmienia tylko kliknięcie
 * (spacja i klik w etykietę też wywołują click), a wartość wysyła ukryte pole sterowane stanem.
 */
function FormCheckbox({
  id,
  name,
  checked,
  onCheckedChange,
  className,
}: {
  id: string;
  name: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  className?: string;
}) {
  return (
    <>
      <Checkbox
        id={id}
        checked={checked}
        onClick={() => onCheckedChange(!checked)}
        className={className}
      />
      <input type="hidden" name={name} value={checked ? "on" : ""} />
    </>
  );
}

/**
 * Pole koloru akcentu z ostrzeżeniem, gdy tekst w tym kolorze byłby słabo czytelny na białym tle.
 * Pole jest niekontrolowane (należy do formularza „Ogólne” przez atrybut form, który React po
 * zapisie resetuje do zapisanej wartości), a stan służy tylko do podpowiedzi.
 */
function AccentColorField({ formId, savedColor, eventName }: { formId: string; savedColor: string; eventName: string }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [color, setColor] = useState(savedColor.toLowerCase());
  const [prevSaved, setPrevSaved] = useState(savedColor);
  if (prevSaved !== savedColor) {
    // Zapis z serwera (lub reset formularza) — podpowiedź liczymy od zapisanej wartości.
    setPrevSaved(savedColor);
    setColor(savedColor.toLowerCase());
  }

  const suggestion = suggestReadableColor(color);
  const ratio = contrastOnWhite(color);

  // Reset formularza po zapisie (React 19) przywraca w polu wartość domyślną — także po
  // nieudanym zapisie, gdy savedColor się nie zmienia. Wtedy podpowiedź liczymy od pola.
  useEffect(() => {
    const form = document.getElementById(formId);
    if (!form) return;
    const onReset = () =>
      window.setTimeout(() => {
        if (inputRef.current) setColor(inputRef.current.value.toLowerCase());
      }, 0);
    form.addEventListener("reset", onReset);
    return () => form.removeEventListener("reset", onReset);
  }, [formId]);

  function applySuggestion() {
    if (!suggestion || !inputRef.current) return;
    inputRef.current.value = suggestion;
    // Zdarzenie input oznacza formularz jako zmieniony (ostrzeżenie przy zamknięciu karty).
    inputRef.current.dispatchEvent(new Event("input", { bubbles: true }));
    setColor(suggestion);
  }

  return (
    <>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="flex items-center gap-3">
          <Input
            ref={inputRef}
            id="primary_color"
            name="primary_color"
            form={formId}
            type="color"
            defaultValue={savedColor}
            onChange={(e) => setColor(e.target.value.toLowerCase())}
            className="h-11 w-16 cursor-pointer p-1"
          />
          <span className="font-mono text-sm uppercase text-muted-foreground">{color}</span>
        </div>
        {/* Podgląd: jak kolor wygląda na przycisku i w tekście. */}
        <div aria-hidden="true" className="flex min-w-0 flex-1 items-center gap-3 rounded-xl border bg-background p-3 sm:ml-2">
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs text-muted-foreground">Podgląd</p>
            <p className="truncate text-sm font-semibold" style={{ color }}>{eventName}</p>
          </div>
          <span className="shrink-0 rounded-md px-3 py-1.5 text-xs font-medium text-white" style={{ backgroundColor: color }}>
            Zarejestruj się
          </span>
        </div>
      </div>
      {suggestion && (
        <div
          role="note"
          className="flex flex-col gap-2 rounded-md border border-amber-400 bg-amber-50 p-2 text-xs dark:bg-amber-950/30"
        >
          <p>
            Ten kolor jest słabo widoczny jako tekst na białym tle (kontrast{" "}
            {ratio.toString().replace(".", ",")}:1, zalecane co najmniej{" "}
            {MIN_TEXT_CONTRAST.toString().replace(".", ",")}:1). Przyciski
            będą czytelne, ale napisy i ikony w tym kolorze mogą nie być.
          </p>
          <div className="flex items-center gap-2">
            <span
              aria-hidden="true"
              className="size-5 shrink-0 rounded border"
              style={{ backgroundColor: suggestion }}
            />
            <Button type="button" variant="outline" size="sm" onClick={applySuggestion}>
              Użyj ciemniejszego odcienia ({suggestion})
            </Button>
          </div>
        </div>
      )}
    </>
  );
}

function SettingsSection({
  id,
  title,
  description,
  danger = false,
  children,
}: {
  id: SettingsTabKey;
  title: string;
  description: string;
  danger?: boolean;
  children: React.ReactNode;
}) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="flex scroll-mt-24 flex-col gap-4">
      <h2 id={`${id}-title`} className="sr-only">
        {title}
      </h2>
      <SectionIntro className={cn(danger && "text-destructive")}>{description}</SectionIntro>
      {children}
    </section>
  );
}

function StatusTile({ status }: { status: Event["status"] }) {
  const { icon: Icon, tile } = STATUS_LOOK[status];
  return (
    <span className={cn("flex size-10 shrink-0 items-center justify-center rounded-xl", tile)} aria-hidden="true">
      <Icon className="size-5" />
    </span>
  );
}

function FormStateMessage({ state }: { state: EventFormState }) {
  if (state.status === "error") {
    return <p className="text-sm text-destructive">{state.message}</p>;
  }
  if (state.status === "success") {
    return (
      <p className="flex items-center gap-1.5 text-sm text-emerald-700 dark:text-emerald-400">
        <CheckCircle2 className="size-4 shrink-0" aria-hidden="true" />
        {state.message}
      </p>
    );
  }
  return null;
}

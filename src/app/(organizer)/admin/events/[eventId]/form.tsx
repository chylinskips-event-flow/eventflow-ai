"use client";

import { startTransition, useActionState, useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import {
  CheckCircle2,
  PencilLine,
  Radio,
  Rocket,
  Archive,
  Settings,
  ImageIcon,
  EyeOff,
  Trash2,
  Lock,
  Check,
  X,
  Info,
  CalendarDays,
  UserCheck,
  Receipt,
  Target,
  type LucideIcon,
} from "lucide-react";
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
import { formatDateTimeRange, pluralizePl, toDateTimeLocalValue } from "@/lib/format";
import { validateImageFile, ORGANIZER_IMAGE_MAX_BYTES } from "@/lib/upload-validation";
import { EVENT_TYPE_OPTIONS, NO_EVENT_TYPE_VALUE } from "@/lib/event-options";
import { slugify } from "@/lib/slug";
import { EventAddressField } from "@/components/event-address-field";
import { BadgesSettings } from "./badges/badges-settings";
import { BadgePreview } from "./badges/badge-preview";
import { BrandPagePreview } from "./brand-preview";
import { LogoRemoveButton } from "./logo-remove-button";
import { BrandLivePreview } from "./brand-live-preview";
import { NoShowSettings } from "./no-show-settings";
import { hasNoShowColumns } from "@/lib/no-show-core";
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
import {
  ATTENDEE_FIELD_LABELS,
  OPTIONAL_ATTENDEE_FIELDS,
  collectedDataSummary,
  parseRequiredFields,
  type AttendeeField,
} from "@/lib/attendee-fields";
import { TabbedSections } from "@/components/tabbed-sections";
import {
  BRAND_PRIMARY,
  MIN_TEXT_CONTRAST,
  contrastOnWhite,
  hasCustomEventColor,
  normalizeEventColorInput,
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
  published: "Strona jest publiczna. W dniu wydarzenia rozpocznij je, a uczestnicy zobaczą sekcję na żywo.",
  live: "Wydarzenie trwa, uczestnicy widzą sekcję na żywo.",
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
  domainPanel,
  embedPanel,
  brandingExtra,
  initialTab = SETTINGS_DEFAULT_TAB,
}: {
  /** Dodatek w zakładce „Branding” pod kolorem (styl strony). */
  brandingExtra?: React.ReactNode;
  /** Zakładka „Domena” (własna domena wydarzenia) — zbudowana na serwerze. */
  domainPanel?: React.ReactNode;
  /** Zakładka „Własna strona” (adres strony organizatora, kod do osadzenia formularza). */
  embedPanel?: React.ReactNode;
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

  const savedAccent = hasCustomEventColor(event.primary_color) ? event.primary_color! : BRAND_PRIMARY;
  // Kolor z pola (jeszcze niezapisany) — dla podglądu strony i identyfikatora obok.
  const [accent, setAccent] = useState(savedAccent.toLowerCase());
  // Wybrany, jeszcze niewgrany plik logo — od razu w podglądach (miniatura, identyfikator, strona).
  // Plik jest związany z zapisanym logo, przy którym go wybrano: po wgraniu albo usunięciu logo
  // podgląd wraca do stanu z bazy.
  const [logoPick, setLogoPick] = useState<{ url: string; savedLogo: string | null } | null>(null);
  const logoPreviewUrl = logoPick && logoPick.savedLogo === (event.logo_url ?? null) ? logoPick.url : null;
  useEffect(() => {
    return () => {
      if (logoPick) URL.revokeObjectURL(logoPick.url);
    };
  }, [logoPick]);
  const previewLogoUrl = logoPreviewUrl ?? event.logo_url ?? null;
  const [prevSavedAccent, setPrevSavedAccent] = useState(savedAccent);
  if (prevSavedAccent !== savedAccent) {
    setPrevSavedAccent(savedAccent);
    setAccent(savedAccent.toLowerCase());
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
  const [requiredFields, setRequiredFields] = useState<AttendeeField[]>(
    parseRequiredFields(event.required_attendee_fields),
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
        toast.success("Wydarzenie rozpoczęte, uczestnicy widzą sekcję na żywo", {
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
      toast.success("Publikacja cofnięta. Wydarzenie jest teraz szkicem.");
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

  const isPublic = event.status === "published" || event.status === "live";

  // Strona wydarzenia jest (lub była) publiczna — zmiana adresu psuje dotychczasowe linki i QR.
  const addressPublished = event.status !== "draft";

  // Wysyłka przez onSubmit, nie <form action>: React 19 po akcji formularza resetuje pola do wartości
  // początkowych — kontrolowane pola wyboru (np. obowiązkowe dane uczestnika) wyglądałyby na
  // odznaczone, a kolejny zapis wysłałby je jako odznaczone.
  function submitGeneral(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (addressPublished && slugify(slug) !== event.slug) {
      const ok = window.confirm(
        "Stare linki i kody QR będą przekierowywać na nowy adres, a dawnego adresu nie zajmie inne wydarzenie. Zapisać nowy adres?",
      );
      if (!ok) return;
    }
    const data = new FormData(e.currentTarget);
    startTransition(() => formAction(data));
  }

  return (
    <PageShell icon={Settings} title="Ustawienia wydarzenia" wide>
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
                    {(event.program_hidden || event.partners_hidden) && (
                      <p role="note" className="rounded-md border bg-muted/50 p-3 text-sm">
                        {event.program_hidden && event.partners_hidden
                          ? "Agenda, prelegenci i partnerzy"
                          : event.program_hidden
                            ? "Agenda i prelegenci"
                            : "Partnerzy"}{" "}
                        pozostaną ukryci do premiery. Pokażesz ich, zamykając etap na{" "}
                        <Link href={`/admin/events/${event.id}`} className="underline" onClick={() => setIsPublishOpen(false)}>
                          pulpicie
                        </Link>
                        .
                      </p>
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
            <StatusSteps status={event.status} />
            <div className="flex flex-col gap-2 border-t pt-3 empty:hidden">
              {subdomainStatus}
              {generalExtra}
            </div>
          </div>

          <form
            id={GENERAL_FORM_ID}
            onSubmit={submitGeneral}
            className="flex flex-col gap-4"
          >
            <SectionCard icon={Info} title="Podstawowe informacje">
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
            </SectionCard>

            <SectionCard icon={CalendarDays} title="Termin i miejsce">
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
              <DurationHint start={startsAt} end={endsAt} />
              <div className="grid gap-4 sm:grid-cols-2">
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
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="location">Lokalizacja (opcjonalnie)</Label>
                <Input
                  id="location"
                  name="location"
                  defaultValue={event.location ?? ""}
                  placeholder="np. EC1 Łódź, ul. Targowa 1/3"
                />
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
                  Jedna nazwa sali w linii. Przyda się przy planowaniu agendy.
                </p>
                <LinesPreview
                  text={roomNamesText}
                  forms={["sala", "sale", "sal"]}
                  empty="Bez sal. W agendzie wpiszesz miejsce ręcznie."
                />
              </div>
            </SectionCard>

            <SectionCard icon={UserCheck} title="Rejestracja">
              <div className={optionRow(registrationOpen)}>
                <FormCheckbox
                  id="registration_open"
                  name="registration_open"
                  checked={registrationOpen}
                  onCheckedChange={setRegistrationOpen}
                  className="-mt-0.5"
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
              <div className={optionRow(requiresApproval)}>
                <FormCheckbox
                  id="requires_approval"
                  name="requires_approval"
                  checked={requiresApproval}
                  onCheckedChange={setRequiresApproval}
                  className="-mt-0.5"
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
              <fieldset className="flex flex-col gap-2">
                <legend className="text-sm font-medium">Obowiązkowe dane uczestnika</legend>
                <p className="text-xs text-muted-foreground">
                  Imię, nazwisko i e-mail są wymagane zawsze. Zaznacz, co jeszcze uczestnik musi podać przy
                  rejestracji, np. firmę i stanowisko, jeśli partnerzy mają dostawać pełne kontakty. Przy biletach
                  uczestnik uzupełni te dane w swoim panelu po zakupie.
                </p>
                <div className="flex flex-wrap gap-2">
                  {OPTIONAL_ATTENDEE_FIELDS.map((field) => {
                    const checked = requiredFields.includes(field);
                    return (
                      <label
                        key={field}
                        className={cn(
                          "flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm",
                          checked ? "border-primary bg-primary/5" : "hover:bg-muted/50",
                        )}
                      >
                        <input
                          type="checkbox"
                          name="required_field"
                          value={field}
                          className="size-4"
                          checked={checked}
                          onChange={(e) =>
                            setRequiredFields((prev) =>
                              e.target.checked ? [...prev, field] : prev.filter((f) => f !== field),
                            )
                          }
                        />
                        {ATTENDEE_FIELD_LABELS[field]}
                      </label>
                    );
                  })}
                </div>
                <p className="text-xs text-muted-foreground" aria-live="polite">
                  Organizator i partnerzy (przy wymianie kontaktu na stoisku) dostają:{" "}
                  <span className="font-medium text-foreground">{collectedDataSummary(requiredFields)}</span>
                  {requiredFields.length < OPTIONAL_ATTENDEE_FIELDS.length && ". Pozostałe pola tylko, jeśli uczestnik je poda"}.
                </p>
              </fieldset>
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
                <LinesPreview
                  text={interestOptionsText}
                  forms={["zainteresowanie", "zainteresowania", "zainteresowań"]}
                  empty="Pusta lista: uczestnicy zobaczą domyślne zainteresowania."
                />
              </div>
            </SectionCard>

            {/* Bez migracji bazy sekcji nie ma, a zapis pozostałych ustawień działa jak dotąd. */}
            {hasNoShowColumns(event) && (
              <SectionCard icon={Receipt} title="Opłata za nieobecność i dane do faktury">
                <NoShowSettings event={event} startsAt={startsAt} timezone={timezone} />
              </SectionCard>
            )}

            <SectionCard icon={Target} title="Grywalizacja">
              <div className={optionRow(gamificationEnabled)}>
                <FormCheckbox
                  id="gamification_enabled"
                  name="gamification_enabled"
                  checked={gamificationEnabled}
                  onCheckedChange={setGamificationEnabled}
                  className="-mt-0.5"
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
                {!gamificationEnabled && (
                  <p className="text-xs text-amber-700 dark:text-amber-300">
                    Loteria działa tylko przy włączonej grywalizacji.
                  </p>
                )}
              </div>
            </SectionCard>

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
          description="Logo i kolor akcentu. Podgląd obok i pełna strona poniżej pokazują zmiany przed zapisem."
        >
          <div className="grid items-start gap-4 sm:grid-cols-[minmax(0,1fr)_13rem]">
            <div className="flex min-w-0 flex-col gap-4">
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
                      <FileInput
                        id="logo"
                        name="logo"
                        accept="image/jpeg,image/png,image/webp"
                        onFileChange={(file) =>
                          setLogoPick(
                            file && file.type.startsWith("image/")
                              ? { url: URL.createObjectURL(file), savedLogo: event.logo_url ?? null }
                              : null,
                          )
                        }
                      />
                      <p className="text-xs text-muted-foreground">
                        Najlepiej PNG z przezroczystym tłem, w poziomie lub kwadrat. Widoczne w nagłówku strony i na identyfikatorach.
                      </p>
                    </div>
                    {logoClientError && <p className="text-sm text-destructive">{logoClientError}</p>}
                    {/* Po usunięciu logo nie pokazujemy już „Logo zapisane.” z wcześniejszego wgrania. */}
                    {(event.logo_url || logoState.status === "error") && <FormStateMessage state={logoState} />}
                    <div className="flex flex-wrap items-center gap-2">
                      <Button type="submit" disabled={isLogoPending} variant="outline">
                        {isLogoPending ? "Wgrywanie..." : event.logo_url ? "Wgraj nowe logo" : "Wgraj logo"}
                      </Button>
                      <LogoRemoveButton eventId={event.id} hasLogo={!!event.logo_url} disabled={isLogoPending} />
                    </div>
                  </div>
                </form>
              </FormCard>

              {/* Pole koloru należy do formularza „Ogólne" (atrybut form) — zapis tą samą akcją co dotąd. */}
              <FormCard title="Kolor akcentu">
                <p className="-mt-1 text-xs text-muted-foreground">
                  Przyciski, wyróżnienia i ikony na stronie wydarzenia oraz nagłówek identyfikatora. „Eventro” to
                  kolory domyślne. Zapis koloru zapisuje też niezapisane zmiany z zakładki Ogólne.
                </p>
                <div className="flex flex-col gap-2">
                  <Label htmlFor="primary_color" className="sr-only">Kolor akcentu</Label>
                  <AccentColorField
                    formId={GENERAL_FORM_ID}
                    savedColor={savedAccent}
                    color={accent}
                    onColorChange={setAccent}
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
              {brandingExtra}
            </div>
            <div className="flex flex-col items-center gap-4 rounded-2xl border bg-muted/40 p-4 sm:sticky sm:top-20">
              <p className="self-start text-xs font-semibold uppercase tracking-wide text-muted-foreground">Podgląd</p>
              <BrandPagePreview
                eventName={name || event.name}
                logoUrl={previewLogoUrl}
                color={accent}
                when={formatDateTimeRange(event.starts_at, event.ends_at, event.timezone)}
                location={event.location}
              />
              <BadgePreview
                eventName={name || event.name}
                logoUrl={previewLogoUrl}
                primaryColor={normalizeEventColorInput(accent) ?? null}
                badgeBgUrl={event.badge_bg_url ?? null}
                className="w-44"
                caption="Identyfikator"
              />
            </div>
          </div>
          <BrandLivePreview slug={event.slug} color={normalizeEventColorInput(accent) ?? null} logoUrl={previewLogoUrl} />
        </SettingsSection>
          ),
          domena: (
        <SettingsSection
          id="domena"
          title="Własna domena"
          description="Podpięcie domeny, rekord DNS i status."
        >
          {domainPanel}
        </SettingsSection>
          ),
          formularz: (
        <SettingsSection
          id="formularz"
          title="Własna strona wydarzenia"
          description="Masz stronę wydarzenia poza Eventro? Podaj jej adres i osadź na niej formularz rejestracji, agendę lub prelegentów."
        >
          {embedPanel}
        </SettingsSection>
          ),
          "identyfikatory": (
        <SettingsSection
          id="identyfikatory"
          title="Identyfikatory"
          description="Identyfikatory A6 w PDF: podgląd, własne tło i pobieranie do druku."
        >
          <BadgesSettings
            eventId={event.id}
            eventName={event.name}
            logoUrl={event.logo_url ?? null}
            primaryColor={event.primary_color ?? null}
            badgeBgUrl={event.badge_bg_url ?? null}
            badgeAvatar={event.badge_avatar ?? null}
            lockedMessage={badgesLockedMessage ?? null}
          />
        </SettingsSection>
          ),
          "strefa-niebezpieczna": (
        <SettingsSection
          id="strefa-niebezpieczna"
          title="Strefa niebezpieczna"
          description="Operacje wpływające na dostępność lub istnienie wydarzenia. Przeczytaj, co się stanie, zanim klikniesz."
          danger
        >
          <DangerCard
            icon={EyeOff}
            tone="warning"
            title="Cofnij publikację"
            text={
              isPublic
                ? "Wydarzenie wróci do szkicu. Przydatne, gdy coś trzeba poprawić, zanim goście znów je zobaczą."
                : "Dostępne, gdy wydarzenie jest opublikowane albo trwa. Teraz strona nie jest publiczna."
            }
            effects={
              isPublic
                ? [
                    { ok: false, text: "Strona publiczna i subdomena przestaną działać" },
                    { ok: true, text: "Uczestnicy, bilety i zamówienia zostają" },
                    { ok: true, text: "Opublikujesz ponownie w zakładce Ogólne" },
                  ]
                : []
            }
            action={isPublic && (
              <AlertDialog
                open={isUnpublishOpen}
                onOpenChange={(open) => {
                  if (isUnpublishing) return;
                  setIsUnpublishOpen(open);
                }}
              >
                <AlertDialogTrigger asChild>
                  <Button variant="outline" className="max-sm:w-full">Cofnij publikację</Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>Cofnąć publikację?</AlertDialogTitle>
                    <AlertDialogDescription>
                      {attendeeCount > 0
                        ? `Wydarzenie ma ${attendeeCount} ${pluralizePl(attendeeCount, ["zarejestrowanego uczestnika", "zarejestrowanych uczestników", "zarejestrowanych uczestników"])}. `
                        : ""}
                      Cofnięcie publikacji ukryje stronę publiczną i zdejmie
                      subdomenę. Dane zostaną, możesz ponownie opublikować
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
            )}
          />

          <DangerCard
            icon={Trash2}
            tone="danger"
            title="Usuń wydarzenie"
            text="Wydarzenie zniknie z Twojej listy, a jego strona przestanie działać. Tego nie cofniesz samodzielnie."
            effects={[
              { ok: false, text: "Strona publiczna, subdomena i linki z biletów przestaną działać" },
              {
                ok: attendeeCount === 0,
                text:
                  attendeeCount > 0
                    ? `${attendeeCount} ${pluralizePl(attendeeCount, ["uczestnik straci", "uczestników straci", "uczestników straci"])} dostęp do biletu i strony`
                    : "Nikt jeszcze się nie zarejestrował",
              },
              { ok: false, text: "Wydarzenie zniknie z panelu razem z agendą, partnerami i danymi" },
            ]}
            notice={
              paidOrderCount > 0 ? (
                <p className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-100">
                  <Lock className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                  <span>
                    Usuwanie zablokowane: wydarzenie ma {paidOrderCount}{" "}
                    {pluralizePl(paidOrderCount, ["opłacone zamówienie", "opłacone zamówienia", "opłaconych zamówień"])}, a dane
                    płatności muszą zostać. Możesz cofnąć publikację albo{" "}
                    <Link
                      href={`/admin/events/${event.id}/tickets?tab=zamowienia`}
                      className="font-medium underline underline-offset-4"
                    >
                      przejrzeć zamówienia
                    </Link>
                    .
                  </span>
                </p>
              ) : null
            }
            action={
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
                  className="max-sm:w-full"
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
                    Tego nie cofniesz samodzielnie. Wydarzenie zniknie z listy
                    i strona publiczna przestanie być dostępna.
                    {attendeeCount > 0 && (
                      <>
                        {" "}
                        {attendeeCount} {pluralizePl(attendeeCount, ["uczestnik straci", "uczestników straci", "uczestników straci"])} dostęp do
                        biletu, punktów i strony wydarzenia.
                      </>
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
            }
          />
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

/** Szybkie kolory — wszystkie czytelne jako tekst na białym tle (kontrast ≥ 4,5:1). */
const ACCENT_PRESETS: { hex: string; label: string }[] = [
  { hex: BRAND_PRIMARY, label: "Eventro (domyślny)" },
  { hex: "#1e3a8a", label: "Granat" },
  { hex: "#0369a1", label: "Błękit" },
  { hex: "#0f766e", label: "Morski" },
  { hex: "#15803d", label: "Zieleń" },
  { hex: "#c2410c", label: "Pomarańcz" },
  { hex: "#b91c1c", label: "Czerwień" },
  { hex: "#be185d", label: "Róż" },
  { hex: "#334155", label: "Grafit" },
];

/**
 * Pole koloru akcentu z szybkimi kolorami i ostrzeżeniem, gdy tekst w tym kolorze byłby słabo
 * czytelny na białym tle. Pole jest niekontrolowane (należy do formularza „Ogólne” przez atrybut
 * form, który React po zapisie resetuje do zapisanej wartości); `color` to bieżąca wartość dla
 * podpowiedzi i podglądu (stan u rodzica).
 */
function AccentColorField({
  formId,
  savedColor,
  color,
  onColorChange,
}: {
  formId: string;
  savedColor: string;
  color: string;
  onColorChange: (hex: string) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const suggestion = suggestReadableColor(color);
  const ratio = contrastOnWhite(color);

  // Reset formularza po zapisie (React 19) przywraca w polu wartość domyślną — także po
  // nieudanym zapisie, gdy savedColor się nie zmienia. Wtedy podpowiedź liczymy od pola.
  useEffect(() => {
    const form = document.getElementById(formId);
    if (!form) return;
    const onReset = () =>
      window.setTimeout(() => {
        if (inputRef.current) onColorChange(inputRef.current.value.toLowerCase());
      }, 0);
    form.addEventListener("reset", onReset);
    return () => form.removeEventListener("reset", onReset);
  }, [formId, onColorChange]);

  // Kolor wybrany przed hydratacją (wolne łącze, ciężka strona z podglądem) nie wywołał
  // onChange — po podpięciu Reacta przejmujemy wartość z pola, żeby podpowiedź i podgląd
  // nie pokazywały starego koloru.
  useEffect(() => {
    const value = inputRef.current?.value.toLowerCase();
    if (value && value !== color) onColorChange(value);
    // Tylko raz, po zamontowaniu.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function setFieldColor(hex: string) {
    if (!inputRef.current) return;
    inputRef.current.value = hex;
    // Zdarzenie input oznacza formularz jako zmieniony (ostrzeżenie przy zamknięciu karty).
    inputRef.current.dispatchEvent(new Event("input", { bubbles: true }));
    onColorChange(hex.toLowerCase());
  }

  const unsaved = color !== savedColor.toLowerCase();

  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <Input
          ref={inputRef}
          id="primary_color"
          name="primary_color"
          form={formId}
          type="color"
          defaultValue={savedColor}
          onChange={(e) => onColorChange(e.target.value.toLowerCase())}
          className="h-11 w-16 cursor-pointer p-1"
        />
        <div className="flex flex-col">
          <span className="font-mono text-sm uppercase">{color}</span>
          <span className="text-xs text-muted-foreground">
            {unsaved ? "Niezapisany, zapisz kolor" : "Zapisany"}
          </span>
        </div>
      </div>

      <div role="group" aria-label="Szybkie kolory" className="flex flex-wrap gap-2">
        {ACCENT_PRESETS.map((p) => {
          const selected = color === p.hex.toLowerCase();
          return (
            <button
              key={p.hex}
              type="button"
              title={p.label}
              aria-label={`Kolor: ${p.label}`}
              aria-pressed={selected}
              onClick={() => setFieldColor(p.hex)}
              className={cn(
                "size-8 rounded-full border-2 border-background shadow-xs ring-1 ring-border transition-transform hover:scale-110 focus-visible:outline-2 focus-visible:outline-ring",
                selected && "ring-2 ring-foreground",
              )}
              style={{ backgroundColor: p.hex }}
            />
          );
        })}
      </div>

      {suggestion ? (
        <div
          role="note"
          className="flex flex-col gap-2 rounded-xl border border-amber-400 bg-amber-50 p-3 text-xs dark:bg-amber-950/30"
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
            <Button type="button" variant="outline" size="sm" onClick={() => setFieldColor(suggestion)}>
              Użyj ciemniejszego odcienia ({suggestion})
            </Button>
          </div>
        </div>
      ) : (
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <CheckCircle2 className="size-3.5 text-emerald-600" aria-hidden="true" />
          Czytelny na białym tle (kontrast {ratio.toString().replace(".", ",")}:1)
        </p>
      )}
    </>
  );
}

/** Karta operacji w Strefie niebezpiecznej: co się stanie (✓ zostaje / ✕ znika) i przycisk. */
function DangerCard({
  icon: Icon,
  tone,
  title,
  text,
  effects,
  notice,
  action,
}: {
  icon: LucideIcon;
  tone: "warning" | "danger";
  title: string;
  text: string;
  effects: { ok: boolean; text: string }[];
  notice?: React.ReactNode;
  action: React.ReactNode;
}) {
  // Na telefonie przycisk na końcu karty (najpierw skutki), od sm — w prawym górnym rogu.
  return (
    <div
      className={cn(
        "grid gap-3 rounded-2xl border bg-card p-4 shadow-xs sm:grid-cols-[minmax(0,1fr)_auto] sm:p-5",
        tone === "danger" && "border-destructive/40",
      )}
    >
      <div className="flex min-w-0 items-start gap-3">
        <span
          className={cn(
            "flex size-10 shrink-0 items-center justify-center rounded-xl",
            tone === "danger"
              ? "bg-destructive/10 text-destructive"
              : "bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300",
          )}
          aria-hidden="true"
        >
          <Icon className="size-5" />
        </span>
        <div className="min-w-0">
          <h3 className={cn("text-sm font-semibold", tone === "danger" && "text-destructive")}>{title}</h3>
          <p className="mt-0.5 text-sm text-muted-foreground">{text}</p>
        </div>
      </div>
      {action && <div className="order-last sm:order-none sm:col-start-2 sm:row-start-1">{action}</div>}
      {effects.length > 0 && (
        <ul className="flex flex-col gap-1.5 text-xs sm:col-span-2 sm:pl-13">
          {effects.map((e) => (
            <li key={e.text} className="flex items-start gap-2">
              {e.ok ? (
                <Check className="mt-px size-3.5 shrink-0 text-emerald-600" aria-label="zostaje" />
              ) : (
                <X className="mt-px size-3.5 shrink-0 text-destructive" aria-label="znika" />
              )}
              <span>{e.text}</span>
            </li>
          ))}
        </ul>
      )}
      {notice && <div className="sm:col-span-2 sm:pl-13">{notice}</div>}
    </div>
  );
}

/** Wiersz opcji z polem wyboru — wyróżniony, gdy włączony. */
const optionRow = (on: boolean) =>
  cn(
    "flex items-start gap-3 rounded-xl border p-3 transition-colors",
    on ? "border-primary/30 bg-primary/5" : "border-transparent bg-muted/40",
  );

/** Karta sekcji formularza „Ogólne” z ikoną w nagłówku. */
function SectionCard({ icon: Icon, title, children }: { icon: LucideIcon; title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-4 rounded-2xl border bg-card p-4 shadow-xs sm:p-5">
      <h2 className="flex items-center gap-2.5 text-sm font-semibold">
        <span className="flex size-8 items-center justify-center rounded-lg bg-primary/10 text-primary" aria-hidden="true">
          <Icon className="size-4" />
        </span>
        {title}
      </h2>
      {children}
    </section>
  );
}

const STATUS_STEPS: { key: Event["status"]; label: string }[] = [
  { key: "draft", label: "Szkic" },
  { key: "published", label: "Opublikowany" },
  { key: "live", label: "Na żywo" },
  { key: "completed", label: "Zakończony" },
];

/** Oś etapów wydarzenia: szkic → opublikowany → na żywo → zakończony (archiwum = po zakończeniu). */
function StatusSteps({ status }: { status: Event["status"] }) {
  const current = status === "archived" ? STATUS_STEPS.length : STATUS_STEPS.findIndex((s) => s.key === status);
  return (
    <ol aria-label="Etapy wydarzenia" className="flex items-center gap-1.5 text-xs">
      {STATUS_STEPS.map((step, i) => {
        const done = i < current;
        const now = i === current;
        return (
          <li
            key={step.key}
            aria-current={now ? "step" : undefined}
            className={cn("flex min-w-0 items-center gap-1.5", now ? "flex-[2_1_0%]" : "flex-1")}
          >
            <span
              className={cn(
                "flex size-5 shrink-0 items-center justify-center rounded-full border text-[10px] font-semibold",
                done && "border-primary bg-primary text-primary-foreground",
                now && "border-primary text-primary ring-2 ring-primary/20",
                !done && !now && "text-muted-foreground",
              )}
              aria-hidden="true"
            >
              {done ? <Check className="size-3" /> : i + 1}
            </span>
            <span className={cn(now ? "shrink-0 font-semibold" : "truncate text-muted-foreground max-sm:hidden")}>
              {step.label}
            </span>
            {i < STATUS_STEPS.length - 1 && (
              <span className={cn("h-px min-w-3 flex-1", done ? "bg-primary" : "bg-border")} aria-hidden="true" />
            )}
          </li>
        );
      })}
    </ol>
  );
}

/** Czas trwania z pól „Początek” i „Koniec” (wartości datetime-local w tej samej strefie). */
function DurationHint({ start, end }: { start: string; end: string }) {
  if (!start || !end) return null;
  const minutes = Math.round((Date.parse(end) - Date.parse(start)) / 60000);
  if (Number.isNaN(minutes)) return null;
  if (minutes <= 0) {
    return (
      <p role="alert" className="-mt-2 text-xs text-destructive">
        Koniec jest przed początkiem albo w tej samej chwili. Popraw daty.
      </p>
    );
  }
  const d = Math.floor(minutes / 1440);
  const h = Math.floor((minutes % 1440) / 60);
  const m = minutes % 60;
  const parts = [
    d > 0 && `${d} ${pluralizePl(d, ["dzień", "dni", "dni"])}`,
    h > 0 && `${h} godz.`,
    m > 0 && `${m} min`,
  ].filter(Boolean);
  return <p className="-mt-2 text-xs text-muted-foreground">Czas trwania: {parts.join(" ")}</p>;
}

/** Podgląd listy z pola „jedna pozycja w linii” jako pigułki. */
function LinesPreview({ text, forms, empty }: { text: string; forms: [string, string, string]; empty: string }) {
  const items = Array.from(new Set(text.split("\n").map((l) => l.trim()).filter(Boolean)));
  if (items.length === 0) return <p className="text-xs text-muted-foreground italic">{empty}</p>;
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-xs">
      <span className="text-muted-foreground">
        {items.length} {pluralizePl(items.length, forms)}:
      </span>
      {items.slice(0, 12).map((item) => (
        <span key={item} className="rounded-full border bg-background px-2 py-0.5">
          {item}
        </span>
      ))}
      {items.length > 12 && <span className="text-muted-foreground">+{items.length - 12}</span>}
    </div>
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
      <div className="flex flex-col gap-1">
        <h2 id={`${id}-title`} className={cn("text-lg font-semibold tracking-tight", danger && "text-destructive")}>
          {title}
        </h2>
        <SectionIntro className={cn(danger && "text-destructive")}>{description}</SectionIntro>
      </div>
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

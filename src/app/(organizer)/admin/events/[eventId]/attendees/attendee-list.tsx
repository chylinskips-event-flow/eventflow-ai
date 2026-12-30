"use client";

import { useState } from "react";
import { DoorOpen, Search, Ticket, Upload, UserRound } from "lucide-react";
import type { OrganizerAttendee as Attendee } from "@/lib/attendees";
import { EmptyList } from "@/components/admin-section";
import { Input } from "@/components/ui/input";
import { TabBar, panelDomId, tabDomId, type TabBarItem } from "@/components/tab-bar";
import { ATTENDEE_TAB_STATUS, type AttendeeTabKey } from "@/lib/organizer-tabs";
import { urlForTab } from "@/lib/url-tabs";
import { cn } from "@/lib/utils";
import { AttendeeActions } from "./attendee-actions";
import { DeleteAttendeeButton } from "./delete-attendee-button";
import { EditAttendeeButton } from "./edit-attendee-button";
import { SendTicketButton } from "./send-ticket-button";

const STATUS_LABELS: Record<Attendee["status"], string> = {
  pending: "Oczekuje",
  approved: "Zatwierdzony",
  rejected: "Odrzucony",
};

const STATUS_TONES: Record<Attendee["status"], { pill: string; dot: string }> = {
  pending: {
    pill: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200",
    dot: "bg-amber-500",
  },
  approved: {
    pill: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200",
    dot: "bg-emerald-500",
  },
  rejected: {
    pill: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-200",
    dot: "bg-red-500",
  },
};

/** Uczestnik sam odwołał rezerwację (w bazie status 'rejected') — inne oznaczenie niż odrzucenie. */
export type CancellationLabel = { date: string; late: boolean };

const CANCELLED_TONE = { pill: "bg-muted text-muted-foreground", dot: "bg-muted-foreground/60" };

function attendeeName(attendee: Attendee) {
  return [attendee.first_name, attendee.last_name].filter(Boolean).join(" ") || "–";
}

function attendeeInitials(attendee: Attendee) {
  return [attendee.first_name?.[0], attendee.last_name?.[0]].filter(Boolean).join("") || null;
}

function normalize(value: string) {
  return value.toLocaleLowerCase("pl-PL").replace(/ł/g, "l").normalize("NFD").replace(/\p{M}/gu, "");
}

function matches(attendee: Attendee, query: string, partnerName?: string) {
  if (!query) return true;
  const haystack = normalize(
    [attendee.first_name, attendee.last_name, attendee.email, attendee.company, attendee.job_title, partnerName]
      .filter(Boolean)
      .join(" "),
  );
  return normalize(query)
    .split(/\s+/)
    .filter(Boolean)
    .every((word) => haystack.includes(word));
}

function AttendeeRow({
  eventId,
  attendee,
  partnerName,
  cancellation,
}: {
  eventId: string;
  attendee: Attendee;
  partnerName?: string;
  cancellation?: CancellationLabel;
}) {
  const name = attendeeName(attendee);
  const initials = attendeeInitials(attendee);
  const role = [attendee.job_title, attendee.company].filter(Boolean).join(" · ");
  const cancelled = attendee.status === "rejected" ? cancellation : undefined;
  const tone = cancelled ? CANCELLED_TONE : STATUS_TONES[attendee.status];

  return (
    <li
      data-slot="card"
      className="flex flex-col gap-2 rounded-2xl border bg-card p-3 shadow-xs transition-colors hover:border-primary/30 sm:flex-row sm:items-center sm:gap-3 sm:px-4"
    >
      <div className="flex min-w-0 flex-1 items-center gap-3">
        {attendee.avatar_url ? (
          // eslint-disable-next-line @next/next/no-img-element -- zdjęcie profilowe z publicznego bucketu
          <img src={attendee.avatar_url} alt="" className="size-10 shrink-0 rounded-full object-cover" />
        ) : (
          <span
            aria-hidden="true"
            className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-sm font-semibold text-primary"
          >
            {initials ?? <UserRound className="size-5" />}
          </span>
        )}
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            <span className="truncate font-medium">{name}</span>
            <span className={cn("inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs", tone.pill)}>
              <span className={cn("size-1.5 rounded-full", tone.dot)} aria-hidden="true" />
              {cancelled
                ? `Odwołany ${cancelled.date}${cancelled.late ? " · po terminie" : ""}`
                : STATUS_LABELS[attendee.status]}
            </span>
            {attendee.checked_in_at && (
              <span className="inline-flex items-center gap-1 rounded-full bg-sky-100 px-2 py-0.5 text-xs text-sky-800 dark:bg-sky-950 dark:text-sky-200">
                <DoorOpen className="size-3" aria-hidden="true" />
                Na miejscu
              </span>
            )}
            {partnerName && (
              <span className="inline-flex max-w-full items-center gap-1 rounded-full bg-violet-100 px-2 py-0.5 text-xs text-violet-800 dark:bg-violet-950 dark:text-violet-200">
                <Ticket className="size-3 shrink-0" aria-hidden="true" />
                <span className="truncate">Od partnera: {partnerName}</span>
              </span>
            )}
            {attendee.imported_at && (
              <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
                <Upload className="size-3" aria-hidden="true" />
                Import
              </span>
            )}
          </div>
          <span className="truncate text-sm text-muted-foreground">{attendee.email}</span>
          {role && <span className="truncate text-xs text-muted-foreground">{role}</span>}
        </div>
      </div>
      <div className="flex shrink-0 flex-wrap items-center justify-end gap-1 max-sm:pl-13">
        {attendee.status === "pending" && (
          <AttendeeActions eventId={eventId} attendeeId={attendee.id} />
        )}
        {attendee.status === "approved" && attendee.email && (
          <SendTicketButton
            eventId={eventId}
            attendeeId={attendee.id}
            sentAt={attendee.ticket_sent_at ?? null}
          />
        )}
        <EditAttendeeButton eventId={eventId} attendee={attendee} />
        <DeleteAttendeeButton eventId={eventId} attendeeId={attendee.id} attendeeName={name} />
      </div>
    </li>
  );
}

/**
 * Lista uczestników z filtrem statusu na wspólnym pasku zakładek (jak reszta panelu organizatora)
 * i wyszukiwarką po imieniu, nazwisku, e-mailu i firmie. Zakładka w adresie (?tab=).
 */
export function AttendeeList({
  eventId,
  attendees,
  partnerLabels = {},
  cancellations = {},
  tabs,
  initialTab,
  defaultTab,
}: {
  eventId: string;
  attendees: Attendee[];
  /** id uczestnika → nazwa partnera (bilety partnera). */
  partnerLabels?: Record<string, string>;
  /** id uczestnika → kiedy sam odwołał rezerwację. */
  cancellations?: Record<string, CancellationLabel>;
  tabs: TabBarItem<AttendeeTabKey>[];
  initialTab: AttendeeTabKey;
  defaultTab: AttendeeTabKey;
}) {
  const [active, setActive] = useState<AttendeeTabKey>(initialTab);
  const [query, setQuery] = useState("");
  const [fromPartners, setFromPartners] = useState(false);
  const hasPartnerAttendees = attendees.some((attendee) => partnerLabels[attendee.id]);
  const status = ATTENDEE_TAB_STATUS[active];
  const inStatus = status ? attendees.filter((attendee) => attendee.status === status) : attendees;
  const inTab = fromPartners ? inStatus.filter((attendee) => partnerLabels[attendee.id]) : inStatus;
  const filtered = inTab.filter((attendee) => matches(attendee, query.trim(), partnerLabels[attendee.id]));

  function select(key: AttendeeTabKey) {
    setActive(key);
    window.history.replaceState(window.history.state, "", urlForTab(window.location.href, key, defaultTab));
  }

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <TabBar tabs={tabs} active={active} onSelect={select} idPrefix="attendees" ariaLabel="Status uczestników" />
      <div role="tabpanel" id={panelDomId("attendees", active)} aria-labelledby={tabDomId("attendees", active)} className="flex flex-col gap-3">
        {attendees.length > 0 && (
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Szukaj po imieniu, e-mailu lub firmie"
              aria-label="Szukaj uczestnika"
              className="pl-9"
            />
          </div>
        )}
        {hasPartnerAttendees && (
          <label className="flex w-fit cursor-pointer items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={fromPartners}
              onChange={(event) => setFromPartners(event.target.checked)}
              className="size-4 accent-primary"
            />
            Tylko od partnerów (bilety partnera)
          </label>
        )}
        {filtered.length === 0 ? (
          <EmptyList
            icon={query.trim() ? Search : UserRound}
            title={query.trim() ? "Nikt nie pasuje do wyszukiwania." : "Brak uczestników w tej kategorii."}
            text={query.trim() ? "Sprawdź pisownię albo przełącz zakładkę na „Wszyscy”." : undefined}
          />
        ) : (
          <>
            {query.trim() && (
              <p className="text-xs text-muted-foreground" aria-live="polite">
                Wyniki: {filtered.length} z {inTab.length}
              </p>
            )}
            <ul className="flex flex-col gap-2">
              {filtered.map((attendee) => (
                <AttendeeRow
                  key={attendee.id}
                  eventId={eventId}
                  attendee={attendee}
                  partnerName={partnerLabels[attendee.id]}
                  cancellation={cancellations[attendee.id]}
                />
              ))}
            </ul>
          </>
        )}
      </div>
    </div>
  );
}

"use client";

import { useState, useTransition, useMemo, useCallback, useEffect, useRef } from "react";
import { AlertCircle, Check, Printer, Undo2, QrCode, Search, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { QrScanner } from "@/components/qr-scanner";
import { BadgeLabelDialog } from "@/components/badge-label-dialog";
import type { BadgeLabelResult } from "@/lib/badge-label-core";
import type { ReceptionAttendee, CheckInResult } from "@/lib/reception";
import {
  applyCheckInResult,
  applyUndo,
  checkInTimestamp,
  mergePresence,
  removeRow,
  staleRowMessage,
  RECEPTION_ROWS_STEP,
} from "@/lib/reception-rows";
import { fetchPresence, type PresenceRequest } from "@/lib/staff-presence-shared";
import {
  isLinkInactive,
  RECEPTION_ACTION_ERROR_MESSAGE,
  RECEPTION_LINK_INACTIVE_MESSAGE,
  RECEPTION_LINK_INACTIVE_TITLE,
  type UndoCheckInResult,
} from "@/lib/reception-feedback";

type Filter = "all" | "present" | "absent";

/** Co ile panel dociąga stan obecności z innych stanowisk (tylko gdy karta jest widoczna). */
const PRESENCE_INTERVAL_MS = 20_000;

interface ReceptionPanelProps {
  attendees: ReceptionAttendee[];
  checkInByQrAction: (checkInToken: string) => Promise<CheckInResult>;
  checkInByIdAction: (attendeeId: string) => Promise<CheckInResult>;
  /** Link obsługi zwraca wynik (np. link nieaktywny); panel organizatora — void. */
  undoCheckInAction: (attendeeId: string) => Promise<void | UndoCheckInResult>;
  /** Druk etykiety; brak = plan bez identyfikatorów, przycisk niewidoczny. */
  badgeLabelAction?: (attendeeId: string) => Promise<BadgeLabelResult>;
  /**
   * Stan obecności (kto i od kiedy) z trasy /api/staff-presence — synchronizacja z innymi
   * stanowiskami; brak = bez synchronizacji.
   */
  presenceRequest?: PresenceRequest;
  /** Adres trasy obecności; linki obsługi podają trasę w ścieżce wydarzenia (działa też pod subdomeną i własną domeną). */
  presenceUrl?: string;
  /** Klasa CSS `top-*` dla przyklejonego nagłówka; domyślnie "top-0" */
  stickyTopClass?: string;
  /** Tło przyklejonego nagłówka — takie jak tło strony (panel organizatora ma lekko przyciemnione). */
  stickyBgClass?: string;
  /** Opcjonalny slot na kompaktową sekcję linku recepcji (tylko w panelu organizatora) */
  receptionLinkSlot?: React.ReactNode;
}

const FILTER_BTNS: { value: Filter; label: string }[] = [
  { value: "all",     label: "Wszyscy"    },
  { value: "present", label: "Obecni"     },
  { value: "absent",  label: "Jeszcze nie"},
];

export function ReceptionPanel({
  attendees,
  checkInByQrAction,
  checkInByIdAction,
  undoCheckInAction,
  badgeLabelAction,
  presenceRequest,
  presenceUrl,
  stickyTopClass = "top-0",
  stickyBgClass = "bg-background",
  receptionLinkSlot,
}: ReceptionPanelProps) {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [scannerOpen, setScannerOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [labelFor, setLabelFor] = useState<string | null>(null);
  // Link obsługi wyłączony w trakcie zmiany — komunikat i blokada dalszych akcji.
  const [linkInactive, setLinkInactive] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [visibleLimit, setVisibleLimit] = useState(RECEPTION_ROWS_STEP);

  // Lista w stanie lokalnym: akcje nie odświeżają strony, wynik nanosimy sami. Nowa lista z serwera
  // (nawigacja, odświeżenie strony) zastępuje lokalną.
  const [rows, setRows] = useState(attendees);
  const [prevAttendees, setPrevAttendees] = useState(attendees);
  if (attendees !== prevAttendees) {
    setPrevAttendees(attendees);
    setRows(attendees);
  }
  // Kiedy ostatnio zmieniliśmy wiersz lokalnie — synchronizacja nie nadpisze nowszej zmiany.
  const lastLocalEdit = useRef(new Map<string, number>());
  // Ile akcji obsługi (skan, meldowanie, cofnięcie) właśnie trwa — wtedy nie zaczynamy synchronizacji.
  const actionsInFlight = useRef(0);

  const checkedIn = rows.filter((a) => a.checked_in_at !== null).length;
  const total = rows.length;
  const progressPct = total > 0 ? Math.round((checkedIn / total) * 100) : 0;

  const filtered = useMemo(() => {
    const q = search.toLowerCase().trim();
    return rows.filter((a) => {
      if (filter === "present" && !a.checked_in_at) return false;
      if (filter === "absent" && a.checked_in_at) return false;
      if (!q) return true;
      const name = `${a.first_name ?? ""} ${a.last_name ?? ""}`.toLowerCase();
      const company = (a.company ?? "").toLowerCase();
      return name.includes(q) || company.includes(q);
    });
  }, [rows, filter, search]);

  const visible = filtered.slice(0, visibleLimit);
  const hiddenCount = filtered.length - visible.length;

  // Wynik meldowania (przycisk lub skan) na liście i liczniku od razu, bez odświeżania strony.
  // „Już zameldowany” bez godziny z serwera zostawia wiersz bez zmian.
  const applyResult = useCallback((result: CheckInResult) => {
    const now = new Date().toISOString();
    if (!result.ok || !result.attendeeId || checkInTimestamp(result, now) === null) return;
    lastLocalEdit.current.set(result.attendeeId, Date.now());
    setRows((prev) => applyCheckInResult(prev, result, now));
  }, []);

  // Błąd akcji nie może trafić do granicy błędu (cała strona znika) — pokazujemy komunikat.
  function runAction<R>(attendeeId: string, action: () => Promise<R>, onDone: (result: R) => void) {
    if (linkInactive) return;
    setBusyId(attendeeId);
    setActionError(null);
    actionsInFlight.current += 1;
    startTransition(async () => {
      try {
        const result = await action();
        if (isLinkInactive(result)) setLinkInactive(true);
        else onDone(result);
      } catch {
        setActionError(RECEPTION_ACTION_ERROR_MESSAGE);
      } finally {
        actionsInFlight.current -= 1;
        setBusyId(null);
      }
    });
  }

  function handleCheckIn(attendeeId: string) {
    runAction(attendeeId, () => checkInByIdAction(attendeeId), (result) => {
      // Lista nie odświeża się po akcjach: osoby już nie ma wśród zatwierdzonych — usuwamy wiersz,
      // zamiast zostawiać przycisk, który nic nie robi.
      const stale = staleRowMessage(result);
      if (stale) {
        lastLocalEdit.current.set(attendeeId, Date.now());
        setRows((prev) => removeRow(prev, attendeeId));
        setActionError(stale);
        return;
      }
      applyResult(result.ok ? { ...result, attendeeId: result.attendeeId ?? attendeeId } : result);
    });
  }

  function handleUndo(attendeeId: string) {
    runAction(attendeeId, () => undoCheckInAction(attendeeId), () => {
      lastLocalEdit.current.set(attendeeId, Date.now());
      setRows((prev) => applyUndo(prev, attendeeId));
    });
  }

  // Skaner pokazuje własny komunikat; panel dodatkowo blokuje listę po zamknięciu skanera
  // i nanosi wejście na listę pod nakładką.
  const handleScan = useCallback(
    async (checkInToken: string): Promise<CheckInResult> => {
      actionsInFlight.current += 1;
      try {
        const result = await checkInByQrAction(checkInToken);
        if (isLinkInactive(result)) setLinkInactive(true);
        else applyResult(result);
        return result;
      } finally {
        actionsInFlight.current -= 1;
      }
    },
    [checkInByQrAction, applyResult],
  );

  // Synchronizacja z innymi stanowiskami: co PRESENCE_INTERVAL_MS, gdy karta jest widoczna,
  // i od razu po powrocie do karty. Zwykłe żądanie (nie akcja serwera), więc nie blokuje skanu;
  // gdy akcja obsługi właśnie trwa, cykl pomijamy. Błąd po cichu pomijamy (następna próba za chwilę).
  // Zależność po treści żądania — nowy obiekt propa przy każdym renderze serwera nie restartuje cyklu.
  const presenceKey = presenceRequest ? JSON.stringify(presenceRequest) : null;
  useEffect(() => {
    if (!presenceKey || linkInactive) return;
    const request = JSON.parse(presenceKey) as PresenceRequest;
    const controller = new AbortController();
    let inFlight = false;
    const sync = async () => {
      if (inFlight || actionsInFlight.current > 0 || document.visibilityState !== "visible") return;
      inFlight = true;
      const startedAt = Date.now();
      try {
        const result = await fetchPresence(request, controller.signal, presenceUrl);
        if (controller.signal.aborted || !result) return;
        if (isLinkInactive(result)) setLinkInactive(true);
        else if (result.ok) {
          setRows((prev) => mergePresence(prev, result.present, lastLocalEdit.current, startedAt));
        }
      } catch {
        // Cicho: chwilowy brak sieci nie może zasypywać obsługi komunikatami.
      } finally {
        inFlight = false;
      }
    };
    const timer = setInterval(() => void sync(), PRESENCE_INTERVAL_MS);
    const onVisibility = () => void sync();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      controller.abort();
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [presenceKey, presenceUrl, linkInactive]);

  const absent = total - checkedIn;

  return (
    <div>
      {/* ── Przyklejony nagłówek: licznik + akcje + szukajka + filtr ── */}
      <div
        className={`sticky ${stickyTopClass} ${stickyBgClass} z-10 flex flex-col gap-3 px-4 pt-3 pb-3`}
      >
        <div className="flex flex-col gap-3 rounded-2xl border bg-card p-4 shadow-sm">
          {/* Rząd 1: licznik + przyciski akcji */}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
            <div className="flex min-w-0 flex-col gap-0.5">
              <div className="flex items-baseline gap-1.5">
                <span className="text-3xl font-bold tabular-nums leading-none tracking-tight">
                  {checkedIn}
                </span>
                <span className="text-sm text-muted-foreground">
                  / {total} przyszło
                </span>
              </div>
              {total > 0 && (
                <p className="text-xs text-muted-foreground">
                  <span className="font-medium text-emerald-700 dark:text-emerald-400">{progressPct}%</span>
                  {" · "}
                  {absent === 0 ? "wszyscy na miejscu" : `czeka jeszcze ${absent}`}
                </p>
              )}
            </div>

            {/* Akcje: na telefonie pełna szerokość, od sm po prawej */}
            <div className="flex w-full flex-wrap items-center gap-2 sm:ml-auto sm:w-auto">
              <Button
                onClick={() => setScannerOpen(true)}
                disabled={linkInactive}
                className="flex-1 sm:flex-none"
                data-tour="reception-scan"
              >
                <QrCode className="size-4" />
                Skanuj QR
              </Button>
              {receptionLinkSlot && <span data-tour="reception-link" className="inline-flex">{receptionLinkSlot}</span>}
            </div>
          </div>

          {/* Pasek postępu */}
          {total > 0 && (
            <div
              className="h-2 overflow-hidden rounded-full bg-muted"
              role="progressbar"
              aria-label="Zameldowani"
              aria-valuemin={0}
              aria-valuemax={total}
              aria-valuenow={checkedIn}
            >
              <div
                className="h-full rounded-full bg-emerald-500 transition-all duration-300"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          )}

          {linkInactive && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-red-800"
            >
              <AlertCircle className="mt-0.5 size-4 shrink-0" />
              <div>
                <p className="text-sm font-semibold">{RECEPTION_LINK_INACTIVE_TITLE}</p>
                <p className="text-xs">{RECEPTION_LINK_INACTIVE_MESSAGE}</p>
              </div>
            </div>
          )}
          {!linkInactive && actionError && (
            <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">
              {actionError}
            </p>
          )}
        </div>

        {/* Rząd 2: szukajka + filtr */}
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="relative flex-1" data-tour="reception-search">
            <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              placeholder="Szukaj po nazwisku…"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setVisibleLimit(RECEPTION_ROWS_STEP);
              }}
              className="h-10 rounded-xl bg-card pl-9"
            />
          </div>
          <div className="inline-flex shrink-0 rounded-xl border bg-card p-1" role="group" aria-label="Filtr listy" data-tour="reception-filter">
            {FILTER_BTNS.map((btn) => (
              <button
                key={btn.value}
                type="button"
                onClick={() => {
                  setFilter(btn.value);
                  setVisibleLimit(RECEPTION_ROWS_STEP);
                }}
                aria-pressed={filter === btn.value}
                className={`flex-1 rounded-lg px-3 py-1.5 text-sm font-medium whitespace-nowrap transition-colors ${
                  filter === btn.value
                    ? "bg-primary text-primary-foreground shadow-sm"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground"
                }`}
              >
                {btn.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* ── Lista uczestników (przewija się razem ze stroną) ── */}
      <div className="flex flex-col gap-1.5 px-4 pt-1 pb-4">
        {filtered.length === 0 && (
          <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed py-10 text-muted-foreground">
            <Users className="size-8 opacity-40" />
            <p className="text-sm">Brak wyników</p>
          </div>
        )}
        {visible.map((a) => {
          const name =
            [a.first_name, a.last_name].filter(Boolean).join(" ") || "Uczestnik";
          const isBusy = busyId === a.id && pending;
          const present = a.checked_in_at !== null;
          const initials =
            [a.first_name, a.last_name]
              .map((part) => part?.trim()[0] ?? "")
              .join("")
              .toUpperCase() || "?";
          return (
            <div
              key={a.id}
              className={`flex items-center gap-3 rounded-lg border bg-card px-3 py-2.5 transition-colors sm:px-4 ${
                present ? "border-emerald-200 bg-emerald-50/50 dark:border-emerald-900 dark:bg-emerald-950/20" : ""
              }`}
            >
              <span
                aria-hidden="true"
                className={`flex size-9 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${
                  present
                    ? "bg-emerald-500 text-white"
                    : "bg-muted text-muted-foreground"
                }`}
              >
                {present ? <Check className="size-4" /> : initials}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{name}</p>
                <p className="truncate text-xs text-muted-foreground">
                  {a.checked_in_at ? (
                    <span className="font-medium text-emerald-700 dark:text-emerald-400">
                      Na miejscu od{" "}
                      {new Date(a.checked_in_at).toLocaleTimeString("pl-PL", {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </span>
                  ) : null}
                  {a.checked_in_at && a.company ? " · " : null}
                  {a.company}
                </p>
              </div>
              {badgeLabelAction && (
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => setLabelFor(a.id)}
                  className="shrink-0 text-muted-foreground"
                  aria-label={`Drukuj identyfikator: ${name}`}
                  title="Drukuj identyfikator"
                >
                  <Printer className="size-4" />
                </Button>
              )}
              {present ? (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => handleUndo(a.id)}
                  disabled={isBusy || linkInactive}
                  className="shrink-0 text-muted-foreground"
                  aria-label="Cofnij zameldowanie"
                >
                  <Undo2 className="size-4" />
                  <span className="max-sm:sr-only">Cofnij</span>
                </Button>
              ) : (
                <Button
                  size="sm"
                  onClick={() => handleCheckIn(a.id)}
                  disabled={isBusy || linkInactive}
                  className="shrink-0 rounded-full bg-emerald-700 px-4 text-white hover:bg-emerald-800"
                >
                  <Check className="size-4" />
                  Zamelduj
                </Button>
              )}
            </div>
          );
        })}
        {hiddenCount > 0 && (
          <Button
            variant="outline"
            onClick={() => setVisibleLimit((n) => n + RECEPTION_ROWS_STEP)}
            className="mt-1 self-center"
          >
            Pokaż kolejne ({Math.min(hiddenCount, RECEPTION_ROWS_STEP)})
          </Button>
        )}
      </div>

      {labelFor && badgeLabelAction && (
        <BadgeLabelDialog
          attendeeId={labelFor}
          loadLabel={badgeLabelAction}
          onClose={() => setLabelFor(null)}
        />
      )}

      {/* Overlay skanera QR */}
      {scannerOpen && (
        <QrScanner
          onScan={handleScan}
          onClose={() => setScannerOpen(false)}
        />
      )}
    </div>
  );
}

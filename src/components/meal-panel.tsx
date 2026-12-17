"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { AlertCircle, Check, QrCode, Search, Undo2, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { QrScanner } from "@/components/qr-scanner";
import type { MealAttendee } from "@/lib/meals-shared";
import type { CheckInResult } from "@/lib/reception";
import { isLinkInactive, RECEPTION_LINK_INACTIVE_TITLE } from "@/lib/reception-feedback";
import { checkInTimestamp, removeRow, staleRowMessage } from "@/lib/reception-rows";
import { fetchPresence, type PresenceRequest } from "@/lib/staff-presence-shared";

type Filter = "all" | "redeemed" | "waiting";

/** Napisy panelu: domyślnie posiłek; dodatkowe wejścia (np. bankiet) podają własne. */
export type PanelLabels = {
  counter: string;
  done: string;
  waiting: string;
  action: string;
  undo: string;
  scanSuccess: string;
  scanAlready: string;
  scanNotApproved: string;
  scanNoAccess: string;
  empty: string;
};

const MEAL_LABELS: PanelLabels = {
  counter: "wydano",
  done: "Wydane",
  waiting: "Jeszcze nie",
  action: "Wydaj",
  undo: "Cofnij wydanie",
  scanSuccess: "Wydano",
  scanAlready: "Już odebrano",
  scanNotApproved: "Bilet nieważny",
  scanNoAccess: "Brak uprawnienia",
  empty: "Brak wyników",
};

/** Ile wierszy renderujemy naraz (lista może mieć tysiące osób; szukanie działa na całej). */
const PAGE = 100;
/** Co ile dociągamy stan z innych stanowisk (tylko przy widocznej karcie). */
const SYNC_MS = 20_000;

const ACTION_ERROR = "Nie udało się zapisać. Sprawdź internet i spróbuj ponownie.";
const LINK_INACTIVE_MESSAGE =
  "Ten link obsługi wygasł lub został wyłączony przez organizatora. Poproś organizatora o nowy link.";

interface MealPanelProps {
  mealName: string;
  attendees: MealAttendee[];
  redeemByQrAction: (checkInToken: string) => Promise<CheckInResult>;
  redeemByIdAction: (attendeeId: string) => Promise<CheckInResult>;
  undoAction: (attendeeId: string) => Promise<void>;
  /**
   * Stan wydań / wejść z trasy /api/staff-presence (synchronizacja między stanowiskami);
   * brak = bez synchronizacji.
   */
  presenceRequest?: PresenceRequest;
  /** Adres trasy obecności; linki obsługi podają trasę w ścieżce wydarzenia (działa też pod subdomeną i własną domeną). */
  presenceUrl?: string;
  labels?: Partial<PanelLabels>;
  /** Klasa CSS `top-*` dla przyklejonego nagłówka */
  stickyTopClass: string;
  /** Tło przyklejonego nagłówka — takie jak tło strony. */
  stickyBgClass?: string;
}


/** Zapis czasu lokalnej zmiany wiersza (wołane tylko z obsługi akcji, nie w renderze). */
function markLocalEdit(edits: Map<string, number>, id: string) {
  edits.set(id, Date.now());
}

const timeLabel = (iso: string) =>
  new Date(iso).toLocaleTimeString("pl-PL", { hour: "2-digit", minute: "2-digit" });

export function MealPanel({
  mealName,
  attendees,
  redeemByQrAction,
  redeemByIdAction,
  undoAction,
  presenceRequest,
  presenceUrl,
  labels: labelOverrides,
  stickyTopClass,
  stickyBgClass = "bg-background",
}: MealPanelProps) {
  const labels = { ...MEAL_LABELS, ...labelOverrides };
  const filterBtns: { value: Filter; label: string }[] = [
    { value: "all", label: "Wszyscy" },
    { value: "redeemed", label: labels.done },
    { value: "waiting", label: labels.waiting },
  ];
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [limit, setLimit] = useState(PAGE);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Link obsługi wyłączony w trakcie zmiany — komunikat i koniec synchronizacji.
  const [linkInactive, setLinkInactive] = useState(false);

  // Lista w stanie lokalnym: akcje nie odświeżają strony, wiersz zmieniamy z wyniku akcji.
  // Nowa lista z serwera (nawigacja, odświeżenie strony) zastępuje stan lokalny.
  const [rows, setRows] = useState(attendees);
  const [sourceAttendees, setSourceAttendees] = useState(attendees);
  if (sourceAttendees !== attendees) {
    setSourceAttendees(attendees);
    setRows(attendees);
  }
  // Kiedy wiersz zmienił się lokalnie: synchronizacja rozpoczęta wcześniej go nie nadpisze.
  const lastLocalEdit = useRef(new Map<string, number>());
  // Ile akcji obsługi (skan, wydanie, cofnięcie) właśnie trwa — wtedy nie zaczynamy synchronizacji.
  const actionsInFlight = useRef(0);

  function setRedeemedAt(id: string, redeemedAt: string | null, name?: string) {
    markLocalEdit(lastLocalEdit.current, id);
    setRows((prev) => {
      const i = prev.findIndex((r) => r.id === id);
      if (i === -1) {
        // Osoba spoza listy (np. dopisana po załadowaniu strony): dokładamy wiersz z wyniku skanu.
        if (redeemedAt === null || name === undefined) return prev;
        return [...prev, { id, first_name: name, last_name: null, company: null, redeemed_at: redeemedAt }];
      }
      if (prev[i].redeemed_at === redeemedAt) return prev;
      const next = prev.slice();
      next[i] = { ...prev[i], redeemed_at: redeemedAt };
      return next;
    });
  }

  function applyResult(result: CheckInResult) {
    if (isLinkInactive(result)) {
      setLinkInactive(true);
      return;
    }
    // „Już odebrano” bez godziny z serwera zostawia wiersz bez zmian.
    const at = checkInTimestamp(result, new Date().toISOString());
    if (at === null || !result.ok || !result.attendeeId) return;
    setRedeemedAt(result.attendeeId, at, result.name);
  }

  // Wydanie z listy: lista nie odświeża się po akcjach, więc osoba spoza zatwierdzonych albo bez
  // uprawnienia znika z listy z komunikatem (zamiast przycisku, który nic nie robi).
  function applyListResult(attendeeId: string, result: CheckInResult) {
    const stale = staleRowMessage(result);
    if (!stale) {
      applyResult(result.ok ? { ...result, attendeeId: result.attendeeId ?? attendeeId } : result);
      return;
    }
    markLocalEdit(lastLocalEdit.current, attendeeId);
    setRows((prev) => removeRow(prev, attendeeId));
    setError(stale);
  }

  async function handleScan(checkInToken: string): Promise<CheckInResult> {
    actionsInFlight.current += 1;
    try {
      const result = await redeemByQrAction(checkInToken);
      applyResult(result);
      return result;
    } finally {
      actionsInFlight.current -= 1;
    }
  }

  // Synchronizacja między stanowiskami: lekki stan (kto i o której) co SYNC_MS przy widocznej karcie
  // i od razu po powrocie na kartę. Zwykłe żądanie (nie akcja serwera), więc nie blokuje skanu;
  // gdy akcja obsługi właśnie trwa, cykl pomijamy. Błąd pomijamy po cichu — następna próba za chwilę.
  // Zależność po treści żądania — nowy obiekt propa przy każdym renderze serwera nie restartuje cyklu.
  const presenceKey = presenceRequest ? JSON.stringify(presenceRequest) : null;
  useEffect(() => {
    if (!presenceKey || linkInactive) return;
    const request = JSON.parse(presenceKey) as PresenceRequest;
    const controller = new AbortController();
    let inFlight = false;

    async function sync() {
      if (inFlight || actionsInFlight.current > 0 || document.visibilityState !== "visible") return;
      inFlight = true;
      const startedAt = Date.now();
      try {
        const result = await fetchPresence(request, controller.signal, presenceUrl);
        if (controller.signal.aborted || !result) return;
        if (isLinkInactive(result)) {
          setLinkInactive(true);
          return;
        }
        if (!result.ok) return;
        const present = new Map(result.present);
        const editedLocally = new Set<string>();
        for (const [id, at] of lastLocalEdit.current) if (at >= startedAt) editedLocally.add(id);
        setRows((prev) => {
          let changed = false;
          const next = prev.map((r) => {
            if (editedLocally.has(r.id)) return r;
            const redeemedAt = present.get(r.id) ?? null;
            if (redeemedAt === r.redeemed_at) return r;
            changed = true;
            return { ...r, redeemed_at: redeemedAt };
          });
          return changed ? next : prev;
        });
      } catch {
        // Cicho: brak sieci albo chwilowy błąd bazy — lista działa dalej na stanie lokalnym.
      } finally {
        inFlight = false;
      }
    }

    const timer = setInterval(sync, SYNC_MS);
    const onVisibility = () => {
      if (document.visibilityState === "visible") void sync();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      controller.abort();
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [presenceKey, presenceUrl, linkInactive]);

  const redeemed = rows.filter((a) => a.redeemed_at !== null).length;

  const filtered = useMemo(() => {
    const q = search.toLowerCase().trim();
    return rows.filter((a) => {
      if (filter === "redeemed" && !a.redeemed_at) return false;
      if (filter === "waiting" && a.redeemed_at) return false;
      if (!q) return true;
      const name = `${a.first_name ?? ""} ${a.last_name ?? ""}`.toLowerCase();
      return name.includes(q) || (a.company ?? "").toLowerCase().includes(q);
    });
  }, [rows, filter, search]);
  const visible = filtered.slice(0, limit);
  const hidden = filtered.length - visible.length;

  function run(attendeeId: string, action: () => Promise<void>) {
    setBusyId(attendeeId);
    setError(null);
    actionsInFlight.current += 1;
    startTransition(async () => {
      try {
        await action();
      } catch {
        setError(ACTION_ERROR);
      } finally {
        actionsInFlight.current -= 1;
      }
      setBusyId(null);
    });
  }

  const total = rows.length;
  const pct = total > 0 ? Math.round((redeemed / total) * 100) : 0;

  return (
    <div>
      <div className={`sticky ${stickyTopClass} ${stickyBgClass} z-10 flex flex-col gap-3 px-4 pt-3 pb-3`}>
        <div className="flex flex-col gap-3 rounded-2xl border bg-card p-4 shadow-sm">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
            <div className="flex min-w-0 flex-col gap-0.5">
              <div className="flex items-baseline gap-1.5">
                <span className="text-3xl font-bold tabular-nums leading-none tracking-tight">{redeemed}</span>
                <span className="text-sm text-muted-foreground">/ {total} {labels.counter}</span>
              </div>
              {total > 0 && (
                <p className="text-xs text-muted-foreground">
                  <span className="font-medium text-emerald-700 dark:text-emerald-400">{pct}%</span>
                  {" · "}
                  {total - redeemed === 0 ? "komplet" : `czeka jeszcze ${total - redeemed}`}
                </p>
              )}
            </div>
            <Button
              className="w-full sm:ml-auto sm:w-auto"
              onClick={() => setScannerOpen(true)}
              disabled={linkInactive}
            >
              <QrCode className="size-4" />
              Skanuj QR
            </Button>
          </div>
          {total > 0 && (
            <div className="h-2 overflow-hidden rounded-full bg-muted" aria-hidden="true">
              <div
                className="h-full rounded-full bg-emerald-500 transition-all duration-300"
                style={{ width: `${pct}%` }}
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
                <p className="text-xs">{LINK_INACTIVE_MESSAGE}</p>
              </div>
            </div>
          )}
        </div>

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              placeholder="Szukaj po nazwisku…"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setLimit(PAGE);
              }}
              className="h-10 rounded-xl bg-card pl-9"
            />
          </div>
          <div className="inline-flex shrink-0 rounded-xl border bg-card p-1" role="group" aria-label="Filtr listy">
            {filterBtns.map((btn) => (
              <button
                key={btn.value}
                type="button"
                onClick={() => {
                  setFilter(btn.value);
                  setLimit(PAGE);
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

      <div className="flex flex-col gap-1.5 px-4 pt-1 pb-4">
        {!linkInactive && error && (
          <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">
            {error}
          </p>
        )}
        {filtered.length === 0 && (
          <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed py-10 text-muted-foreground">
            <Users className="size-8 opacity-40" />
            <p className="text-sm">{labels.empty}</p>
          </div>
        )}
        {visible.map((a) => {
          const name = [a.first_name, a.last_name].filter(Boolean).join(" ") || "Uczestnik";
          const isBusy = busyId === a.id && pending;
          const done = a.redeemed_at !== null;
          const initials =
            [a.first_name, a.last_name]
              .map((part) => part?.trim()[0] ?? "")
              .join("")
              .toUpperCase() || "?";
          return (
            <div
              key={a.id}
              className={`flex items-center gap-3 rounded-lg border bg-card px-3 py-2.5 sm:px-4 ${
                done ? "border-emerald-200 bg-emerald-50/50 dark:border-emerald-900 dark:bg-emerald-950/20" : ""
              }`}
            >
              <span
                aria-hidden="true"
                className={`flex size-9 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${
                  done ? "bg-emerald-500 text-white" : "bg-muted text-muted-foreground"
                }`}
              >
                {done ? <Check className="size-4" /> : initials}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{name}</p>
                <p className="flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
                  {a.redeemed_at && (
                    <span className="shrink-0 font-medium text-emerald-700 tabular-nums dark:text-emerald-400">
                      {timeLabel(a.redeemed_at)}
                    </span>
                  )}
                  {a.redeemed_at && a.company && <span aria-hidden="true">·</span>}
                  {a.company && <span className="truncate">{a.company}</span>}
                </p>
              </div>
              {done ? (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() =>
                    run(a.id, async () => {
                      await undoAction(a.id);
                      setRedeemedAt(a.id, null);
                    })
                  }
                  disabled={isBusy || linkInactive}
                  className="shrink-0 text-muted-foreground"
                  aria-label={`${labels.undo}: ${name}`}
                >
                  <Undo2 className="size-4" />
                  <span className="max-sm:sr-only">Cofnij</span>
                </Button>
              ) : (
                <Button
                  size="sm"
                  onClick={() => run(a.id, async () => applyListResult(a.id, await redeemByIdAction(a.id)))}
                  disabled={isBusy || linkInactive}
                  className="shrink-0 rounded-full bg-emerald-700 px-4 text-white hover:bg-emerald-800"
                >
                  <Check className="size-4" />
                  {labels.action}
                </Button>
              )}
            </div>
          );
        })}
        {hidden > 0 && (
          <Button variant="outline" className="mt-1 self-center" onClick={() => setLimit((n) => n + PAGE)}>
            Pokaż kolejne ({Math.min(PAGE, hidden)})
          </Button>
        )}
      </div>

      {scannerOpen && (
        <QrScanner
          onScan={handleScan}
          onClose={() => setScannerOpen(false)}
          title={mealName}
          successLabel={labels.scanSuccess}
          alreadyLabel={labels.scanAlready}
          notApprovedLabel={labels.scanNotApproved}
          noAccessLabel={labels.scanNoAccess}
        />
      )}
    </div>
  );
}

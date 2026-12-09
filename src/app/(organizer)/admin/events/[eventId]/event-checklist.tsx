"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, ChevronDown, ExternalLink, RotateCcw, Wand2 } from "lucide-react";
import { checklistHiddenKey, checklistStartsExpanded, type Checklist } from "@/lib/event-checklist";
import { describeSetupProfile, type SetupProfile } from "@/lib/setup-profile";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { SetupWizard } from "./setup-wizard";

/** Zapamiętane w przeglądarce: zachęta „Dopasuj plan” (mrugnięcie) już pokazana. */
const planHintKey = (eventId: string) => `eventro:plan-hint:${eventId}`;

/** Zdarzenie okna: przywrócenie checklisty (gdy checklista i przycisk są na jednej stronie). */
const RESTORE_EVENT = "eventro:checklist-restore";

function readHidden(eventId: string): boolean {
  try {
    return window.localStorage.getItem(checklistHiddenKey(eventId)) === "1";
  } catch {
    return false; // localStorage niedostępny → checklista po prostu się pokazuje
  }
}

function writeHidden(eventId: string, hidden: boolean) {
  try {
    if (hidden) window.localStorage.setItem(checklistHiddenKey(eventId), "1");
    else window.localStorage.removeItem(checklistHiddenKey(eventId));
  } catch {
    // brak dostępu do localStorage — ukrycie działa tylko do odświeżenia strony
  }
}

/**
 * Checklista startowa wydarzenia (tylko panel organizatora). Zwinięta: pasek „Przygotuj
 * wydarzenie · X z Y kroków” z postępem; rozwinięta: kroki z opisem, ✓ i „Przejdź”.
 * Ukrycie zapamiętywane w localStorage (bez zmian w bazie), przywracane w Ustawieniach (→ Pulpit).
 * Kreator scenariuszy („Dopasuj plan”) zamienia listę ogólną na plan według odpowiedzi.
 */
export function EventChecklist({
  eventId,
  checklist,
  setup,
}: {
  eventId: string;
  checklist: Checklist;
  setup: {
    /** Zapisane odpowiedzi albo null (lista ogólna). */
    profile: SetupProfile | null;
    /** Podpowiedź odpowiedzi z danych wydarzenia (gdy kreator nie był wypełniony). */
    suggested: SetupProfile;
    siteUrl: string | null;
    /** Otwórz kreator od razu (nowe wydarzenie: ?kreator=1). */
    autoOpen?: boolean;
  };
}) {
  // null = jeszcze nie wiemy (localStorage dostępny dopiero w przeglądarce) — bez mignięcia.
  const [hidden, setHidden] = useState<boolean | null>(null);
  const [expanded, setExpanded] = useState(() => checklistStartsExpanded(checklist));
  const [confirmHide, setConfirmHide] = useState(false);
  const [wizardOpen, setWizardOpen] = useState(Boolean(setup.autoOpen));
  // Pierwsze wejście na pulpit bez dopasowanego planu: przycisk „Dopasuj plan” mruga dwa razy.
  const [blink, setBlink] = useState(false);
  const shouldBlink = !setup.profile && !setup.autoOpen;
  useEffect(() => {
    if (!shouldBlink) return;
    const key = planHintKey(eventId);
    try {
      if (window.localStorage.getItem(key) === "1") return;
      window.localStorage.setItem(key, "1");
    } catch {
      return;
    }
    const frame = window.requestAnimationFrame(() => setBlink(true));
    return () => window.cancelAnimationFrame(frame);
  }, [eventId, shouldBlink]);

  useEffect(() => {
    const sync = () => setHidden(readHidden(eventId));
    const frame = window.requestAnimationFrame(sync);
    const onRestore = () => {
      setHidden(false);
      setExpanded(true);
    };
    window.addEventListener(RESTORE_EVENT, onRestore);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener(RESTORE_EVENT, onRestore);
    };
  }, [eventId]);

  const wizard = (
    <SetupWizard
      eventId={eventId}
      open={wizardOpen}
      onOpenChange={setWizardOpen}
      initial={setup.profile ?? setup.suggested}
      initialSiteUrl={setup.siteUrl}
      firstRun={Boolean(setup.autoOpen)}
    />
  );
  if (hidden !== false) return wizard;

  const { steps, done, total, complete } = checklist;
  const bodyId = `checklist-${eventId}`;

  function hide() {
    writeHidden(eventId, true);
    setHidden(true);
    setConfirmHide(false);
  }

  return (
    <Card className="gap-0 overflow-hidden py-0">
      <div className="flex min-w-0 items-center gap-3 px-4 py-3">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium">
            {complete ? "Wszystko gotowe 🎉" : "Przygotuj wydarzenie"}
            <span className="font-normal text-muted-foreground">
              {" "}· {done} z {total} {total === 1 ? "kroku" : "kroków"}
            </span>
          </p>
          {setup.profile && (
            <p className="mt-0.5 truncate text-xs text-muted-foreground">Plan: {describeSetupProfile(setup.profile)}</p>
          )}
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
            <div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${(done / total) * 100}%` }} />
          </div>
        </div>
        <Button
          type="button"
          size="sm"
          className={cn("min-h-11 shrink-0", blink && "attention-blink")}
          onClick={() => setWizardOpen(true)}
        >
          <Wand2 aria-hidden="true" />
          <span className="max-sm:sr-only">{setup.profile ? "Zmień plan" : "Dopasuj plan"}</span>
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-11 shrink-0"
          aria-expanded={expanded}
          aria-controls={bodyId}
          aria-label={expanded ? "Zwiń checklistę" : "Rozwiń checklistę"}
          onClick={() => setExpanded((v) => !v)}
        >
          <ChevronDown className={cn("size-5 transition-transform", expanded && "rotate-180")} />
        </Button>
      </div>

      {expanded && (
        <div id={bodyId} className="border-t">
          {!setup.profile && (
            <div className="flex flex-wrap items-center gap-3 border-b bg-primary/5 px-4 py-3">
              <Wand2 className="size-5 shrink-0 text-primary" aria-hidden="true" />
              <p className="min-w-0 flex-1 text-sm">
                <span className="font-medium">Odpowiedz na 4 pytania</span>
                <span className="text-muted-foreground">
                  {" "}(strona, zapisy, agenda, dodatki), a lista pokaże tylko to, czego potrzebujesz.
                </span>
              </p>
              <Button type="button" size="sm" className="min-h-11" onClick={() => setWizardOpen(true)}>
                Dopasuj plan
              </Button>
            </div>
          )}
          <ul className="divide-y">
            {steps.map((s) => (
              <li key={s.key} className="flex min-w-0 flex-wrap items-center gap-3 px-4 py-3">
                <span
                  className={cn(
                    "flex size-7 shrink-0 items-center justify-center rounded-full border",
                    s.done ? "border-primary bg-primary text-primary-foreground" : "text-muted-foreground",
                  )}
                  aria-hidden
                >
                  {s.done && <Check className="size-4" />}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium">
                    {s.title}
                    {s.optional && <span className="font-normal text-muted-foreground"> (opcjonalnie)</span>}
                    <span className="sr-only">{s.done ? ", zrobione" : ", do zrobienia"}</span>
                  </p>
                  <p className="text-xs text-muted-foreground">{s.description}</p>
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  {s.extraLink && (
                    <Button asChild variant="ghost" size="sm" className="min-h-11">
                      <a href={s.extraLink.href} target="_blank" rel="noopener noreferrer">
                        <ExternalLink /> {s.extraLink.label}
                      </a>
                    </Button>
                  )}
                  <Button asChild variant={s.done ? "ghost" : "outline"} size="sm" className="min-h-11">
                    <Link href={s.href}>Przejdź</Link>
                  </Button>
                </div>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap items-center gap-2 border-t px-4 py-3 text-sm">
            {confirmHide ? (
              <>
                <span className="text-muted-foreground">Możesz ją przywrócić w Ustawieniach.</span>
                <Button type="button" size="sm" className="min-h-11" onClick={hide}>
                  Ukryj
                </Button>
                <Button type="button" size="sm" variant="ghost" className="min-h-11" onClick={() => setConfirmHide(false)}>
                  Anuluj
                </Button>
              </>
            ) : (
              <Button type="button" size="sm" variant="ghost" className="min-h-11" onClick={() => setConfirmHide(true)}>
                Ukryj checklistę
              </Button>
            )}
          </div>
        </div>
      )}
      {wizard}
    </Card>
  );
}

/** Ustawienia → Ogólne: przywrócenie ukrytej checklisty i przejście na Pulpit (widoczne tylko, gdy jest ukryta). */
export function ChecklistRestoreButton({ eventId }: { eventId: string }) {
  const router = useRouter();
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => setHidden(readHidden(eventId)));
    return () => window.cancelAnimationFrame(frame);
  }, [eventId]);

  if (!hidden) return null;
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className="min-h-11 w-fit"
      onClick={() => {
        writeHidden(eventId, false);
        setHidden(false);
        window.dispatchEvent(new Event(RESTORE_EVENT));
        router.push(`/admin/events/${eventId}`);
      }}
    >
      <RotateCcw /> Pokaż checklistę na Pulpicie
    </Button>
  );
}

"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  CalendarDays,
  Check,
  Globe,
  Handshake,
  LayoutTemplate,
  Network,
  ShieldCheck,
  Target,
  Ticket,
  UserPlus,
  UtensilsCrossed,
  DoorOpen,
  XCircle,
  type LucideIcon,
} from "lucide-react";
import { computeEventPlan } from "@/lib/event-checklist";
import { TOUR_START_EVENT, tourDoneKey } from "@/lib/event-tour";
import type { EntryMode, OnsiteOption, SetupProfile, SiteMode } from "@/lib/setup-profile";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogActions, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { saveSetupProfile } from "./setup-actions";

type Choice<T> = { value: T; icon: LucideIcon; title: string; description: string };

const SITE_CHOICES: Choice<SiteMode>[] = [
  {
    value: "eventro",
    icon: LayoutTemplate,
    title: "Strona w Eventro",
    description: "Zbudujesz ją w panelu: opis, agenda, prelegenci, partnerzy i rejestracja w jednym miejscu.",
  },
  {
    value: "own",
    icon: Globe,
    title: "Mam własną stronę",
    description: "Na swojej stronie osadzisz formularz rejestracji, agendę i prelegentów. Eventro obsłuży bilety, aplikację uczestnika i dzień wydarzenia.",
  },
];

const ENTRY_CHOICES: Choice<EntryMode>[] = [
  { value: "free", icon: UserPlus, title: "Bezpłatna rejestracja", description: "Każdy, kto się zapisze, od razu dostaje bilet z kodem QR." },
  { value: "approval", icon: ShieldCheck, title: "Rejestracja z akceptacją", description: "Zatwierdzasz zgłoszenia, zanim uczestnik dostanie bilet." },
  { value: "tickets", icon: Ticket, title: "Bilety", description: "Typy biletów, płatne lub bezpłatne, z limitem miejsc." },
];

const PROGRAM_CHOICES: Choice<boolean>[] = [
  {
    value: true,
    icon: CalendarDays,
    title: "Tak, jest agenda",
    description: "Sesje i prelegenci. Uczestnicy ułożą Moją agendę, zobaczą „Teraz trwa” i zadadzą pytania.",
  },
  { value: false, icon: XCircle, title: "Nie, bez programu", description: "Np. spotkanie networkingowe albo impreza bez sesji." },
];

type Extra = "partners" | "gamification" | "mixer" | OnsiteOption;
const EXTRA_CHOICES: Choice<Extra>[] = [
  { value: "partners", icon: Handshake, title: "Partnerzy i wystawcy", description: "Wizytówki, stoiska i zbieranie kontaktów." },
  { value: "gamification", icon: Target, title: "Grywalizacja", description: "Zadania za punkty, ranking i nagrody." },
  { value: "mixer", icon: Network, title: "Business Mixer", description: "Rundy rozmów w dopasowanych parach lub grupach." },
  { value: "meals", icon: UtensilsCrossed, title: "Posiłki", description: "Wydawanie posiłków na kod QR." },
  { value: "zones", icon: DoorOpen, title: "Strefy wejścia", description: "Np. VIP lub warsztaty z osobną listą wstępu." },
];

const QUESTIONS = [
  { title: "Gdzie uczestnicy znajdą informacje o wydarzeniu?", hint: "Od tego zależy, czy budujesz stronę w Eventro." },
  { title: "Jak uczestnicy się zapisują?", hint: "Ustawienie zmienisz później w każdej chwili." },
  { title: "Czy wydarzenie ma program?", hint: "Agenda włącza funkcje aplikacji uczestnika w dniu wydarzenia." },
  { title: "Co jeszcze będzie na wydarzeniu?", hint: "Zaznacz wszystko, co pasuje. Recepcja, identyfikatory i wymiana kontaktów działają zawsze." },
  { title: "Twój plan przygotowań", hint: "Na pulpicie zobaczysz te kroki z postępem. Kreator otworzysz ponownie w każdej chwili." },
];

function ChoiceCard<T>({
  choice,
  selected,
  onSelect,
  multi = false,
}: {
  choice: Choice<T>;
  selected: boolean;
  onSelect: () => void;
  multi?: boolean;
}) {
  const Icon = choice.icon;
  return (
    <button
      type="button"
      role={multi ? "checkbox" : "radio"}
      aria-checked={selected}
      onClick={onSelect}
      className={cn(
        "flex w-full items-start gap-3 rounded-xl border p-3 text-left transition-colors",
        selected ? "border-primary bg-primary/5 ring-1 ring-primary" : "hover:bg-muted/60",
      )}
    >
      <span
        className={cn(
          "flex size-9 shrink-0 items-center justify-center rounded-lg",
          selected ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground",
        )}
      >
        <Icon className="size-4" aria-hidden="true" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium">{choice.title}</span>
        <span className="block text-xs text-muted-foreground">{choice.description}</span>
      </span>
      {selected && <Check className="mt-1 size-4 shrink-0 text-primary" aria-hidden="true" />}
    </button>
  );
}

/** Po kreatorze otwartym przy nowym wydarzeniu: przewodnik po panelu, jeśli nie był jeszcze oglądany. */
function startPanelTourIfNew() {
  try {
    if (navigator.webdriver || window.localStorage.getItem(tourDoneKey("panel")) === "1") return;
  } catch {
    return;
  }
  window.setTimeout(() => window.dispatchEvent(new CustomEvent(TOUR_START_EVENT, { detail: "panel" })), 300);
}

/**
 * Kreator scenariuszy: 4 pytania (strona, zapisy, program, dodatki) i podsumowanie z planem.
 * Zapis ustawia profil wydarzenia, adres własnej strony i akceptację zgłoszeń.
 */
export function SetupWizard({
  eventId,
  open,
  onOpenChange,
  initial,
  initialSiteUrl,
  firstRun = false,
}: {
  eventId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initial: SetupProfile;
  initialSiteUrl: string | null;
  /** Kreator otwarty sam przy nowym wydarzeniu — po zamknięciu startuje przewodnik po panelu. */
  firstRun?: boolean;
}) {
  const router = useRouter();
  const [step, setStep] = useState(0);
  const [profile, setProfile] = useState<SetupProfile>(initial);
  const [siteUrl, setSiteUrl] = useState(initialSiteUrl ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const last = QUESTIONS.length - 1;

  const set = (patch: Partial<SetupProfile>) => setProfile((p) => ({ ...p, ...patch }));
  const extraOn = (e: Extra) =>
    e === "meals" || e === "zones" ? profile.onsite.includes(e) : profile[e];
  const toggleExtra = (e: Extra) => {
    if (e === "meals" || e === "zones") {
      set({ onsite: profile.onsite.includes(e) ? profile.onsite.filter((o) => o !== e) : [...profile.onsite, e] });
    } else {
      set({ [e]: !profile[e] } as Partial<SetupProfile>);
    }
  };

  const canContinue = step !== 0 || profile.site === "eventro" || siteUrl.trim().length > 0;

  const plan = computeEventPlan(
    {
      eventId,
      status: "draft",
      startsAt: null,
      endsAt: null,
      location: null,
      logoUrl: null,
      primaryColor: null,
      registrationOpen: false,
      ticketTypes: 0,
      sessions: 0,
      speakers: 0,
      partners: 0,
      publicUrl: "",
    },
    profile,
  );
  const settingChanges = [
    profile.site === "own" ? `Adres Twojej strony: ${siteUrl.trim()}` : null,
    profile.entry === "approval" ? "Włączymy akceptację zgłoszeń." : profile.entry === "free" ? "Zgłoszenia nie będą wymagały akceptacji." : null,
  ].filter(Boolean) as string[];

  function close() {
    onOpenChange(false);
    setStep(0);
    if (firstRun) startPanelTourIfNew();
  }

  function save() {
    setError(null);
    startTransition(async () => {
      const result = await saveSetupProfile(eventId, profile, siteUrl);
      if (!result.ok) {
        setError(result.message);
        if (profile.site === "own" && /adres/i.test(result.message)) setStep(0);
        return;
      }
      close();
      router.refresh();
    });
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => (v ? onOpenChange(true) : close())}
    >
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <p className="text-xs font-medium text-muted-foreground">
            {step < last ? `Pytanie ${step + 1} z ${last}` : "Podsumowanie"}
          </p>
          <DialogTitle>{QUESTIONS[step].title}</DialogTitle>
          <DialogDescription>{QUESTIONS[step].hint}</DialogDescription>
        </DialogHeader>
        <div className="flex gap-1" aria-hidden="true">
          {QUESTIONS.map((_, i) => (
            <span key={i} className={cn("h-1 flex-1 rounded-full", i <= step ? "bg-primary" : "bg-muted")} />
          ))}
        </div>

        {step === 0 && (
          <div role="radiogroup" aria-label={QUESTIONS[0].title} className="flex flex-col gap-2">
            {SITE_CHOICES.map((c) => (
              <ChoiceCard key={c.value} choice={c} selected={profile.site === c.value} onSelect={() => set({ site: c.value })} />
            ))}
            {profile.site === "own" && (
              <div className="flex flex-col gap-1.5 pt-1">
                <Label htmlFor="wizard_site_url">Adres Twojej strony wydarzenia</Label>
                <Input
                  id="wizard_site_url"
                  type="url"
                  inputMode="url"
                  placeholder="https://twojafirma.pl/wydarzenie"
                  value={siteUrl}
                  onChange={(e) => setSiteUrl(e.target.value)}
                />
              </div>
            )}
          </div>
        )}
        {step === 1 && (
          <div role="radiogroup" aria-label={QUESTIONS[1].title} className="flex flex-col gap-2">
            {ENTRY_CHOICES.map((c) => (
              <ChoiceCard key={c.value} choice={c} selected={profile.entry === c.value} onSelect={() => set({ entry: c.value })} />
            ))}
          </div>
        )}
        {step === 2 && (
          <div role="radiogroup" aria-label={QUESTIONS[2].title} className="flex flex-col gap-2">
            {PROGRAM_CHOICES.map((c) => (
              <ChoiceCard key={String(c.value)} choice={c} selected={profile.program === c.value} onSelect={() => set({ program: c.value })} />
            ))}
          </div>
        )}
        {step === 3 && (
          <div role="group" aria-label={QUESTIONS[3].title} className="flex flex-col gap-2">
            {EXTRA_CHOICES.map((c) => (
              <ChoiceCard key={c.value} multi choice={c} selected={extraOn(c.value)} onSelect={() => toggleExtra(c.value)} />
            ))}
          </div>
        )}
        {step === last && (
          <div className="flex flex-col gap-3">
            <ol className="flex flex-col gap-1.5">
              {plan.steps.map((s, i) => (
                <li key={s.key} className="flex items-center gap-2.5 text-sm">
                  <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary">
                    {i + 1}
                  </span>
                  {s.title}
                  {s.optional && <span className="text-muted-foreground">(opcjonalnie)</span>}
                </li>
              ))}
            </ol>
            {settingChanges.length > 0 && (
              <div className="rounded-xl bg-muted/60 p-3 text-xs text-muted-foreground">
                <p className="font-medium text-foreground">Zapiszemy też w ustawieniach:</p>
                <ul className="mt-1 list-disc pl-4">
                  {settingChanges.map((c) => (
                    <li key={c}>{c}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}

        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}

        <DialogActions showCancel={false}>
          {step > 0 && (
            <Button type="button" variant="outline" onClick={() => setStep((s) => s - 1)} disabled={pending}>
              Wstecz
            </Button>
          )}
          {step < last ? (
            <Button type="button" onClick={() => setStep((s) => s + 1)} disabled={!canContinue}>
              Dalej
            </Button>
          ) : (
            <Button type="button" onClick={save} disabled={pending}>
              {pending ? "Zapisywanie..." : "Zapisz plan"}
            </Button>
          )}
        </DialogActions>
      </DialogContent>
    </Dialog>
  );
}

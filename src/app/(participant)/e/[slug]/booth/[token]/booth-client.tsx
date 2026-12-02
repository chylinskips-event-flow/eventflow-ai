"use client";

import { useActionState } from "react";
import { submitBoothVisit, type BoothActionState } from "./actions";
import { visitResultView } from "@/lib/booth-visit";
import type { Partner } from "@/lib/partners";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { HelpCircle, KeyRound, MapPin, ScanLine } from "lucide-react";
import { SectionHero } from "@/components/participant/section-hero";
import { BoothResult } from "./booth-result";

// Typ questa przekazywany do klienta — correct_id i password NIGDY nie wychodzą z serwera.
export type BoothQuestForClient =
  | { id: string; type: "booth_quiz"; title: string; points_value: number;
      question: string; options: { id: string; label: string }[] }
  | { id: string; type: "booth_password"; title: string; points_value: number }
  | { id: string; type: "booth_visit"; title: string; points_value: number }
  | null;

const LEVEL_LABELS: Record<string, string> = {
  explorer: "Explorer",
  connector: "Connector",
  ambassador: "Ambassador",
};

const initialState: BoothActionState = { status: "idle" };

export function BoothClient({
  slug,
  partnerToken,
  partner,
  quest,
  initialAttemptsUsed,
  legacyLeadConsent,
  eventName,
  bannerSrc,
  backHref,
}: {
  slug: string;
  partnerToken: string;
  partner: Pick<Partner, "id" | "name" | "logo_url" | "description" | "tier" | "booth_location">;
  quest: BoothQuestForClient;
  initialAttemptsUsed: number;
  /** Stary checkbox zgody leadowej — tylko przy wyłączonej Fazie B (PARTNER_LEADS_ENABLED). */
  legacyLeadConsent: boolean;
  eventName: string;
  bannerSrc: string | null;
  backHref: string;
}) {
  const boundAction = submitBoothVisit.bind(null, slug, partnerToken);
  const [state, formAction, isPending] = useActionState(boundAction, initialState);

  const attemptsUsed =
    state.status === "wrong_answer" ? state.attemptsUsed : initialAttemptsUsed;
  const attemptsExhausted =
    state.status === "no_attempts" || attemptsUsed >= 2;

  if (state.status === "success") {
    const view = visitResultView({ hasQuest: !!quest, pointsAwarded: state.pointsAwarded, levelUp: state.levelUp });
    return (
      <main className="mx-auto flex w-full max-w-2xl flex-col gap-5 p-4">
        <BoothResult
          title={view.title}
          points={view.points !== null ? <p className="text-3xl font-bold text-primary">+{view.points} pkt</p> : null}
          extra={
            view.showLevelUp ? (
              <p className="text-sm font-medium text-green-600 dark:text-green-400">
                Nowy poziom: {LEVEL_LABELS[state.newLevel] ?? state.newLevel}!
              </p>
            ) : null
          }
          note={`Dziękujemy za odwiedziny stoiska ${partner.name}.`}
          backHref={backHref}
        />
      </main>
    );
  }

  return (
    <main className="mx-auto flex w-full max-w-2xl flex-col gap-5 p-4">
      <SectionHero
        eyebrow={eventName}
        backgroundSrc={bannerSrc}
        callout={partner.tier ? `Partner ${partner.tier.charAt(0).toUpperCase()}${partner.tier.slice(1)}` : undefined}
        headline={partner.name}
        subtitle={partner.description ?? undefined}
        backHref={backHref}
        backLabel="Wydarzenie"
      />
      {partner.booth_location && (
        <p className="-mt-1 flex items-center gap-2 px-1 text-sm text-muted-foreground">
          <MapPin className="size-4 shrink-0 text-primary" aria-hidden="true" />
          Stoisko: <span className="font-medium text-foreground">{partner.booth_location}</span>
        </p>
      )}

      <form action={formAction} className="flex flex-col gap-4">
        {/* Quest, dla którego wyrenderowano formularz — akcja odrzuca wysyłkę, gdy bieżący jest inny */}
        <input type="hidden" name="quest_id" value={quest?.id ?? ""} />
        {!quest && (
          <Card>
            <CardContent className="flex items-center gap-3">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <ScanLine className="size-5" aria-hidden="true" />
              </span>
              <p className="text-sm">
                Jesteś przy stoisku <strong>{partner.name}</strong>? Potwierdź wizytę jednym kliknięciem.
              </p>
            </CardContent>
          </Card>
        )}
        {/* Quest UI */}
        {quest && (
          <Card>
            <CardContent className="flex flex-col gap-4">
              <div className="flex items-center gap-3">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                  {quest.type === "booth_quiz" ? (
                    <HelpCircle className="size-5" aria-hidden="true" />
                  ) : quest.type === "booth_password" ? (
                    <KeyRound className="size-5" aria-hidden="true" />
                  ) : (
                    <ScanLine className="size-5" aria-hidden="true" />
                  )}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-xs text-muted-foreground">Zadanie przy stoisku</p>
                  <p className="font-medium">{quest.title}</p>
                </div>
                {quest.points_value > 0 && (
                  <span className="shrink-0 rounded-full bg-primary px-2.5 py-1 text-sm font-bold text-primary-foreground">
                    +{quest.points_value} pkt
                  </span>
                )}
              </div>

              {quest.type === "booth_quiz" && (
                <div className="flex flex-col gap-3">
                  <p className="text-sm font-medium">{quest.question}</p>
                  <div className="flex flex-col gap-2">
                    {quest.options.map((opt) => (
                      <label
                        key={opt.id}
                        className="flex cursor-pointer items-center gap-3 rounded-xl border p-3 transition-colors hover:bg-muted has-[:checked]:border-primary has-[:checked]:bg-primary/5"
                      >
                        <input
                          type="radio"
                          name="answer_id"
                          value={opt.id}
                          required
                          disabled={isPending || attemptsExhausted}
                          className="accent-primary"
                        />
                        <span className="text-sm">{opt.label}</span>
                      </label>
                    ))}
                  </div>
                  {attemptsUsed === 1 && !attemptsExhausted && (
                    <p className="text-xs text-yellow-600 dark:text-yellow-400">
                      Ostatnia próba — za poprawną odpowiedź otrzymasz {Math.floor(quest.points_value / 2)} pkt.
                    </p>
                  )}
                </div>
              )}

              {quest.type === "booth_password" && (
                <div className="flex flex-col gap-2">
                  <p className="text-sm text-muted-foreground">
                    Zapytaj o hasło przy stoisku partnera.
                  </p>
                  <Input
                    name="password"
                    placeholder="Wpisz hasło"
                    autoComplete="off"
                    required
                    disabled={isPending || attemptsExhausted}
                  />
                  {attemptsUsed === 1 && !attemptsExhausted && (
                    <p className="text-xs text-yellow-600 dark:text-yellow-400">
                      Ostatnia próba — za poprawne hasło otrzymasz {Math.floor(quest.points_value / 2)} pkt.
                    </p>
                  )}
                </div>
              )}
            </CardContent>
          </Card>
        )}

        {/* Zgoda leadowa (stary mechanizm) — przy Fazie B zastępuje ją osobna zgoda
            w karcie „Pytania od {partner}”, a odwiedziny nie przekazują danych partnerowi. */}
        {legacyLeadConsent && (
          <div className="flex items-start gap-3 rounded-xl border bg-card p-3">
            <Checkbox id="lead_consent" name="lead_consent" disabled={isPending} />
            {/* block (nie flex z Label): nazwa partnera zostaje w tym samym akapicie co zdanie. */}
            <Label htmlFor="lead_consent" className="block cursor-pointer text-sm font-normal leading-relaxed">
              Wyrażam zgodę na przekazanie moich danych kontaktowych (imię, nazwisko,
              firma, email) partnerowi <strong>{partner.name}</strong> w celach
              marketingowych i handlowych.
            </Label>
          </div>
        )}

        {/* Błędy i stany */}
        {state.status === "wrong_answer" && (
          <p className="text-sm text-destructive">
            Niepoprawna odpowiedź.{" "}
            {attemptsUsed < 2
              ? "Możesz spróbować jeszcze raz."
              : "Wyczerpano próby."}
          </p>
        )}
        {state.status === "no_attempts" && (
          <p className="text-sm text-destructive">Wyczerpano liczbę prób.</p>
        )}
        {state.status === "error" && (
          <p className="text-sm text-destructive">{state.message}</p>
        )}

        <Button
          type="submit"
          disabled={isPending || attemptsExhausted}
          className="w-full"
          size="lg"
        >
          {isPending
            ? "Zapisywanie..."
            : quest?.type === "booth_visit" || !quest
              ? "Zarejestruj odwiedziny"
              : "Zatwierdź odpowiedź"}
        </Button>
      </form>
    </main>
  );
}

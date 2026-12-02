"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { Download, QrCode, Trash2, UtensilsCrossed } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { StaffLinkStrip } from "@/components/staff-link-strip";
import { MEAL_NAME_MAX, type MealSummary } from "@/lib/meals-shared";
import { addMeal, disableMealLink, removeMeal, renewMealLink } from "./actions";

export function MealsAdmin({
  eventId,
  meals,
  staffBaseUrl,
}: {
  eventId: string;
  meals: MealSummary[];
  staffBaseUrl: string;
}) {
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const result = await addMeal(eventId, name);
      if (result.ok) setName("");
      else setError(result.error);
    });
  }

  return (
    <div className="flex flex-col gap-4">
      <form
        onSubmit={handleAdd}
        className="flex flex-col gap-3 rounded-2xl border bg-card p-4 shadow-xs sm:flex-row sm:items-end sm:p-5"
      >
        <div className="flex flex-1 flex-col gap-1.5">
          <Label htmlFor="meal-name">Nazwa posiłku</Label>
          <Input
            id="meal-name"
            placeholder="Np. Lunch, 12 listopada"
            value={name}
            maxLength={MEAL_NAME_MAX}
            onChange={(e) => setName(e.target.value)}
          />
        </div>
        <Button type="submit" disabled={pending || !name.trim()} className="shrink-0">
          Dodaj posiłek
        </Button>
      </form>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}

      {meals.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed px-6 py-10 text-center">
          <span className="flex size-12 items-center justify-center rounded-2xl bg-primary/10 text-primary">
            <UtensilsCrossed className="size-6" aria-hidden="true" />
          </span>
          <p className="text-sm font-medium">Nie ma jeszcze żadnego posiłku.</p>
          <p className="max-w-sm text-xs text-muted-foreground">
            Dodaj np. lunch albo kolację — obsługa bufetu skanuje kod QR z biletu, a system pilnuje, by każdy odebrał
            posiłek tylko raz.
          </p>
        </div>
      ) : (
        <ul className="flex flex-col gap-3">
          {meals.map((meal) => (
            <li key={meal.id}>
              <MealCard eventId={eventId} meal={meal} staffBaseUrl={staffBaseUrl} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function MealCard({
  eventId,
  meal,
  staffBaseUrl,
}: {
  eventId: string;
  meal: MealSummary;
  staffBaseUrl: string;
}) {
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const base = `/admin/events/${eventId}/meals/${meal.id}`;
  const staffUrl = meal.access_token ? `${staffBaseUrl}/${meal.access_token}` : null;

  function handleDelete() {
    setError(null);
    startTransition(async () => {
      const result = await removeMeal(eventId, meal.id);
      if (!result.ok) setError(result.error);
    });
  }

  return (
    <div data-slot="card" className="overflow-hidden rounded-2xl border bg-card shadow-xs">
      <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:p-5">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <UtensilsCrossed className="size-5" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="break-words font-semibold">{meal.name}</p>
            <p className="text-sm text-muted-foreground tabular-nums">Wydano: {meal.redeemed}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link href={base} className={buttonVariants({ className: "max-sm:flex-1" })}>
            <QrCode className="size-4" />
            Wydawaj
          </Link>
          <a href={`${base}/rozliczenie.csv`} className={buttonVariants({ variant: "outline", className: "max-sm:flex-1" })}>
            <Download className="size-4" />
            Rozliczenie CSV
          </a>
          {meal.redeemed === 0 && (
            <Button
              size="icon"
              variant="ghost"
              disabled={pending}
              onClick={handleDelete}
              aria-label="Usuń"
              title="Usuń posiłek"
              className="text-muted-foreground hover:text-destructive"
            >
              <Trash2 className="size-4" />
            </Button>
          )}
        </div>
      </div>
      {error && (
        <p role="alert" className="px-4 pb-3 text-sm text-destructive sm:px-5">
          {error}
        </p>
      )}
      <StaffLinkStrip
        staffUrl={staffUrl}
        pending={pending}
        onRenew={() => startTransition(() => renewMealLink(eventId, meal.id))}
        onDisable={() => startTransition(() => disableMealLink(eventId, meal.id))}
      />
    </div>
  );
}

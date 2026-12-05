"use client";

import { useId, useState, useTransition } from "react";
import { toast } from "sonner";
import { FormCard } from "@/components/admin-section";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  BUTTON_LABELS,
  CARD_LABELS,
  FONT_LABELS,
  HERO_ACCENT_MAX,
  HERO_BADGE_MAX,
  HERO_LABELS,
  parsePageStyle,
  splitAccent,
  type PageStyle,
} from "@/lib/event-page-style";
import { updatePageStyle } from "./page-style-actions";

const selectClass = "flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm";

function SelectField<T extends string>({
  label,
  value,
  labels,
  onChange,
}: {
  label: string;
  value: T;
  labels: Record<T, string>;
  onChange: (v: T) => void;
}) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value as T)} className={selectClass}>
        {(Object.keys(labels) as T[]).map((k) => (
          <option key={k} value={k}>
            {labels[k]}
          </option>
        ))}
      </select>
    </div>
  );
}

/** Branding → Styl strony: krój nagłówków, przyciski, karty, nagłówek strony. */
export function PageStylePanel({ eventId, eventName, initial }: { eventId: string; eventName: string; initial: unknown }) {
  const [style, setStyle] = useState<PageStyle>(() => parsePageStyle(initial));
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const accentId = useId();
  const badgeId = useId();
  const set = <K extends keyof PageStyle>(key: K, value: PageStyle[K]) => setStyle((s) => ({ ...s, [key]: value }));
  const accentMissing = !!style.hero_accent?.trim() && splitAccent(eventName, style.hero_accent.trim()).every((p) => !p.accent);

  function save() {
    setError(null);
    startTransition(async () => {
      const result = await updatePageStyle(eventId, {
        ...style,
        hero_accent: style.hero_accent?.trim() || undefined,
        hero_badge: style.hero_badge?.trim() || undefined,
      });
      if (!result.ok) {
        setError(result.error ?? "Nie udało się zapisać.");
        return;
      }
      toast.success("Styl strony zapisany.");
    });
  }

  return (
    <FormCard title="Styl strony">
      <p className="-mt-1 text-xs text-muted-foreground">
        Wygląd strony wydarzenia i formularzy uczestnika. W nagłówkach sekcji słowo w *gwiazdkach* pokaże się kursywą w
        kolorze akcentu.
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <SelectField label="Krój nagłówków" value={style.font} labels={FONT_LABELS} onChange={(v) => set("font", v)} />
        <SelectField label="Przyciski" value={style.buttons} labels={BUTTON_LABELS} onChange={(v) => set("buttons", v)} />
        <SelectField label="Karty" value={style.cards} labels={CARD_LABELS} onChange={(v) => set("cards", v)} />
        <SelectField label="Nagłówek strony" value={style.hero} labels={HERO_LABELS} onChange={(v) => set("hero", v)} />
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={accentId}>Wyróżnione słowo w nazwie (opcjonalnie)</Label>
          <Input
            id={accentId}
            value={style.hero_accent ?? ""}
            maxLength={HERO_ACCENT_MAX}
            onChange={(e) => set("hero_accent", e.target.value)}
            placeholder="np. Mindfulness"
          />
          {accentMissing && <p className="text-xs text-amber-700 dark:text-amber-400">Tego słowa nie ma w nazwie wydarzenia.</p>}
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={badgeId}>Znaczek nad nazwą (opcjonalnie)</Label>
          <Input
            id={badgeId}
            value={style.hero_badge ?? ""}
            maxLength={HERO_BADGE_MAX}
            onChange={(e) => set("hero_badge", e.target.value)}
            placeholder="np. Wyłącznie na zaproszenie"
          />
        </div>
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <Button type="button" variant="outline" onClick={save} disabled={pending} className="self-start">
        {pending ? "Zapisywanie..." : "Zapisz styl strony"}
      </Button>
    </FormCard>
  );
}

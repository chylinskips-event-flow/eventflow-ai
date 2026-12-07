"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Check, LayoutTemplate } from "lucide-react";
import { Dialog, DialogActions, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { PAGE_TEMPLATES, type TemplateKey } from "@/lib/page-templates";
import { BUTTON_LABELS, CARD_LABELS, FONT_LABELS, HERO_LABELS } from "@/lib/event-page-style";
import { BUILTIN_LABELS } from "@/lib/event-page-layout";
import { SECTION_TYPE_LABELS } from "@/lib/event-sections";
import { cn } from "@/lib/utils";
import { applyPageTemplate } from "./event-sections-actions";

/** Podgląd składu szablonu (bez danych wydarzenia — tylko rodzaje bloków i sekcji). */
const SAMPLE = {
  name: "",
  starts_at: null,
  ends_at: null,
  timezone: null,
  location: "x",
  event_type: null,
  requires_approval: false,
  usesTickets: false,
};

/** Szablony strony: wybór układu, opcjonalne usunięcie obecnych sekcji, zastosowanie. */
export function PageTemplatesDialog({ eventId, existingSections }: { eventId: string; existingSections: number }) {
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<TemplateKey>("konferencja");
  const [replace, setReplace] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const router = useRouter();
  const template = PAGE_TEMPLATES.find((t) => t.key === selected)!;

  function apply() {
    setError(null);
    startTransition(async () => {
      const res = await applyPageTemplate(eventId, selected, { replaceExisting: replace });
      if (!res.ok) return setError(res.error ?? "Nie udało się zastosować szablonu.");
      setOpen(false);
      toast.success(
        res.hidden
          ? `Szablon zastosowany. ${res.hidden} sekcji z przykładowym tekstem jest ukrytych: uzupełnij je i włącz.`
          : "Szablon zastosowany.",
      );
      router.refresh();
    });
  }

  return (
    <>
      <Button type="button" variant="outline" onClick={() => setOpen(true)} className="flex items-center gap-1">
        <LayoutTemplate className="size-4" />
        Szablony
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>Szablon strony wydarzenia</DialogTitle>
            <DialogDescription>
              Ustawia styl strony, kolejność bloków i dodaje sekcje. Termin, miejsce i kroki rejestracji bierzemy z
              danych wydarzenia. Sekcje z przykładowym tekstem dodajemy ukryte: uzupełnij je i włącz.
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-3 sm:grid-cols-3" role="radiogroup" aria-label="Szablon">
            {PAGE_TEMPLATES.map((t) => (
              <button
                key={t.key}
                type="button"
                role="radio"
                aria-checked={selected === t.key}
                onClick={() => setSelected(t.key)}
                className={cn(
                  "flex flex-col gap-1.5 rounded-xl border p-3 text-left transition-colors hover:bg-muted/50",
                  selected === t.key && "border-primary bg-primary/5 ring-2 ring-primary/20",
                )}
              >
                <span className="flex items-center justify-between gap-2 font-semibold">
                  {t.name}
                  {selected === t.key && <Check className="size-4 text-primary" aria-hidden />}
                </span>
                <span className="text-xs text-muted-foreground">{t.description}</span>
              </button>
            ))}
          </div>

          <div className="grid gap-4 rounded-xl border bg-muted/30 p-4 text-sm sm:grid-cols-2">
            <div>
              <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Układ strony</p>
              <ol className="flex list-decimal flex-col gap-0.5 pl-5">
                {template.build(SAMPLE).map((item, i) => (
                  <li key={i}>
                    {item.kind === "builtin" ? BUILTIN_LABELS[item.type] : SECTION_TYPE_LABELS[item.type]}
                    {item.kind === "section" && !item.enabled && (
                      <span className="text-muted-foreground"> (przykład, ukryta)</span>
                    )}
                    {item.kind === "section" && item.type === "dojazd" && (
                      <span className="text-muted-foreground"> (gdy podano miejsce)</span>
                    )}
                    {item.kind === "builtin" && item.intro && (
                      <span className="text-muted-foreground"> z tekstem obok</span>
                    )}
                  </li>
                ))}
              </ol>
            </div>
            <div>
              <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Styl strony</p>
              <ul className="flex flex-col gap-0.5">
                <li>Nagłówki: {FONT_LABELS[template.style.font].toLowerCase()}</li>
                <li>Przyciski: {BUTTON_LABELS[template.style.buttons].toLowerCase()}</li>
                <li>Karty: {CARD_LABELS[template.style.cards].toLowerCase()}</li>
                <li>Nagłówek strony: {HERO_LABELS[template.style.hero].toLowerCase()}</li>
                {template.style.hero_badge && <li>Znaczek: „{template.style.hero_badge}”</li>}
              </ul>
              <p className="mt-2 text-xs text-muted-foreground">Styl zmienisz później w Ustawieniach → Branding.</p>
            </div>
          </div>

          {existingSections > 0 && (
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" className="mt-0.5 size-4" checked={replace} onChange={(e) => setReplace(e.target.checked)} />
              <span>
                Usuń obecne sekcje dodatkowe ({existingSections}) razem z ich zdjęciami.
                <span className="block text-xs text-muted-foreground">
                  Bez zaznaczenia zostaną na stronie, przed rejestracją. Bloki stałe (opis, prelegenci, agenda, partnerzy) zostają zawsze.
                </span>
              </span>
            </label>
          )}

          <DialogActions showCancel={false}>
            {error && (
              <p role="alert" className="text-sm text-destructive sm:mr-auto sm:self-center">
                {error}
              </p>
            )}
            <Button variant="outline" type="button" onClick={() => setOpen(false)} disabled={pending}>
              Anuluj
            </Button>
            <Button type="button" onClick={apply} disabled={pending}>
              {pending ? "Stosuję…" : `Użyj szablonu „${template.name}”`}
            </Button>
          </DialogActions>
        </DialogContent>
      </Dialog>
    </>
  );
}

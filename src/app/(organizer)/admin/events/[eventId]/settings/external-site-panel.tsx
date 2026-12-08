"use client";

import { useId, useState, useTransition } from "react";
import { toast } from "sonner";
import { FormCard } from "@/components/admin-section";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { updateExternalSite } from "./external-site-actions";

/**
 * Adres → Strona wydarzenia u organizatora. Dla organizatora, który ma własną stronę wydarzenia
 * i używa Eventro do rejestracji, biletów i obsługi.
 */
export function ExternalSitePanel({
  eventId,
  initial,
  registrationLinks,
  trusted,
}: {
  eventId: string;
  initial: string | null;
  /** Adresy do wstawienia na stronie organizatora: formularz rejestracji albo kasa każdego biletu. */
  registrationLinks: { label: string; url: string; note?: string }[];
  /** Organizacja zatwierdzona przez Eventro do bezpośredniego przekierowania. */
  trusted: boolean;
}) {
  const [value, setValue] = useState(initial ?? "");
  const [saved, setSaved] = useState<string | null>(initial);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const inputId = useId();

  function save(next: string) {
    setError(null);
    startTransition(async () => {
      const result = await updateExternalSite(eventId, next);
      if (!result.ok) {
        setError(result.error ?? "Nie udało się zapisać adresu strony.");
        return;
      }
      setSaved(result.value ?? null);
      setValue(result.value ?? "");
      toast.success(result.value ? "Goście trafią na Twoją stronę." : "Strona wydarzenia znów jest w Eventro.");
    });
  }

  return (
    <FormCard title="Strona wydarzenia u organizatora">
      <p className="text-sm text-muted-foreground">
        Masz własną stronę wydarzenia? Podaj jej adres. Goście, którzy wejdą na stronę wydarzenia
        w Eventro, trafią na Twoją stronę, a wyszukiwarki nie będą jej indeksować w Eventro.
        Formularz rejestracji, zakup biletów, panel uczestnika, linki z maili i obsługa na miejscu
        działają bez zmian.
      </p>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={inputId}>Adres Twojej strony</Label>
        <Input
          id={inputId}
          type="url"
          inputMode="url"
          placeholder="https://twoja-konferencja.pl"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          aria-invalid={error ? true : undefined}
        />
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" onClick={() => save(value)} disabled={pending}>
          {pending ? "Zapisywanie..." : "Zapisz adres"}
        </Button>
        {saved && (
          <Button type="button" variant="ghost" onClick={() => save("")} disabled={pending}>
            Wróć do strony w Eventro
          </Button>
        )}
      </div>
      {saved && (
        <p role="status" className="rounded-md border bg-muted/40 p-3 text-sm">
          {trusted
            ? "Goście trafiają od razu na Twoją stronę."
            : "Do czasu zatwierdzenia konta przez Eventro goście zobaczą krótką stronę z adresem Twojej strony i przyciskiem „Przejdź”. Aby trafiali od razu, napisz do nas: kontakt@eventro.pl."}
        </p>
      )}
      {saved && (
        <div className="flex flex-col gap-1 rounded-md border bg-muted/40 p-3 text-sm">
          <p>
            {registrationLinks.length > 1
              ? "Na swojej stronie dodaj przyciski z tymi adresami (osobno dla każdego biletu):"
              : "Na swojej stronie dodaj przycisk z tym adresem:"}
          </p>
          {registrationLinks.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              Nie ma jeszcze biletów w sprzedaży. Dodaj je w zakładce Bilety, a adresy pojawią się tutaj.
            </p>
          ) : (
            <ul className="flex flex-col gap-1.5">
              {registrationLinks.map((link) => (
                <li key={link.url} className="flex flex-col gap-0.5">
                  <span className="text-xs font-medium">{link.label}</span>
                  <code className="break-all text-xs">{link.url}</code>
                  {link.note && <span className="text-xs text-amber-700 dark:text-amber-400">{link.note}</span>}
                </li>
              ))}
            </ul>
          )}
          <p className="text-xs text-muted-foreground">
            Podgląd strony w Eventro dalej działa z panelu. Statystyki odwiedzin strony wydarzenia
            w Eventro przestaną rosnąć, bo goście trafiają do Ciebie.
          </p>
        </div>
      )}
    </FormCard>
  );
}

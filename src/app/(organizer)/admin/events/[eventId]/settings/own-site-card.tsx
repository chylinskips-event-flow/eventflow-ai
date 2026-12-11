"use client";

import { useState, useTransition } from "react";
import { Globe } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { saveExternalSite, type SiteFormState } from "./site-actions";

/**
 * „Mam własną stronę wydarzenia”: adres strony organizatora. Domyślnie strona w Eventro działa dalej
 * (panel uczestnika, agenda, prelegenci), a linki „Oficjalna strona wydarzenia” prowadzą na ten adres.
 * Opcjonalnie „Kieruj gości na moją stronę”: gość wchodzący na stronę wydarzenia w Eventro trafia
 * na stronę organizatora (zatwierdzona organizacja — od razu, pozostałe — przez stronę pośrednią).
 */
export function OwnSiteCard({
  eventId,
  initialUrl,
  initialRedirect,
  trusted,
  registrationLinks,
}: {
  eventId: string;
  initialUrl: string | null;
  initialRedirect: boolean;
  /** Organizacja zatwierdzona przez Eventro do bezpośredniego przekierowania. */
  trusted: boolean;
  /** Adresy do wstawienia na stronie organizatora: formularz rejestracji albo kasa każdego biletu. */
  registrationLinks: { label: string; url: string; note?: string }[];
}) {
  const [enabled, setEnabled] = useState(Boolean(initialUrl));
  const [redirectGuests, setRedirectGuests] = useState(Boolean(initialUrl) && initialRedirect);
  const [url, setUrl] = useState(initialUrl ?? "");
  const [state, setState] = useState<SiteFormState>({ status: "idle" });
  const [isPending, startTransition] = useTransition();

  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    startTransition(async () => setState(await saveExternalSite(eventId, { status: "idle" }, formData)));
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-4 rounded-2xl border bg-card p-5 shadow-xs">
      <div className="flex items-start justify-between gap-4">
        <div className="flex items-start gap-3">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <Globe className="size-4" aria-hidden="true" />
          </span>
          <div>
            <Label htmlFor="own_site" className="text-sm font-semibold">
              Mam własną stronę wydarzenia
            </Label>
            <p className="text-sm text-muted-foreground">
              Zapisy, bilety i informacje o wydarzeniu prowadzisz na swojej stronie. Strona w Eventro działa dalej
              jako aplikacja uczestnika: bilet, agenda, prelegenci, networking.
            </p>
          </div>
        </div>
        <Switch id="own_site" name="own_site" checked={enabled} onCheckedChange={setEnabled} />
      </div>
      {enabled && (
        <div className="flex flex-col gap-2">
          <Label htmlFor="external_site_url">Adres Twojej strony wydarzenia</Label>
          <Input
            id="external_site_url"
            name="external_site_url"
            inputMode="url"
            placeholder="https://twojafirma.pl/wydarzenie"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            required
            className="h-11"
          />
          <p className="text-xs text-muted-foreground">
            Adres musi zaczynać się od https://. Linki „Oficjalna strona wydarzenia” w Eventro prowadzą na ten adres.
            Na liście przygotowań program i wygląd strony w Eventro stają się opcjonalne.
          </p>
        </div>
      )}
      {enabled && (
        <div className="flex flex-col gap-3 rounded-xl border bg-muted/30 p-4">
          <div className="flex items-start justify-between gap-4">
            <div>
              <Label htmlFor="external_site_redirect" className="text-sm font-semibold">
                Kieruj gości na moją stronę
              </Label>
              <p className="text-sm text-muted-foreground">
                Goście, którzy wejdą na stronę wydarzenia w Eventro, trafią na Twoją stronę, a wyszukiwarki nie będą
                indeksować strony w Eventro. Formularz rejestracji, zakup biletów, panel uczestnika, linki z maili
                i obsługa na miejscu działają bez zmian.
              </p>
            </div>
            <Switch
              id="external_site_redirect"
              name="external_site_redirect"
              checked={redirectGuests}
              onCheckedChange={setRedirectGuests}
            />
          </div>
          {redirectGuests && (
            <p className="text-sm">
              {trusted
                ? "Goście trafiają od razu na Twoją stronę."
                : "Do czasu zatwierdzenia konta przez Eventro goście zobaczą krótką stronę z adresem Twojej strony i przyciskiem „Przejdź”. Aby trafiali od razu, napisz do nas: kontakt@eventro.pl."}
            </p>
          )}
          {redirectGuests && (
            <div className="flex flex-col gap-1 text-sm">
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
                Podgląd strony w Eventro dalej działa z panelu. Statystyki odwiedzin strony wydarzenia w Eventro
                przestaną rosnąć, bo goście trafiają do Ciebie.
              </p>
            </div>
          )}
        </div>
      )}
      {state.status !== "idle" && (
        <p role={state.status === "error" ? "alert" : "status"} className={state.status === "error" ? "text-sm text-destructive" : "text-sm text-muted-foreground"}>
          {state.message}
        </p>
      )}
      <Button type="submit" variant="outline" disabled={isPending} className="w-fit">
        {isPending ? "Zapisywanie..." : "Zapisz"}
      </Button>
    </form>
  );
}

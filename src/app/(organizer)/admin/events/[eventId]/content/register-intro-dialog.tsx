"use client";

import { useId, useState, useTransition } from "react";
import { TextQuote } from "lucide-react";
import { Dialog, DialogActions, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { REGISTER_INTRO_LIMITS, parseRegisterIntro } from "@/lib/register-intro";
import { updateRegisterIntro } from "./event-sections-actions";

const EXAMPLE = `Wydarzenie jest zamknięte — dołączysz po potwierdzeniu zgłoszenia.

1. Wypełnij formularz obok.
2. Sprawdzimy zgłoszenie i potwierdzimy miejsce mailem.
3. Przed wydarzeniem dostaniesz bilet z kodem QR.`;

/**
 * Blok „Rejestracja i bilety”: tekst po lewej (nagłówek, treść, np. kroki), a po prawej formularz
 * rejestracji albo bilety. Pusta treść = dotychczasowy układ (przycisk / karty biletów pod nagłówkiem).
 */
export function RegisterIntroDialog({
  eventId,
  sectionKey,
  content,
}: {
  eventId: string;
  sectionKey: string;
  content: Record<string, unknown>;
}) {
  const [open, setOpen] = useState(false);
  const [heading, setHeading] = useState("");
  const [body, setBody] = useState("");
  const [formTitle, setFormTitle] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const ids = { heading: useId(), body: useId(), form: useId() };
  const saved = parseRegisterIntro(content.intro);

  function openDialog() {
    const current = parseRegisterIntro(content.intro);
    setHeading(current?.heading ?? "");
    setBody(current?.body ?? "");
    setFormTitle(current?.form_title ?? "");
    setError(null);
    setOpen(true);
  }

  function save(clear = false) {
    setError(null);
    startTransition(async () => {
      const res = await updateRegisterIntro(
        eventId,
        sectionKey,
        clear ? {} : { heading: heading.trim(), body: body.trim(), form_title: formTitle.trim() },
      );
      if (!res.ok) return setError(res.error ?? "Nie udało się zapisać.");
      setOpen(false);
    });
  }

  return (
    <>
      <Button type="button" variant="ghost" size="sm" onClick={openDialog} aria-label="Tekst obok rejestracji">
        <TextQuote className="size-4" />
        <span className="hidden sm:inline">{saved ? "Tekst obok" : "Dodaj tekst obok"}</span>
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>Tekst obok rejestracji</DialogTitle>
            <DialogDescription>
              Po lewej nagłówek i tekst (np. jak dołączyć), po prawej formularz rejestracji albo bilety. Na telefonie
              tekst jest nad formularzem. Pusta treść = dotychczasowy układ.
            </DialogDescription>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              save();
            }}
            className="flex flex-col gap-4"
          >
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={ids.heading}>Nagłówek (opcjonalnie)</Label>
              <Input
                id={ids.heading}
                value={heading}
                maxLength={REGISTER_INTRO_LIMITS.heading}
                onChange={(e) => setHeading(e.target.value)}
                placeholder="np. Jak otrzymać *zaproszenie*?"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={ids.body}>Treść (Markdown)</Label>
              <Textarea
                id={ids.body}
                value={body}
                rows={8}
                maxLength={REGISTER_INTRO_LIMITS.body}
                onChange={(e) => setBody(e.target.value)}
                placeholder={EXAMPLE}
              />
              <p className="text-xs text-muted-foreground">Lista numerowana (1., 2., 3.) pokaże się jako kroki z numerami w kółkach.</p>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={ids.form}>Tytuł formularza (opcjonalnie)</Label>
              <Input
                id={ids.form}
                value={formTitle}
                maxLength={REGISTER_INTRO_LIMITS.form_title}
                onChange={(e) => setFormTitle(e.target.value)}
                placeholder="Zarejestruj się"
              />
              <p className="text-xs text-muted-foreground">Przy biletach zamiast formularza pokazują się karty biletów.</p>
            </div>
            <DialogActions showCancel={false}>
              {error && (
                <p role="alert" className="text-sm text-destructive sm:mr-auto sm:self-center">
                  {error}
                </p>
              )}
              {saved && (
                <Button type="button" variant="ghost" className="text-destructive sm:mr-auto" onClick={() => save(true)} disabled={pending}>
                  Usuń tekst
                </Button>
              )}
              <Button variant="outline" type="button" onClick={() => setOpen(false)} disabled={pending}>
                Anuluj
              </Button>
              <Button type="submit" disabled={pending}>
                {pending ? "Zapisuję…" : "Zapisz"}
              </Button>
            </DialogActions>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

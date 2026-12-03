"use client";

import { useMemo, useState, useTransition } from "react";
import { AlertTriangle, CheckCircle2, FileUp, UserPlus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { decodeGuestFile, parseGuestList, GUEST_IMPORT_MAX } from "@/lib/guest-import-core";
import { pluralizePl } from "@/lib/format";
import { importGuestList } from "../guest-actions";
import { StepCard } from "./step-card";

const PREVIEW_ROWS = 5;
const COLUMNS = ["Imię", "Nazwisko", "E-mail", "Firma", "Stanowisko"];

function initials(first: string, last: string) {
  return `${first[0] ?? ""}${last[0] ?? ""}`.toUpperCase();
}

export function GuestImportForm({ eventId }: { eventId: string }) {
  const [text, setText] = useState("");
  const [fileName, setFileName] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const { guests, errors } = useMemo(() => parseGuestList(text), [text]);

  async function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (file) {
      setText(decodeGuestFile(await file.arrayBuffer()));
      setFileName(file.name);
    }
    e.target.value = "";
  }

  function clear() {
    setText("");
    setFileName(null);
  }

  function handleImport() {
    setError(null);
    setMessage(null);
    startTransition(async () => {
      const result = await importGuestList(eventId, text);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      clear();
      setMessage(
        `Dodano: ${result.added}.` + (result.skipped ? ` Pominięto już zapisanych: ${result.skipped}.` : ""),
      );
    });
  }

  return (
    <StepCard step={1} icon={UserPlus} title="Dodaj gości">
      <div className="flex flex-col gap-2">
        <p className="text-sm text-muted-foreground">
          Wklej kolumny z Excela albo wybierz plik CSV. Bez nagłówka kolumny czytamy w tej kolejności:
        </p>
        <ol className="flex flex-wrap gap-1.5 text-xs" aria-label="Kolejność kolumn">
          {COLUMNS.map((c, i) => (
            <li key={c} className="flex items-center gap-1 rounded-md border bg-muted/50 px-2 py-1 font-medium">
              <span className="text-muted-foreground tabular-nums">{i + 1}.</span> {c}
            </li>
          ))}
        </ol>
        <p className="text-xs text-muted-foreground">
          Z nagłówkiem kolejność jest dowolna — rozpoznajemy też jedną kolumnę „Imię i nazwisko”.
        </p>
      </div>

      <Textarea
        rows={8}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          if (!e.target.value) setFileName(null);
        }}
        placeholder={"Imię\tNazwisko\tE-mail\tFirma\nJan\tNowak\tjan@firma.pl\tFirma"}
        aria-label="Lista gości"
        className="font-mono"
      />

      <div className="flex flex-wrap items-center gap-2">
        <Button asChild variant="outline" size="sm">
          <label className="cursor-pointer focus-within:ring-2 focus-within:ring-ring">
            <FileUp className="size-4" aria-hidden="true" />
            Wybierz plik CSV
            <input type="file" accept=".csv,.txt" onChange={handleFile} aria-label="Plik CSV" className="sr-only" />
          </label>
        </Button>
        {fileName && <span className="truncate text-sm text-muted-foreground">{fileName}</span>}
        {text && (
          <Button type="button" variant="ghost" size="sm" onClick={clear} className="ml-auto">
            <X className="size-4" aria-hidden="true" />
            Wyczyść
          </Button>
        )}
      </div>

      {guests.length > 0 && (
        <div className="flex flex-col gap-2 rounded-xl border border-emerald-200 bg-emerald-50/60 p-3 text-sm dark:border-emerald-900 dark:bg-emerald-950/30">
          <p className="flex items-center gap-2 font-medium text-emerald-800 dark:text-emerald-300">
            <CheckCircle2 className="size-4 shrink-0" aria-hidden="true" />
            <span>Poprawne wiersze: {guests.length}</span>
          </p>
          <ul className="flex flex-col gap-1.5">
            {guests.slice(0, PREVIEW_ROWS).map((g) => (
              <li key={g.email} className="flex min-w-0 items-center gap-2">
                <span
                  aria-hidden="true"
                  className="flex size-7 shrink-0 items-center justify-center rounded-full bg-background text-[11px] font-semibold text-muted-foreground shadow-sm"
                >
                  {initials(g.firstName, g.lastName)}
                </span>
                <span className="truncate">
                  {g.firstName} {g.lastName}, {g.email}
                  {g.company ? `, ${g.company}` : ""}
                </span>
              </li>
            ))}
            {guests.length > PREVIEW_ROWS && (
              <li className="pl-9 text-muted-foreground">
                i {guests.length - PREVIEW_ROWS} {pluralizePl(guests.length - PREVIEW_ROWS, ["osoba", "osoby", "osób"])} więcej
              </li>
            )}
          </ul>
        </div>
      )}
      {errors.length > 0 && (
        <div className="flex flex-col gap-2 rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
          <p className="flex items-center gap-2 font-medium">
            <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
            <span>Do poprawy, te wiersze nie zostaną dodane: {errors.length}</span>
          </p>
          <ul className="flex flex-col gap-1 pl-6">
            {errors.slice(0, 20).map((e) => (
              <li key={e.line} className="break-words">
                Wiersz {e.line}: {e.reason} ({e.text})
              </li>
            ))}
            {errors.length > 20 && <li className="opacity-80">…i {errors.length - 20} więcej</li>}
          </ul>
        </div>
      )}

      <div className="flex flex-col gap-3 border-t pt-4 sm:flex-row sm:items-center sm:justify-between">
        <ul className="flex flex-col gap-0.5 text-xs text-muted-foreground">
          <li>Goście są od razu zatwierdzeni i nie dostają żadnego maila.</li>
          <li>Osoby już zapisane na to wydarzenie pominiemy.</li>
          <li>Do {GUEST_IMPORT_MAX} osób w jednym imporcie.</li>
        </ul>
        <Button onClick={handleImport} disabled={pending || guests.length === 0} className="shrink-0">
          {pending ? "Dodawanie…" : `Dodaj gości (${guests.length})`}
        </Button>
      </div>
      {message && <p className="text-sm font-medium text-emerald-700 dark:text-emerald-400">{message}</p>}
      {error && <p className="text-sm text-destructive">{error}</p>}
    </StepCard>
  );
}

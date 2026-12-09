"use client";

import { useState } from "react";
import { AlertTriangle, Check, Code2, Copy } from "lucide-react";
import { Button } from "@/components/ui/button";

function CodeBlock({ label, code }: { label: string; code: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <h4 className="text-sm font-medium">{label}</h4>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() =>
            navigator.clipboard.writeText(code).then(
              () => {
                setCopied(true);
                setTimeout(() => setCopied(false), 2000);
              },
              () => setCopied(false),
            )
          }
        >
          {copied ? <Check className="size-4" aria-hidden="true" /> : <Copy className="size-4" aria-hidden="true" />}
          {copied ? "Skopiowano" : "Kopiuj kod"}
        </Button>
      </div>
      <pre className="overflow-x-auto rounded-xl bg-muted px-3 py-2.5 text-xs leading-relaxed">
        <code>{code}</code>
      </pre>
    </div>
  );
}

type EmbedView = "formularz" | "agenda" | "prelegenci";

const VIEWS: { key: EmbedView; label: string; path: string; title: string; height: number; intro: string }[] = [
  {
    key: "formularz",
    label: "Formularz rejestracji",
    path: "",
    title: "Rejestracja na wydarzenie",
    height: 900,
    intro:
      "Uczestnicy zapiszą się bez przechodzenia na Eventro. Rejestracja działa tak samo jak na stronie wydarzenia: pola i zgody, akceptacja zgłoszeń, e-mail z biletem i kodem QR, lista uczestników i recepcja.",
  },
  {
    key: "agenda",
    label: "Agenda",
    path: "/agenda",
    title: "Agenda wydarzenia",
    height: 1200,
    intro:
      "Program z zakładki Agenda: dni, godziny, sale, ścieżki i prelegenci. Zmiany w panelu widać na Twojej stronie od razu, bez ponownego wklejania kodu. W czasie wydarzenia trwające sesje mają oznaczenie „Trwa teraz”.",
  },
  {
    key: "prelegenci",
    label: "Prelegenci",
    path: "/prelegenci",
    title: "Prelegenci wydarzenia",
    height: 1000,
    intro:
      "Prelegenci z zakładki Prelegenci: zdjęcia, firmy i opisy. Zmiany w panelu widać na Twojej stronie od razu.",
  },
];

/**
 * Formularz rejestracji, agenda lub prelegenci do osadzenia na stronie organizatora: kod do wklejenia (skrypt dopasowuje
 * wysokość; zwykła ramka dla narzędzi, które nie przyjmują skryptów) i podgląd formularza.
 */
export function EmbedPanel({
  slug,
  appOrigin,
  published,
  registrationOpen,
}: {
  slug: string;
  /** Adres Eventro, z którego ładuje się formularz (np. https://eventro.pl). */
  appOrigin: string;
  published: boolean;
  registrationOpen: boolean;
}) {
  const [viewKey, setViewKey] = useState<EmbedView>("formularz");
  const view = VIEWS.find((v) => v.key === viewKey)!;
  const viewAttr = view.key === "formularz" ? "" : ` data-eventro-view="${view.key}"`;
  const scriptCode = `<div data-eventro-event="${slug}"${viewAttr}></div>\n<script src="${appOrigin}/embed.js" async></script>`;
  const iframeCode = `<iframe src="${appOrigin}/embed/${slug}${view.path}" title="${view.title}" style="width:100%;min-height:${view.height}px;border:0"></iframe>`;
  const warning = !published
    ? "Osadzone widoki zaczną działać po opublikowaniu wydarzenia."
    : view.key === "formularz" && !registrationOpen
      ? "Rejestracja jest zamknięta: formularz pokaże informację zamiast pól. Otworzysz ją w zakładce Ogólne."
      : null;

  return (
    <div className="flex flex-col gap-5">
      <p className="text-sm text-muted-foreground">
        Wklej kod na swojej stronie (WordPress, Wix, Webflow i inne). Wybierz, co chcesz osadzić; każdy widok ma
        osobny kod, a na jednej stronie możesz wkleić kilka. Odwiedziny zobaczysz w Statystykach, ze stroną, na
        której osadzono kod, jako źródłem.
      </p>
      <div role="radiogroup" aria-label="Co osadzić" className="flex flex-wrap gap-2">
        {VIEWS.map((v) => (
          <button
            key={v.key}
            type="button"
            role="radio"
            aria-checked={v.key === viewKey}
            onClick={() => setViewKey(v.key)}
            className={
              v.key === viewKey
                ? "rounded-full border border-primary bg-primary px-4 py-2 text-sm font-medium text-primary-foreground"
                : "rounded-full border bg-background px-4 py-2 text-sm font-medium hover:bg-muted"
            }
          >
            {v.label}
          </button>
        ))}
      </div>
      <p className="text-sm text-muted-foreground">{view.intro}</p>
      {warning && (
        <p role="note" className="flex items-start gap-2 rounded-xl border border-amber-400 bg-amber-50 p-3 text-sm dark:bg-amber-950/30">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600" aria-hidden="true" />
          {warning}
        </p>
      )}
      <CodeBlock label="Kod do wklejenia (zalecany, sam dopasowuje wysokość)" code={scriptCode} />
      <CodeBlock label="Zwykła ramka (gdy strona nie pozwala na skrypty)" code={iframeCode} />
      {view.key === "formularz" && (
        <p className="text-xs text-muted-foreground">
          Bilety: jeśli wydarzenie ma bilety, formularz pokaże przycisk „Wybierz bilet”, który otworzy zakup na stronie
          wydarzenia w nowej karcie.
        </p>
      )}
      {published && (
        <section className="flex flex-col gap-2" aria-labelledby="embed-preview-title">
          <h4 id="embed-preview-title" className="flex items-center gap-2 text-sm font-medium">
            <Code2 className="size-4 text-primary" aria-hidden="true" />
            Podgląd: {view.label.toLowerCase()}
          </h4>
          <iframe
            key={view.key}
            src={`/embed/${encodeURIComponent(slug)}${view.path}?utm_source=podglad-panelu`}
            title={`Podgląd osadzonego widoku: ${view.label}`}
            className="h-[640px] w-full rounded-xl border bg-muted/30"
          />
        </section>
      )}
    </div>
  );
}

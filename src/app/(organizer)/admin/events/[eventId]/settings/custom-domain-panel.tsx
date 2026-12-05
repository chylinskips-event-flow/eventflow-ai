"use client";

import { useActionState, useState, useTransition } from "react";
import Link from "next/link";
import { Check, CheckCircle2, Clock, Copy, ExternalLink, Globe, Info, Lock, RefreshCw, TriangleAlert, Unlink } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { CustomDomainView } from "@/lib/custom-domain";
import type { DnsRecord } from "@/lib/custom-domain-core";
import { cn } from "@/lib/utils";
import { connectCustomDomain, recheckCustomDomain, removeCustomDomain, type DomainActionState } from "./domain-actions";

const STATE: Record<CustomDomainView["state"], { label: string; variant: "success" | "warning" | "destructive" | "secondary"; icon: typeof Check }> = {
  active: { label: "Działa", variant: "success", icon: CheckCircle2 },
  pending_ownership: { label: "Czeka na potwierdzenie własności", variant: "warning", icon: Clock },
  pending_dns: { label: "Czeka na DNS", variant: "warning", icon: Clock },
  pending_verification: { label: "Czeka na weryfikację", variant: "warning", icon: Clock },
  error: { label: "Brak w konfiguracji", variant: "destructive", icon: TriangleAlert },
  unknown: { label: "Nie udało się sprawdzić", variant: "secondary", icon: Info },
};

function CopyValue({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setCopied(true);
          window.setTimeout(() => setCopied(false), 1500);
        } catch {
          // brak uprawnień do schowka — wartość jest widoczna obok
        }
      }}
      className="inline-flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
      aria-label={copied ? "Skopiowano" : `Kopiuj ${value}`}
    >
      {copied ? <Check className="size-4 text-emerald-600" aria-hidden="true" /> : <Copy className="size-4" aria-hidden="true" />}
    </button>
  );
}

function RecordsTable({ records, caption }: { records: DnsRecord[]; caption: string }) {
  return (
    <div className="overflow-hidden rounded-xl border">
      <table className="w-full text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
          <tr>
            <th className="px-3 py-2 font-medium">Typ</th>
            <th className="px-3 py-2 font-medium">Nazwa</th>
            <th className="px-3 py-2 font-medium">Wartość</th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {records.map((r) => (
            <tr key={`${r.type}-${r.name}-${r.value}`}>
              <td className="px-3 py-2 font-mono text-xs font-semibold">{r.type}</td>
              <td className="px-3 py-2">
                <span className="flex items-center gap-1 font-mono text-xs break-all">
                  {r.name}
                  <CopyValue value={r.name} />
                </span>
              </td>
              <td className="px-3 py-2">
                <span className="flex items-center gap-1 font-mono text-xs break-all">
                  {r.value}
                  <CopyValue value={r.value} />
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Zakładka „Domena”: podpięcie własnej domeny, rekordy DNS, status i odłączenie. */
export function CustomDomainPanel({
  eventId,
  apexUrl,
  initialView,
  lockedMessage,
  unavailableMessage,
}: {
  eventId: string;
  apexUrl: string;
  initialView: CustomDomainView | null;
  /** „Dostępne w pakiecie …”, gdy funkcja jest spoza pakietu. */
  lockedMessage: string | null;
  /** Np. środowisko testowe bez integracji z Vercelem. */
  unavailableMessage: string | null;
}) {
  const [view, setView] = useState<CustomDomainView | null>(initialView);
  const [note, setNote] = useState<DomainActionState | null>(null);
  const [pending, startTransition] = useTransition();
  const [state, connect, connecting] = useActionState(async (prev: DomainActionState, form: FormData) => {
    const res = await connectCustomDomain(eventId, prev, form);
    if (res.status === "success" && res.view) setView(res.view);
    return res;
  }, { status: "idle" } as DomainActionState);

  if (lockedMessage) {
    return (
      <div className="flex flex-col gap-3 rounded-2xl border bg-card p-5 shadow-xs sm:flex-row sm:items-center sm:justify-between">
        <p className="flex items-start gap-2 text-sm">
          <Lock className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          {lockedMessage}
        </p>
        <Button asChild variant="outline" className="shrink-0">
          <Link href="/kontakt?pakiet=enterprise">Porozmawiajmy o Enterprise</Link>
        </Button>
      </div>
    );
  }

  const run = (action: () => Promise<DomainActionState>) =>
    startTransition(async () => {
      const res = await action();
      setNote(res);
      if (res.status === "success" && "view" in res) setView(res.view ?? null);
    });

  return (
    <div className="flex flex-col gap-4 rounded-2xl border bg-card p-4 shadow-xs sm:p-5">
      <p className="text-sm text-muted-foreground">
        Strona wydarzenia pod adresem Twojej firmy, np. <span className="font-mono text-foreground">konferencja.twojafirma.pl</span>.
        Adres w eventro.pl działa dalej — linki w mailach i kody QR prowadzą na niego, więc nic się nie zepsuje.
      </p>

      {unavailableMessage && !view && (
        <p className="flex items-start gap-2 rounded-xl bg-muted/50 p-3 text-sm">
          <Info className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          {unavailableMessage}
        </p>
      )}

      {!view && !unavailableMessage && (
        <form action={connect} className="flex flex-col gap-2">
          <Label htmlFor="custom_domain">Twoja domena</Label>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Input
              id="custom_domain"
              name="domain"
              placeholder="konferencja.twojafirma.pl"
              autoComplete="off"
              spellCheck={false}
              inputMode="url"
              className="font-mono sm:max-w-sm"
              aria-invalid={state.status === "error"}
            />
            <Button type="submit" disabled={connecting}>
              <Globe className="size-4" aria-hidden="true" />
              {connecting ? "Dodawanie…" : "Podłącz domenę"}
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            Najprościej użyć subdomeny (np. <span className="font-mono">konferencja.</span>…) — wtedy wystarczy jeden rekord CNAME.
          </p>
          {state.status === "error" && (
            <p role="alert" className="text-sm text-destructive">
              {state.message}
            </p>
          )}
        </form>
      )}

      {view && (
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-base font-semibold break-all">{view.domain}</span>
            {(() => {
              const s = STATE[view.state];
              return (
                <Badge variant={s.variant}>
                  <s.icon aria-hidden="true" />
                  {s.label}
                </Badge>
              );
            })()}
            {view.state === "active" && (
              <a
                href={`https://${view.domain}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-sm text-primary underline-offset-4 hover:underline"
              >
                Otwórz <ExternalLink className="size-3.5" aria-hidden="true" />
              </a>
            )}
          </div>

          {view.state === "active" ? (
            <p className="text-sm text-muted-foreground">
              Strona działa pod Twoją domeną z certyfikatem HTTPS. Wyszukiwarki dostaną ją jako adres główny strony.
            </p>
          ) : (
            <div className="flex flex-col gap-3">
              <p className="text-sm">
                U dostawcy domeny (panel DNS) dodaj {view.ownership ? "oba rekordy" : "rekord"} poniżej. Zmiany DNS zwykle
                działają w kilka minut, czasem do 48 godzin. Certyfikat HTTPS wystawimy automatycznie.
              </p>
              <RecordsTable
                records={view.ownership ? [view.record, view.ownership] : [view.record]}
                caption="Rekordy DNS do dodania"
              />
              {view.ownership && (
                <p className="text-xs text-muted-foreground">
                  Rekord TXT potwierdza, że domena należy do Ciebie — bez niego strona nie ruszy pod tym adresem. Po
                  potwierdzeniu możesz go usunąć.
                </p>
              )}
              {view.verification.length > 0 && (
                <>
                  <p className="text-sm">
                    Domena jest używana gdzie indziej — potwierdź, że należy do Ciebie, dodając także rekord TXT:
                  </p>
                  <RecordsTable records={view.verification} caption="Rekord TXT potwierdzenia własności" />
                </>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            {view.state !== "active" && (
              <Button type="button" variant="outline" disabled={pending} onClick={() => run(() => recheckCustomDomain(eventId))}>
                <RefreshCw className={cn("size-4", pending && "animate-spin")} aria-hidden="true" />
                Sprawdź ponownie
              </Button>
            )}
            <Button
              type="button"
              variant="ghost"
              disabled={pending}
              className="text-muted-foreground"
              onClick={() => {
                if (window.confirm(`Odłączyć ${view.domain}? Strona zostanie pod adresem ${apexUrl.replace(/^https?:\/\//, "")}.`)) {
                  run(() => removeCustomDomain(eventId));
                }
              }}
            >
              <Unlink className="size-4" aria-hidden="true" />
              Odłącz domenę
            </Button>
          </div>
        </div>
      )}

      {note?.message && (
        <p role={note.status === "error" ? "alert" : "status"} className={cn("text-sm", note.status === "error" ? "text-destructive" : "text-muted-foreground")}>
          {note.message}
        </p>
      )}
      {state.status === "success" && state.message && !note && (
        <p role="status" className="text-sm text-muted-foreground">
          {state.message}
        </p>
      )}
    </div>
  );
}

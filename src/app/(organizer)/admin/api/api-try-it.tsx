"use client";

import { useState } from "react";
import { Eye, EyeOff, Play } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { TRY_IT_ENDPOINTS, buildTryItPath, prettyBody, tryItCommands } from "@/lib/api-try-it";
import { cn } from "@/lib/utils";

const SELECT =
  "h-10 w-full rounded-md border bg-background px-3 text-sm shadow-xs focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none";

type Result = { status: number; ms: number; body: string } | { error: string };

/**
 * „Wypróbuj”: prawdziwe zapytanie GET z przeglądarki do /api/v1 z podanym kluczem.
 * Klucz jest tylko w pamięci strony — nie zapisujemy go ani nie wysyłamy nigdzie indziej.
 */
export function ApiTryIt({
  apiKey,
  onKeyChange,
  events,
  baseUrl,
}: {
  apiKey: string;
  onKeyChange: (key: string) => void;
  events: { id: string; name: string }[];
  /** Pełny adres API do podglądu poleceń (zapytanie idzie względnie, z tej samej domeny). */
  baseUrl: string;
}) {
  const [endpointKey, setEndpointKey] = useState(TRY_IT_ENDPOINTS[0].key);
  const [eventId, setEventId] = useState(events[0]?.id ?? "");
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [showKey, setShowKey] = useState(false);
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<Result | null>(null);

  const endpoint = TRY_IT_ENDPOINTS.find((e) => e.key === endpointKey) ?? TRY_IT_ENDPOINTS[0];
  const path = buildTryItPath(endpoint, eventId || null, filters);
  const url = path ? `${baseUrl}${path}` : null;
  const commands = url ? tryItCommands(url, apiKey) : null;

  async function send() {
    if (!path) return;
    setPending(true);
    setResult(null);
    const started = performance.now();
    try {
      const res = await fetch(`/api/v1${path}`, {
        headers: apiKey.trim() ? { Authorization: `Bearer ${apiKey.trim()}` } : {},
        cache: "no-store",
        credentials: "omit",
      });
      const body = prettyBody(await res.text());
      setResult({ status: res.status, ms: Math.round(performance.now() - started), body });
    } catch {
      setResult({ error: "Brak połączenia z API. Sprawdź internet i spróbuj ponownie." });
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-2 sm:col-span-2">
          <Label htmlFor="try_key">Klucz API</Label>
          <div className="flex gap-2">
            <Input
              id="try_key"
              type={showKey ? "text" : "password"}
              value={apiKey}
              onChange={(e) => onKeyChange(e.target.value)}
              placeholder="evk_…"
              autoComplete="off"
              spellCheck={false}
              className="font-mono"
            />
            <Button
              type="button"
              variant="outline"
              size="icon"
              onClick={() => setShowKey((v) => !v)}
              aria-label={showKey ? "Ukryj klucz" : "Pokaż klucz"}
              aria-pressed={showKey}
            >
              {showKey ? <EyeOff className="size-4" aria-hidden="true" /> : <Eye className="size-4" aria-hidden="true" />}
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">Klucz zostaje tylko w tej karcie przeglądarki. Nie zapisujemy go.</p>
        </div>

        <div className="flex flex-col gap-2">
          <Label htmlFor="try_endpoint">Zapytanie</Label>
          <select
            id="try_endpoint"
            value={endpointKey}
            onChange={(e) => {
              setEndpointKey(e.target.value);
              setFilters({});
              setResult(null);
            }}
            className={SELECT}
          >
            {TRY_IT_ENDPOINTS.map((e) => (
              <option key={e.key} value={e.key}>
                GET {e.label}
              </option>
            ))}
          </select>
        </div>

        {endpoint.needsEvent && (
          <div className="flex flex-col gap-2">
            <Label htmlFor="try_event">Wydarzenie</Label>
            {events.length > 0 ? (
              <select id="try_event" value={eventId} onChange={(e) => setEventId(e.target.value)} className={SELECT}>
                {events.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.name}
                  </option>
                ))}
              </select>
            ) : (
              <p className="text-sm text-muted-foreground">Nie masz jeszcze wydarzeń.</p>
            )}
          </div>
        )}

        {(endpoint.filters ?? []).map((f) => (
          <div key={f.name} className="flex flex-col gap-2">
            <Label htmlFor={`try_${f.name}`}>{f.label}</Label>
            <select
              id={`try_${f.name}`}
              value={filters[f.name] ?? ""}
              onChange={(e) => setFilters((prev) => ({ ...prev, [f.name]: e.target.value }))}
              className={SELECT}
            >
              {f.options.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>
        ))}
      </div>

      {url && (
        <p className="flex flex-wrap items-center gap-2 text-sm">
          <Badge variant="indigo">GET</Badge>
          <code className="min-w-0 font-mono text-xs break-all">{url}</code>
        </p>
      )}

      <Button type="button" onClick={send} disabled={pending || !path || !apiKey.trim()} className="w-fit">
        <Play className="size-4" aria-hidden="true" />
        {pending ? "Wysyłanie…" : "Wyślij zapytanie"}
      </Button>
      {!apiKey.trim() && <p className="-mt-2 text-xs text-muted-foreground">Wklej klucz albo utwórz nowy powyżej, a pole wypełni się samo.</p>}

      {result && (
        <div className="flex flex-col gap-2" aria-live="polite">
          {"error" in result ? (
            <p role="alert" className="text-sm text-destructive">
              {result.error}
            </p>
          ) : (
            <>
              <p className="flex items-center gap-2 text-sm">
                <span>Odpowiedź:</span>
                <Badge variant={result.status < 300 ? "success" : result.status < 500 ? "warning" : "destructive"}>
                  {result.status}
                </Badge>
                <span className="text-xs text-muted-foreground">{result.ms} ms</span>
              </p>
              <pre
                tabIndex={0}
                aria-label="Treść odpowiedzi"
                className={cn(
                  "max-h-96 overflow-auto rounded-xl bg-slate-950 p-4 text-xs leading-relaxed text-slate-100",
                  "focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none",
                )}
              >
                <code>{result.body}</code>
              </pre>
            </>
          )}
        </div>
      )}

      {commands && (
        <details className="rounded-xl border p-3 text-sm">
          <summary className="cursor-pointer font-medium">To samo zapytanie w terminalu</summary>
          <div className="mt-3 flex flex-col gap-3">
            <div className="flex flex-col gap-1">
              <span className="text-xs text-muted-foreground">Windows (PowerShell)</span>
              <pre className="overflow-x-auto rounded-lg bg-slate-950 p-3 text-xs text-slate-100">
                <code>{commands.powershell}</code>
              </pre>
            </div>
            <div className="flex flex-col gap-1">
              <span className="text-xs text-muted-foreground">Mac, Linux (curl)</span>
              <pre className="overflow-x-auto rounded-lg bg-slate-950 p-3 text-xs text-slate-100">
                <code>{commands.curl}</code>
              </pre>
            </div>
            <p className="text-xs text-muted-foreground">Zamiast „evk_…” wstaw pełny klucz.</p>
          </div>
        </details>
      )}
    </div>
  );
}

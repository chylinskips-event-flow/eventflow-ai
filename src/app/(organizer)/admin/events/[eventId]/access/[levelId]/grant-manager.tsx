"use client";

import { useMemo, useState, useTransition } from "react";
import { Check, Search, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { capacityLabel, type GrantCandidate } from "@/lib/access-levels-shared";
import { grantAccessTo, revokeAccessFrom } from "../actions";

type Filter = "all" | "granted" | "not_granted";

const FILTERS: { value: Filter; label: string }[] = [
  { value: "all", label: "Wszyscy" },
  { value: "granted", label: "Z dostępem" },
  { value: "not_granted", label: "Bez dostępu" },
];

const timeLabel = (iso: string) =>
  new Date(iso).toLocaleTimeString("pl-PL", { hour: "2-digit", minute: "2-digit" });

export function GrantManager({
  eventId,
  levelId,
  capacity,
  candidates,
}: {
  eventId: string;
  levelId: string;
  capacity: number | null;
  candidates: GrantCandidate[];
}) {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, startTransition] = useTransition();

  const granted = candidates.filter((c) => c.granted).length;
  const remaining = capacity === null ? null : Math.max(capacity - granted, 0);

  const filtered = useMemo(() => {
    const q = search.toLowerCase().trim();
    return candidates.filter((c) => {
      if (filter === "granted" && !c.granted) return false;
      if (filter === "not_granted" && c.granted) return false;
      if (!q) return true;
      const hay = `${c.first_name ?? ""} ${c.last_name ?? ""} ${c.company ?? ""} ${c.email ?? ""}`.toLowerCase();
      return hay.includes(q);
    });
  }, [candidates, filter, search]);

  const selectedToGrant = candidates.filter((c) => selected.has(c.id) && !c.granted).map((c) => c.id);
  const selectedToRevoke = candidates.filter((c) => selected.has(c.id) && c.granted).map((c) => c.id);
  const allVisibleSelected = filtered.length > 0 && filtered.every((c) => selected.has(c.id));

  function toggle(id: string, on: boolean) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  function toggleVisible(on: boolean) {
    setSelected((prev) => {
      const next = new Set(prev);
      for (const c of filtered) {
        if (on) next.add(c.id);
        else next.delete(c.id);
      }
      return next;
    });
  }

  function run(action: () => Promise<{ ok: true; message?: string } | { ok: false; error: string }>, done: string) {
    setMessage(null);
    startTransition(async () => {
      try {
        const result = await action();
        if (result.ok) {
          setSelected(new Set());
          setMessage({ ok: true, text: result.message ?? done });
        } else setMessage({ ok: false, text: result.error });
      } catch {
        setMessage({ ok: false, text: "Nie udało się zapisać. Spróbuj ponownie." });
      }
    });
  }

  if (candidates.length === 0) {
    return (
      <div className="flex flex-col items-center gap-2 py-8 text-center text-muted-foreground">
        <Users className="size-8 opacity-40" />
        <p className="text-sm">
          Nie ma jeszcze zatwierdzonych uczestników. Dostęp można nadać tylko osobom zatwierdzonym.
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className="text-lg font-semibold tabular-nums">{capacityLabel(granted, capacity)}</span>
        {remaining !== null && (
          <span className="text-sm text-muted-foreground">
            {remaining === 0 ? "Brak wolnych miejsc" : `Wolne miejsca: ${remaining}`}
          </span>
        )}
      </div>

      <div className="relative">
        <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          placeholder="Szukaj po nazwisku, firmie lub e-mailu…"
          aria-label="Szukaj uczestnika"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="pl-9"
        />
      </div>

      <div className="flex flex-wrap gap-1" role="group" aria-label="Filtr listy">
        {FILTERS.map((f) => (
          <button
            key={f.value}
            type="button"
            aria-pressed={filter === f.value}
            onClick={() => setFilter(f.value)}
            className={`rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
              filter === f.value
                ? "bg-primary text-primary-foreground"
                : "bg-muted text-muted-foreground hover:bg-muted/80"
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      <div className="sticky top-14 z-10 flex flex-wrap items-center gap-2 border-b bg-background py-2">
        <label className="flex items-center gap-2 text-sm">
          <Checkbox
            checked={allVisibleSelected}
            onCheckedChange={(v) => toggleVisible(v === true)}
            aria-label="Zaznacz wszystkich widocznych"
          />
          Zaznacz widocznych ({filtered.length})
        </label>
        <div className="ml-auto flex flex-wrap gap-2">
          <Button
            size="sm"
            disabled={pending || selectedToGrant.length === 0}
            onClick={() => run(() => grantAccessTo(eventId, levelId, selectedToGrant), "Nadano dostęp.")}
          >
            Nadaj dostęp ({selectedToGrant.length})
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={pending || selectedToRevoke.length === 0}
            onClick={() => {
              if (!confirm(`Odebrać dostęp ${selectedToRevoke.length} os.? Zapisane wejścia tych osób też zostaną usunięte.`)) {
                return;
              }
              run(() => revokeAccessFrom(eventId, levelId, selectedToRevoke), "Odebrano dostęp.");
            }}
          >
            Odbierz dostęp ({selectedToRevoke.length})
          </Button>
        </div>
      </div>

      <div aria-live="polite">
        {message && (
          <p className={`text-sm ${message.ok ? "text-green-700 dark:text-green-400" : "text-destructive"}`}>
            {message.text}
          </p>
        )}
      </div>

      <ul className="flex flex-col gap-1">
        {filtered.length === 0 && <li className="py-6 text-center text-sm text-muted-foreground">Brak wyników</li>}
        {filtered.map((c) => {
          const name = [c.first_name, c.last_name].filter(Boolean).join(" ") || "Uczestnik";
          const inputId = `grant-${c.id}`;
          return (
            <li key={c.id} className="flex items-center gap-3 rounded-lg border bg-card px-4 py-3">
              <Checkbox
                id={inputId}
                checked={selected.has(c.id)}
                onCheckedChange={(v) => toggle(c.id, v === true)}
              />
              <label htmlFor={inputId} className="min-w-0 flex-1 cursor-pointer">
                <span className="block truncate text-sm font-medium">{name}</span>
                <span className="block truncate text-xs text-muted-foreground">
                  {[c.company, c.email].filter(Boolean).join(" · ")}
                </span>
              </label>
              {c.granted ? (
                <span className="shrink-0 text-xs font-medium text-green-700 dark:text-green-400">
                  <Check className="mr-0.5 inline size-3" />
                  {c.checked_in_at ? `Wszedł ${timeLabel(c.checked_in_at)}` : "Ma dostęp"}
                </span>
              ) : (
                <span className="shrink-0 text-xs text-muted-foreground">Bez dostępu</span>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

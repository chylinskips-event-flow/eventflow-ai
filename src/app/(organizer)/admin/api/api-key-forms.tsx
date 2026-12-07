"use client";

import { useActionState, useEffect, useState, useTransition } from "react";
import { Check, Copy, KeyRound, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { createApiKey, revokeApiKey, type ApiKeyState } from "./actions";

/** Tworzenie klucza; pełny klucz widoczny tylko raz, zaraz po utworzeniu. */
export function CreateApiKeyForm({ onCreated }: { onCreated?: (key: string) => void } = {}) {
  const [state, action, pending] = useActionState(createApiKey, { status: "idle" } as ApiKeyState);
  // Nowy klucz od razu do „Wypróbuj” (tylko w pamięci strony).
  useEffect(() => {
    if (state.status === "success" && state.key) onCreated?.(state.key);
  }, [state, onCreated]);

  return (
    <div className="flex flex-col gap-4">
      {state.status === "success" && state.key && <NewKeyBox key={state.key} value={state.key} />}

      <form action={action} className="flex flex-col gap-3">
        <div className="flex flex-col gap-2">
          <Label htmlFor="api_key_name">Nazwa klucza</Label>
          <Input id="api_key_name" name="name" maxLength={80} placeholder="np. CRM, formularz na stronie" className="sm:max-w-sm" />
        </div>
        <label className="flex items-start gap-2.5 text-sm">
          <Checkbox name="can_write" className="mt-0.5" />
          <span>
            <span className="font-medium">Zapis: dodawanie uczestników</span>
            <span className="block text-xs text-muted-foreground">Bez tego klucz może tylko odczytywać dane.</span>
          </span>
        </label>
        {state.status === "error" && (
          <p role="alert" className="text-sm text-destructive">
            {state.message}
          </p>
        )}
        <Button type="submit" disabled={pending} className="w-fit">
          <KeyRound className="size-4" aria-hidden="true" />
          {pending ? "Tworzenie…" : "Utwórz klucz"}
        </Button>
      </form>
    </div>
  );
}

/** Pełny klucz zaraz po utworzeniu (stan „Skopiowano” osobny dla każdego klucza). */
function NewKeyBox({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div role="status" className="flex flex-col gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100">
      <p className="flex items-start gap-2 font-medium">
        <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        Skopiuj klucz teraz, bo później nie będzie można go zobaczyć. Wpisaliśmy go też w „Wypróbuj” poniżej.
      </p>
      <div className="flex items-center gap-2">
        <code className="min-w-0 flex-1 rounded-md border bg-background px-3 py-2 font-mono text-xs break-all text-foreground">{value}</code>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(value);
              setCopied(true);
            } catch {
              // brak dostępu do schowka — klucz jest widoczny obok
            }
          }}
        >
          {copied ? <Check className="size-4" aria-hidden="true" /> : <Copy className="size-4" aria-hidden="true" />}
          {copied ? "Skopiowano" : "Kopiuj"}
        </Button>
      </div>
    </div>
  );
}

export function RevokeApiKeyButton({ keyId, name }: { keyId: string; name: string }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="flex flex-col items-end gap-1">
      <Button
        type="button"
        variant="ghost"
        size="sm"
        disabled={pending}
        className={cn("text-destructive hover:text-destructive")}
        onClick={() => {
          if (!window.confirm(`Unieważnić klucz „${name}”? Integracje, które go używają, przestaną działać od razu.`)) return;
          start(async () => {
            const res = await revokeApiKey(keyId);
            setError(res.status === "error" ? (res.message ?? "Błąd") : null);
          });
        }}
      >
        {pending ? "Unieważnianie…" : "Unieważnij"}
      </Button>
      {error && (
        <span role="alert" className="text-xs text-destructive">
          {error}
        </span>
      )}
    </span>
  );
}

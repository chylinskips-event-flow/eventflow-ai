"use client";

import { useState } from "react";
import { KeyRound, Play } from "lucide-react";
import { CreateApiKeyForm } from "./api-key-forms";
import { ApiTryIt } from "./api-try-it";

/**
 * Klucze i „Wypróbuj” we wspólnym stanie: klucz utworzony na stronie od razu trafia do pola
 * testu. Lista kluczy przychodzi z serwera.
 */
export function ApiWorkbench({
  keysList,
  events,
  baseUrl,
}: {
  keysList: React.ReactNode;
  events: { id: string; name: string }[];
  baseUrl: string;
}) {
  const [key, setKey] = useState("");
  return (
    <>
      <section aria-labelledby="keys-heading" className="flex flex-col gap-5 rounded-2xl border bg-card p-5 shadow-sm sm:p-6">
        <h2 id="keys-heading" className="flex items-center gap-2 font-semibold">
          <KeyRound className="size-4 text-primary" aria-hidden="true" />
          Klucze API
        </h2>
        {keysList}
        <div className="border-t pt-5">
          <CreateApiKeyForm onCreated={setKey} />
        </div>
      </section>

      <section aria-labelledby="try-heading" className="flex flex-col gap-4 rounded-2xl border bg-card p-5 shadow-sm sm:p-6">
        <div>
          <h2 id="try-heading" className="flex items-center gap-2 font-semibold">
            <Play className="size-4 text-primary" aria-hidden="true" />
            Wypróbuj
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Prawdziwe zapytanie do API bez terminala — tylko odczyt, nic nie zmienia w danych.
          </p>
        </div>
        <ApiTryIt apiKey={key} onKeyChange={setKey} events={events} baseUrl={baseUrl} />
      </section>
    </>
  );
}

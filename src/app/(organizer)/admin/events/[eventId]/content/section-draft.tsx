"use client";

import { createContext, useContext, useEffect } from "react";

/** Okno edycji sekcji odbiera tu bieżącą (niezapisaną) treść formularza — do podglądu na żywo. */
export const SectionDraftContext = createContext<((content: Record<string, unknown>) => void) | null>(null);

/** Formularz sekcji zgłasza treść, którą zapisałby teraz (ten sam obiekt co przy zapisie). */
export function useReportDraft(content: Record<string, unknown>) {
  const report = useContext(SectionDraftContext);
  const json = JSON.stringify(content);
  useEffect(() => {
    report?.(JSON.parse(json) as Record<string, unknown>);
  }, [json, report]);
}

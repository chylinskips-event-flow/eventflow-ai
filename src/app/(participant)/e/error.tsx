"use client";

import { ErrorScreen } from "@/components/error-screen";

// Błąd w samym layoucie wydarzenia (np. baza chwilowo nie odpowiada przy sprawdzaniu uczestnika albo
// wydarzenia) — [slug]/error.tsx go nie łapie, bo leży wewnątrz tego layoutu. Tak samo jak tam: bez logo
// Eventro i bez „Strony głównej” (strona może działać pod marką organizatora), z „Spróbuj ponownie”.
export default function EventLayoutError({
  error,
  unstable_retry,
}: {
  error: Error & { digest?: string };
  unstable_retry: () => void;
}) {
  return <ErrorScreen error={error} onRetry={unstable_retry} homeHref={null} showLogo={false} />;
}

"use client";

import { ErrorScreen } from "@/components/error-screen";

// Nieoczekiwany błąd strony (poza głównym layoutem) — polski ekran z ponowieniem.
export default function AppError({
  error,
  unstable_retry,
}: {
  error: Error & { digest?: string };
  unstable_retry: () => void;
}) {
  return <ErrorScreen error={error} onRetry={unstable_retry} />;
}

"use client";

import { ErrorScreen } from "@/components/error-screen";

// Błąd na stronach wydarzenia: bez logo Eventro i bez „Strony głównej” (strona może działać
// pod marką organizatora, a „/” na subdomenie to strona wydarzenia).
export default function EventError({
  error,
  unstable_retry,
}: {
  error: Error & { digest?: string };
  unstable_retry: () => void;
}) {
  return <ErrorScreen error={error} onRetry={unstable_retry} homeHref={null} showLogo={false} />;
}

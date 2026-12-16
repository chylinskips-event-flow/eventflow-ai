"use client";

import { ErrorScreen } from "@/components/error-screen";

// Błąd w osadzonym widżecie (iframe na stronie organizatora): bez logo Eventro i bez „Strony głównej”.
export default function EmbedError({
  error,
  unstable_retry,
}: {
  error: Error & { digest?: string };
  unstable_retry: () => void;
}) {
  return <ErrorScreen error={error} onRetry={unstable_retry} homeHref={null} showLogo={false} />;
}

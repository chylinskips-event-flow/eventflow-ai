"use client";

import { ErrorScreen } from "@/components/error-screen";
import { BRAND_NAME } from "@/lib/brand";
import "./globals.css";

// Błąd w głównym layoucie — zastępuje cały dokument, więc ma własne <html>, <body> i style.
// Bez next/font: ekran awaryjny nie dociąga czcionek (czcionka systemowa wystarczy).
export default function GlobalError({
  error,
  unstable_retry,
}: {
  error: Error & { digest?: string };
  unstable_retry: () => void;
}) {
  return (
    <html lang="pl" className="h-full antialiased">
      <body className="flex min-h-full flex-col">
        <title>{`Coś poszło nie tak · ${BRAND_NAME}`}</title>
        <ErrorScreen error={error} onRetry={unstable_retry} />
      </body>
    </html>
  );
}

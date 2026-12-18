import { cookies, headers } from "next/headers";
import Link from "next/link";
import { createAdminClient } from "@/lib/supabase/admin";
import { CheckCircle2, Clock, LinkIcon, XCircle } from "lucide-react";
import { getOrigin } from "@/lib/request-origin";
import { buildEventInternalPath } from "@/lib/event-url";
import { getEventBySlugForRegistration } from "@/lib/events";
import { CHECKOUT_SESSION_COOKIE, isOwnCheckoutSession } from "@/lib/checkout-return";
import { Button } from "@/components/ui/button";
import { EventFormShell } from "@/components/participant/event-form-shell";
import { CheckoutResultCard } from "../result-card";
import { parseStoredInvoiceData } from "@/lib/invoice-request-core";
import { getInvoiceIssuerName } from "@/lib/invoice-requests";

export default async function CheckoutReturnPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ sessionId?: string }>;
}) {
  const { slug } = await params;
  const { sessionId } = await searchParams;
  const origin = getOrigin(await headers());
  const eventRoot = buildEventInternalPath(slug, "", origin) || "/";
  const event = await getEventBySlugForRegistration(slug);
  const shell = (children: React.ReactNode) => (
    <EventFormShell event={event} eyebrow="Płatność" title={event?.name ?? "Wydarzenie"} width="sm">
      {children}
    </EventFormShell>
  );
  const backButton = (
    <Button asChild size="lg" variant="outline">
      <Link href={eventRoot}>Przejdź do strony wydarzenia</Link>
    </Button>
  );

  if (!sessionId) {
    return shell(
      <CheckoutResultCard
        icon={LinkIcon}
        tone="neutral"
        title="Nieprawidłowe zamówienie"
        actions={
          <Button asChild size="lg">
            <Link href={eventRoot}>Wróć do strony wydarzenia</Link>
          </Button>
        }
      >
        <p className="text-muted-foreground">Ten link nie wskazuje żadnego zamówienia.</p>
      </CheckoutResultCard>,
    );
  }


  const supabase = createAdminClient();
  const { data: order } = await supabase
    .from("orders")
    .select("status, buyer_email, buyer_name, invoice_data")
    .eq("p24_session_id", sessionId)
    .maybeSingle();

  const status = order?.status ?? "unknown";

  if (status === "paid") {
    const firstName = order!.buyer_name.split(" ")[0];
    const email = order!.buyer_email;
    // Przeglądarka, która rozpoczęła płatność, przechodzi do panelu uczestnika (logowanie jak po
    // bilecie darmowym). Inna przeglądarka — strona wydarzenia, dostęp przez link z maila.
    const ownSession = isOwnCheckoutSession(
      (await cookies()).get(CHECKOUT_SESSION_COOKIE)?.value,
      sessionId,
    );
    // Prośba o fakturę: fakturę wystawia organizator (nie Eventro). Adres do faktury tylko
    // w przeglądarce, która rozpoczęła płatność.
    const invoice = parseStoredInvoiceData(order!.invoice_data);
    const issuer = invoice && event ? await getInvoiceIssuerName(event.organization_id) : null;
    return shell(
      <CheckoutResultCard
        icon={CheckCircle2}
        tone="success"
        title="Płatność potwierdzona!"
        actions={
          <Button asChild size="lg">
            {ownSession ? (
              <Link
                href={buildEventInternalPath(
                  slug,
                  `/checkout/return/panel?sessionId=${encodeURIComponent(sessionId)}`,
                  origin,
                )}
                prefetch={false}
              >
                Przejdź do panelu uczestnika
              </Link>
            ) : (
              <Link href={eventRoot}>Przejdź do strony wydarzenia</Link>
            )}
          </Button>
        }
      >
        <p className="text-muted-foreground">
          Dzięki, {firstName}! Bilet wysłaliśmy na adres{" "}
          <strong className="break-words text-foreground">{email}</strong>. W wiadomości znajdziesz kod QR
          i link do panelu uczestnika.
        </p>
        {invoice && (
          <p className="mt-2 text-sm text-muted-foreground" data-testid="invoice-info">
            Fakturę wystawi organizator{issuer ? <> <strong className="text-foreground">{issuer}</strong></> : null} i
            prześle ją na{" "}
            {ownSession ? (
              <>
                adres <strong className="break-words text-foreground">{invoice.email}</strong>
              </>
            ) : (
              "adres podany w zamówieniu"
            )}
            .
          </p>
        )}
      </CheckoutResultCard>,
    );
  }

  if (status === "paid_overbooked") {
    // Płatność potwierdzona, ale bez biletu: brak wolnego miejsca (pula wyczerpana po wygaśnięciu
    // rezerwacji albo limit uczestników wydarzenia) lub adres był już zarejestrowany na to
    // wydarzenie. Organizator dostał powiadomienie i skontaktuje się w sprawie zwrotu.
    return shell(
      <CheckoutResultCard icon={Clock} tone="pending" title="Płatność przyjęta, bilet nie został wystawiony" actions={backButton}>
        <p className="text-muted-foreground">
          W chwili potwierdzenia płatności na wydarzeniu nie było już wolnych miejsc albo ten adres
          e-mail był już zarejestrowany na to wydarzenie. Bilet nie został wystawiony. Organizator
          otrzymał powiadomienie i skontaktuje się z Tobą w sprawie zwrotu płatności.
        </p>
      </CheckoutResultCard>,
    );
  }

  if (status === "failed" || status === "cancelled") {
    return shell(
      <CheckoutResultCard
        icon={XCircle}
        tone="error"
        title="Płatność nieudana"
        actions={
          <Button asChild size="lg">
            <Link href={`${eventRoot}#register`}>Spróbuj ponownie</Link>
          </Button>
        }
      >
        <p className="text-muted-foreground">
          Płatność nie została zrealizowana. Żadne środki nie zostały pobrane. Możesz spróbować
          ponownie.
        </p>
      </CheckoutResultCard>,
    );
  }

  // pending or unknown — webhook not yet received
  return shell(
    <CheckoutResultCard icon={Clock} tone="pending" title="Przetwarzamy płatność" actions={backButton}>
      <p className="text-muted-foreground">
        Potwierdzenie płatności jest w drodze. Wyślemy Ci bilet mailem, gdy tylko otrzymamy
        potwierdzenie od Przelewy24 (zwykle kilka sekund).
      </p>
      <p className="mt-2 text-xs text-muted-foreground">
        Jeśli nie dostaniesz e-maila w ciągu kilku minut, sprawdź folder spam lub skontaktuj się
        z organizatorem.
      </p>
    </CheckoutResultCard>,
  );
}

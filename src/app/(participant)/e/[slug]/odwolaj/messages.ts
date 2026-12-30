import type { CancelResult, CancellationAccess } from "@/lib/registration-terms";

// Teksty wspólne dla strony i akcji odwołania (plik „use server” nie może eksportować stałych).

export const CANCEL_UNKNOWN_MESSAGE =
  "Nie rozpoznaliśmy Twojej rezerwacji na tym urządzeniu. Otwórz link „Odwołaj rezerwację” z maila, który od nas dostałeś(-aś).";
export const CANCEL_CHANGED_MESSAGE = "Ta strona jest nieaktualna. Odśwież ją i spróbuj ponownie.";
export const CANCEL_RATE_LIMITED_MESSAGE = "Zbyt wiele prób w krótkim czasie. Odczekaj kilka minut i spróbuj ponownie.";
export const CANCEL_FAILED_MESSAGE = "Nie udało się odwołać rezerwacji. Spróbuj ponownie za chwilę.";
export const CANCEL_NOW_LATE_MESSAGE =
  "Termin bezpłatnego odwołania minął, zanim wysłano formularz. Rezerwacja nie została odwołana. Przeczytaj, co to oznacza, i potwierdź ponownie.";

const CONTACT = "Jeśli nie możesz przyjść, napisz do organizatora.";

/** Dlaczego nie można odwołać rezerwacji na tej stronie. */
export function notOfferedMessage(reason: CancellationAccess["reason"]): string {
  switch (reason) {
    case "checked_in":
      return "Potwierdziliśmy już Twoje wejście na wydarzenie, więc nie można odwołać tej rezerwacji.";
    case "ended":
      return "To wydarzenie już się zakończyło, więc nie można odwołać rezerwacji.";
    case "inactive":
      return "Ta rezerwacja nie jest aktywna.";
    case "not_self_registered":
      return `Tej rezerwacji nie można odwołać w Eventro. ${CONTACT}`;
    default:
      return `To wydarzenie nie korzysta z odwoływania rezerwacji w Eventro. ${CONTACT}`;
  }
}

/** Komunikat po nieudanej próbie odwołania. */
export function cancelResultMessage(result: Exclude<CancelResult, "cancelled" | "already_cancelled">): string {
  switch (result) {
    case "checked_in":
      return notOfferedMessage("checked_in");
    case "ended":
      return notOfferedMessage("ended");
    case "not_allowed":
      return notOfferedMessage("not_self_registered");
    case "not_found":
      return notOfferedMessage("inactive");
    case "unavailable":
      return notOfferedMessage("off");
    default:
      return CANCEL_FAILED_MESSAGE;
  }
}

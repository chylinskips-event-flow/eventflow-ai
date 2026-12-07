"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { safeNextPath } from "@/lib/auth-callback";
import { normalizeTotpCode } from "@/lib/mfa-core";

// Weryfikacja dwuetapowa (TOTP) organizatora: włączenie, wyłączenie i kod przy logowaniu.
// Wszystko na sesji z ciasteczek (klient serwerowy) — Supabase Auth sam pilnuje,
// że zmienia się tylko składniki zalogowanego użytkownika, i limituje próby kodu.

export type TotpEnrollment =
  | { status: "ok"; factorId: string; qrCode: string; secret: string }
  | { status: "error"; message: string };

export type MfaFormState = { status: "idle" } | { status: "done" } | { status: "error"; message: string };

const WRONG_CODE = "Kod jest nieprawidłowy albo wygasł. Wpisz aktualny kod z aplikacji.";
const BAD_FORMAT = "Wpisz 6 cyfr z aplikacji uwierzytelniającej.";

/** Rozpoczyna włączanie 2FA: nowy składnik TOTP (kod QR i klucz do ręcznego wpisania). */
export async function startTotpEnrollment(): Promise<TotpEnrollment> {
  const supabase = await createClient();
  const { data: factors, error: listError } = await supabase.auth.mfa.listFactors();
  if (listError) return { status: "error", message: "Nie udało się sprawdzić ustawień konta. Spróbuj ponownie." };
  if (factors.totp.some((f) => f.status === "verified")) {
    return { status: "error", message: "Weryfikacja dwuetapowa jest już włączona." };
  }
  // Porzucone wcześniej próby (niepotwierdzone składniki) usuwamy, żeby nie zostawały w koncie.
  await Promise.all(
    factors.all
      .filter((f) => f.factor_type === "totp" && f.status !== "verified")
      .map((f) => supabase.auth.mfa.unenroll({ factorId: f.id })),
  );
  const { data, error } = await supabase.auth.mfa.enroll({
    factorType: "totp",
    issuer: "Eventro",
    friendlyName: `Aplikacja ${new Date().toISOString().slice(0, 19)}`,
  });
  if (error || !data) return { status: "error", message: "Nie udało się przygotować kodu QR. Spróbuj ponownie." };
  return { status: "ok", factorId: data.id, qrCode: data.totp.qr_code, secret: data.totp.secret };
}

/** Kończy włączanie 2FA: pierwszy kod z aplikacji potwierdza składnik (sesja przechodzi na aal2). */
export async function confirmTotpEnrollment(_prev: MfaFormState, formData: FormData): Promise<MfaFormState> {
  const code = normalizeTotpCode(formData.get("code"));
  const factorId = formData.get("factorId");
  if (!code) return { status: "error", message: BAD_FORMAT };
  if (typeof factorId !== "string" || !factorId) return { status: "error", message: "Zacznij od nowa: odśwież stronę." };
  const supabase = await createClient();
  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code });
  if (error) return { status: "error", message: WRONG_CODE };
  revalidatePath("/admin/konto");
  return { status: "done" };
}

/** Wyłącza 2FA — po podaniu aktualnego kodu (sama otwarta sesja nie wystarczy). */
export async function disableTotp(_prev: MfaFormState, formData: FormData): Promise<MfaFormState> {
  const code = normalizeTotpCode(formData.get("code"));
  if (!code) return { status: "error", message: BAD_FORMAT };
  const supabase = await createClient();
  const { data: factors } = await supabase.auth.mfa.listFactors();
  const verified = (factors?.totp ?? []).filter((f) => f.status === "verified");
  if (!verified.length) return { status: "done" };
  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: verified[0].id, code });
  if (error) return { status: "error", message: WRONG_CODE };
  for (const factor of verified) {
    const { error: unenrollError } = await supabase.auth.mfa.unenroll({ factorId: factor.id });
    if (unenrollError) return { status: "error", message: "Nie udało się wyłączyć weryfikacji. Spróbuj ponownie." };
  }
  revalidatePath("/admin/konto");
  return { status: "done" };
}

/** Drugi krok logowania: kod z aplikacji, potem cel (`next`). */
export async function verifyLoginCode(_prev: MfaFormState, formData: FormData): Promise<MfaFormState> {
  const code = normalizeTotpCode(formData.get("code"));
  const next = safeNextPath(typeof formData.get("next") === "string" ? (formData.get("next") as string) : null);
  if (!code) return { status: "error", message: BAD_FORMAT };
  const supabase = await createClient();
  const { data: factors, error: listError } = await supabase.auth.mfa.listFactors();
  if (listError) redirect("/login");
  const factor = factors.totp.find((f) => f.status === "verified");
  if (!factor) redirect(next);
  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code });
  if (error) return { status: "error", message: WRONG_CODE };
  redirect(next);
}

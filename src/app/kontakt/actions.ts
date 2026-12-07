"use server";

import { createHash } from "node:crypto";
import { headers } from "next/headers";
import { clientIpFromHeaders } from "@/lib/access-link-core";
import { EMAIL_REPLY_TO } from "@/lib/email/config";
import { emailDetails, emailText, escapeHtml, renderEmail } from "@/lib/email/layout";
import { sendAppEmail } from "@/lib/email/send";
import { getPublicPlans } from "@/lib/plans-public";
import {
  INQUIRY_RATE_LIMIT,
  isHoneypotFilled,
  needLabel,
  parseInquiry,
  type InquiryInput,
} from "@/lib/sales-inquiry";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export type InquiryState =
  | { status: "idle" }
  | { status: "error"; message: string; field?: string }
  | { status: "success"; email: string };

function ipHash(ip: string): string {
  return createHash("sha256").update(`eventro-inquiry:ip:${ip}`).digest("hex");
}

/**
 * Zapytanie z /kontakt: walidacja → limit na IP → zapis (sales_inquiries) → mail do zespołu.
 * Wystarczy, że uda się jedno z dwóch (zapis albo mail) — wtedy zgłoszenie nie przepada.
 */
export async function submitInquiry(_prev: InquiryState, form: FormData): Promise<InquiryState> {
  const plans = await getPublicPlans();
  const parsed = parseInquiry(form, plans.map((p) => p.key));
  if (!parsed.ok) return { status: "error", message: parsed.error, field: parsed.field };
  if (isHoneypotFilled(form)) return { status: "success", email: parsed.data.email };

  const admin = createAdminClient();
  const hash = ipHash(clientIpFromHeaders(await headers()));
  const since = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const { count, error: countError } = await admin
    .from("sales_inquiries")
    .select("id", { count: "exact", head: true })
    .eq("ip_hash", hash)
    .gte("created_at", since);
  if (!countError && (count ?? 0) >= INQUIRY_RATE_LIMIT) {
    return { status: "error", message: `Wysłano już kilka zapytań. Spróbuj za godzinę albo napisz na ${EMAIL_REPLY_TO}.` };
  }

  // Zalogowany organizator — łączymy zapytanie z kontem (ułatwia odpowiedź). Bez sesji: null.
  let userId: string | null = null;
  let organizationId: string | null = null;
  try {
    const supabase = await createClient();
    const { data } = await supabase.auth.getUser();
    if (data.user) {
      userId = data.user.id;
      // Organizacja konta: własna albo ta, w której zespole jest.
      const { data: org } = await supabase.rpc("current_user_org_role");
      organizationId = (org as { organization_id: string }[] | null)?.[0]?.organization_id ?? null;
    }
  } catch {
    // brak sesji — zapytanie anonimowe
  }

  const { error: insertError } = await admin.from("sales_inquiries").insert({
    ...parsed.data,
    user_id: userId,
    organization_id: organizationId,
    ip_hash: hash,
  });
  if (insertError) console.error("[inquiry] insert failed:", insertError.message);

  let mailed = true;
  try {
    const planName = plans.find((p) => p.key === parsed.data.plan_key)?.name ?? null;
    await sendAppEmail({
      to: EMAIL_REPLY_TO,
      replyTo: parsed.data.email,
      subject: `Zapytanie${planName ? ` (${planName})` : ""}: ${parsed.data.company}`,
      html: inquiryEmailHtml(parsed.data, planName),
    });
  } catch (err) {
    mailed = false;
    console.error("[inquiry] email failed:", err instanceof Error ? err.message : err);
  }

  if (insertError && !mailed) {
    return { status: "error", message: `Nie udało się wysłać zapytania. Napisz do nas na ${EMAIL_REPLY_TO}.` };
  }
  return { status: "success", email: parsed.data.email };
}

function inquiryEmailHtml(d: InquiryInput, planName: string | null): string {
  const rows: [string, string][] = [
    ["Pakiet", planName ?? "—"],
    ["Osoba", d.name],
    ["E-mail", d.email],
    ["Firma", d.company],
    ["Telefon", d.phone ?? "—"],
    ["Uczestnicy na wydarzenie", d.attendees ?? "—"],
    ["Wydarzenia w roku", d.events_per_year ?? "—"],
    ["Potrzeby", d.needs.length ? d.needs.map(needLabel).join(", ") : "—"],
  ];
  return renderEmail({
    title: "Nowe zapytanie",
    eyebrow: planName ? `Pakiet ${planName}` : "Kontakt",
    heading: escapeHtml(d.company),
    contentHtml: [
      emailDetails(rows.map(([label, value]) => [label, escapeHtml(value)] as [string, string])),
      d.message ? emailText(escapeHtml(d.message).replace(/\n/g, "<br />")) : "",
      emailText("Odpowiedz na ten mail, a wiadomość trafi bezpośrednio do osoby, która wysłała zapytanie."),
    ]
      .filter(Boolean)
      .join("\n      "),
  });
}

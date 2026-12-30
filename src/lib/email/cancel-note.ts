import { createAdminClient } from "@/lib/supabase/admin";
import type { Event } from "@/lib/events";
import { buildCancelLink } from "@/lib/cancel-link";
import { TransientDbError } from "@/lib/db-errors";
import { emailNotice, escapeHtml } from "@/lib/email/layout";
import { getNoShowConfig, hasNoShowColumns, mailNotice } from "@/lib/no-show-core";
import { getCancellationAccess, readRegistrationTerms } from "@/lib/registration-terms";

// Dopisek do maila z biletem i maila o oczekiwaniu: warunki zaakceptowane przy zapisie i link
// „Odwołaj rezerwację”. Dodawany poza szablonem, więc jest też w szablonach zmienionych przez organizatora.

export type CancelNote = {
  /** Zaakceptowana treść warunków i to, co zmieniło się od zapisu (zwykły tekst); null = osoba bez opłaty. */
  notice: string | null;
  url: string;
};

/**
 * Dopisek dla uczestnika albo null (wydarzenie bez opłaty i danych do faktury, brak migracji, osoba
 * z biletu, importu albo od partnera, po zameldowaniu, po wydarzeniu). Błąd bazy → TransientDbError:
 * mail z kolejki pójdzie ponownie, zamiast wyjść bez warunków.
 */
export async function loadCancelNote(p: {
  event: Event;
  attendeeId: string;
  qrCodeToken: string;
  origin: string;
}): Promise<CancelNote | null> {
  const { event, attendeeId } = p;
  if (!hasNoShowColumns(event)) return null;
  // Opłata wyłączona po zapisie: dopisek dostają tylko osoby, które warunki już zaakceptowały.
  if (!getNoShowConfig(event).active && !(await readRegistrationTerms(attendeeId, event.id))) return null;

  const { data, error } = await createAdminClient()
    .from("attendees")
    .select("id, status, checked_in_at, imported_at, partner_id")
    .eq("id", attendeeId)
    .eq("event_id", event.id)
    .maybeSingle();
  if (error) throw new TransientDbError("cancel note attendee", error.code);
  if (!data) return null;
  const access = await getCancellationAccess(event, data as Parameters<typeof getCancellationAccess>[1]);
  if (!access.offered) return null;
  return {
    notice: mailNotice(access.terms, event.timezone, data.status === "pending", new Date(), event),
    url: buildCancelLink(event.slug, p.qrCodeToken, p.origin),
  };
}

/**
 * Wstawia dopisek na końcu zewnętrznej komórki szkieletu maila (nad zamknięciem `</td>`), żeby
 * dziedziczył szerokość 580 px i padding kontenera. Gdy znaczników nie ma (szablon zmieniony przez
 * organizatora), dopisek trafia przed </body>. Tekst warunków jest escapowany.
 */
export function withCancelNote(html: string, note: CancelNote | null): string {
  if (!note) return html;
  const text = note.notice ?? "Jeśli nie możesz przyjść, odwołaj rezerwację, żeby zwolnić miejsce.";
  const block =
    `<div style="max-width: 580px; margin: 16px auto 0;">` +
    emailNotice(
      `${escapeHtml(text)}<br><a href="${escapeHtml(note.url)}" style="color: inherit; font-weight: bold;">Odwołaj rezerwację</a>`,
      note.notice ? "warning" : "info",
    ) +
    `</div>`;
  const lower = html.toLowerCase();
  const bodyEnd = lower.lastIndexOf("</body>");
  if (bodyEnd === -1) return html + block;
  // Zewnętrzna tabela szkieletu jest ostatnią </table> przed </body>; jej komórka kończy się tuż przed nią.
  const outerTableEnd = lower.lastIndexOf("</table>", bodyEnd);
  const outerCellEnd = outerTableEnd === -1 ? -1 : lower.lastIndexOf("</td>", outerTableEnd);
  const at = outerCellEnd === -1 ? bodyEnd : outerCellEnd;
  return html.slice(0, at) + block + html.slice(at);
}

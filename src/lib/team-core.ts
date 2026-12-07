// Zespół organizacji — czysta logika zaproszeń (testowana jednostkowo).
import { createHash, randomBytes } from "node:crypto";

export const TEAM_INVITE_TTL_DAYS = 7;
export const TEAM_MAX_MEMBERS = 50;

/** Token do linku zaproszenia (w bazie tylko jego skrót). */
export function newInviteToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashInviteToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** Token z adresu: tylko znaki base64url o oczekiwanej długości (inne nie trafiają do bazy). */
export function isInviteTokenShape(token: unknown): token is string {
  return typeof token === "string" && /^[A-Za-z0-9_-]{43}$/.test(token);
}

export function inviteExpiresAt(now = Date.now()): string {
  return new Date(now + TEAM_INVITE_TTL_DAYS * 24 * 60 * 60 * 1000).toISOString();
}

export type InvitationRow = {
  email: string;
  expires_at: string;
  accepted_at: string | null;
  revoked_at: string | null;
};

export type InvitationStatus = "pending" | "accepted" | "revoked" | "expired";

export function invitationStatus(inv: InvitationRow, now = Date.now()): InvitationStatus {
  if (inv.accepted_at) return "accepted";
  if (inv.revoked_at) return "revoked";
  if (new Date(inv.expires_at).getTime() <= now) return "expired";
  return "pending";
}

/** Zaproszenie przyjmuje konto z tym samym adresem e-mail (bez względu na wielkość liter). */
export function emailMatches(inviteEmail: string, userEmail: string | null | undefined): boolean {
  return Boolean(userEmail) && inviteEmail.trim().toLowerCase() === userEmail!.trim().toLowerCase();
}

// Role w zespole organizacji (tabela organization_members + właściciel z organizations).
// Czysta logika — testowana jednostkowo.

export type OrgRole = "owner" | "organizer" | "reception";
export type InvitableRole = Exclude<OrgRole, "owner">;

export const INVITABLE_ROLES: InvitableRole[] = ["organizer", "reception"];

const RANK: Record<OrgRole, number> = { reception: 1, organizer: 2, owner: 3 };

export const ORG_ROLE_LABEL: Record<OrgRole, string> = {
  owner: "Właściciel",
  organizer: "Organizator",
  reception: "Recepcja",
};

export const ORG_ROLE_DESCRIPTION: Record<OrgRole, string> = {
  owner: "Wszystko, także plan i płatności, klucze API i zespół.",
  organizer: "Pełna praca na wydarzeniach: strona, agenda, bilety, uczestnicy, partnerzy. Bez planu, API i zespołu.",
  reception: "Tylko recepcja: wpuszczanie uczestników i druk identyfikatorów we wszystkich wydarzeniach.",
};

export function isOrgRole(value: unknown): value is OrgRole {
  return value === "owner" || value === "organizer" || value === "reception";
}

export function isInvitableRole(value: unknown): value is InvitableRole {
  return value === "organizer" || value === "reception";
}

/** Czy rola daje co najmniej uprawnienia `min`. */
export function roleAtLeast(role: OrgRole | null | undefined, min: OrgRole): boolean {
  return role != null && RANK[role] >= RANK[min];
}

/** Ścieżka startowa wydarzenia dla roli (recepcja nie ma pulpitu wydarzenia). */
export function eventHomePath(eventId: string, role: OrgRole): string {
  return role === "reception" ? `/admin/events/${eventId}/reception` : `/admin/events/${eventId}`;
}

/** Strony panelu dostępne dla roli recepcji (reszta panelu wymaga roli organizatora). */
export function receptionCanOpen(pathname: string): boolean {
  if (pathname === "/admin" || pathname === "/admin/konto") return true;
  return /^\/admin\/events\/[^/]+\/reception\/?$/.test(pathname);
}

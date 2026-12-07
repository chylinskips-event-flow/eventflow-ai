import { describe, expect, it } from "vitest";
import {
  emailMatches,
  hashInviteToken,
  invitationStatus,
  inviteExpiresAt,
  isInviteTokenShape,
  newInviteToken,
} from "@/lib/team-core";
import { eventHomePath, isInvitableRole, receptionCanOpen, roleAtLeast } from "@/lib/org-roles";
import { buildTeamInviteEmail } from "@/lib/email/team-invite";

describe("role w zespole", () => {
  it("hierarchia ról", () => {
    expect(roleAtLeast("owner", "organizer")).toBe(true);
    expect(roleAtLeast("organizer", "organizer")).toBe(true);
    expect(roleAtLeast("organizer", "owner")).toBe(false);
    expect(roleAtLeast("reception", "organizer")).toBe(false);
    expect(roleAtLeast("reception", "reception")).toBe(true);
    expect(roleAtLeast(null, "reception")).toBe(false);
  });

  it("zaprosić można tylko organizatora i recepcję", () => {
    expect(isInvitableRole("organizer")).toBe(true);
    expect(isInvitableRole("reception")).toBe(true);
    expect(isInvitableRole("owner")).toBe(false);
    expect(isInvitableRole("admin")).toBe(false);
  });

  it("recepcja: tylko lista, konto i recepcja wydarzenia", () => {
    for (const p of ["/admin", "/admin/konto", "/admin/events/abc/reception", "/admin/events/abc/reception/"]) {
      expect(receptionCanOpen(p)).toBe(true);
    }
    for (const p of ["/admin/events/abc", "/admin/events/abc/attendees", "/admin/billing", "/admin/zespol", "/admin/events/new", "/admin/events/abc/reception/x"]) {
      expect(receptionCanOpen(p)).toBe(false);
    }
    expect(eventHomePath("e1", "reception")).toBe("/admin/events/e1/reception");
    expect(eventHomePath("e1", "organizer")).toBe("/admin/events/e1");
  });
});

describe("zaproszenia", () => {
  it("token: losowy, w bazie tylko skrót", () => {
    const a = newInviteToken();
    expect(isInviteTokenShape(a)).toBe(true);
    expect(a).not.toBe(newInviteToken());
    expect(hashInviteToken(a)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashInviteToken(a)).toBe(hashInviteToken(a));
    expect(isInviteTokenShape("krótki")).toBe(false);
    expect(isInviteTokenShape(`${a}'--`)).toBe(false);
  });

  it("status zaproszenia", () => {
    const now = Date.parse("2026-12-07T12:00:00Z");
    const base = { email: "a@b.pl", expires_at: inviteExpiresAt(now), accepted_at: null, revoked_at: null };
    expect(invitationStatus(base, now)).toBe("pending");
    expect(invitationStatus({ ...base, expires_at: "2026-12-07T11:00:00Z" }, now)).toBe("expired");
    expect(invitationStatus({ ...base, revoked_at: "2026-12-07T10:00:00Z" }, now)).toBe("revoked");
    expect(invitationStatus({ ...base, accepted_at: "2026-12-07T10:00:00Z" }, now)).toBe("accepted");
  });

  it("adres konta musi zgadzać się z zaproszeniem", () => {
    expect(emailMatches("anna@firma.pl", "Anna@Firma.pl")).toBe(true);
    expect(emailMatches("anna@firma.pl", "ktos@firma.pl")).toBe(false);
    expect(emailMatches("anna@firma.pl", null)).toBe(false);
  });

  it("mail: organizacja, rola i link, nazwa bezpieczna w HTML", () => {
    const { subject, html } = buildTeamInviteEmail({
      organizationName: "Fundacja <b>X</b>",
      inviterEmail: "jan@firma.pl",
      role: "reception",
      inviteUrl: "https://eventro.pl/zaproszenie/abc",
    });
    expect(subject).toBe("Zaproszenie do zespołu: Fundacja <b>X</b>");
    expect(html).toContain("Fundacja &lt;b&gt;X&lt;/b&gt;");
    expect(html).not.toContain("<b>X</b>");
    expect(html).toContain("Recepcja");
    expect(html).toContain("https://eventro.pl/zaproszenie/abc");
  });
});

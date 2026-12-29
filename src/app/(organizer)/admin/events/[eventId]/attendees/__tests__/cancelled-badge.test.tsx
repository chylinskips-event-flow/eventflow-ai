import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { OrganizerAttendee } from "@/lib/attendees";
import { attendeeTabs } from "@/lib/organizer-tabs";

vi.mock("../attendee-actions", () => ({ AttendeeActions: () => null }));
vi.mock("../delete-attendee-button", () => ({ DeleteAttendeeButton: () => null }));
vi.mock("../edit-attendee-button", () => ({ EditAttendeeButton: () => null }));
vi.mock("../send-ticket-button", () => ({ SendTicketButton: () => null }));

const { AttendeeList } = await import("../attendee-list");

const attendee = (id: string, status: OrganizerAttendee["status"]) =>
  ({ id, status, first_name: id, last_name: null, email: null }) as OrganizerAttendee;

describe("oznaczenie „Odwołany”", () => {
  it("odróżnia odwołanie przez uczestnika od odrzucenia; po ponownym zatwierdzeniu znika", () => {
    const { tabs, defaultTab } = attendeeTabs({ pending: 0, approved: 1, rejected: 3, cancelled: 2 });
    const html = renderToStaticMarkup(
      <AttendeeList
        eventId="e1"
        attendees={[attendee("a", "rejected"), attendee("b", "rejected"), attendee("c", "rejected"), attendee("d", "approved")]}
        cancellations={{
          a: { date: "9 maja 2027", late: false },
          b: { date: "12 maja 2027", late: true },
          d: { date: "1 maja 2027", late: false },
        }}
        tabs={tabs}
        initialTab={defaultTab}
        defaultTab={defaultTab}
      />,
    );
    expect(html).toContain("Odwołany 9 maja 2027<");
    expect(html).toContain("Odwołany 12 maja 2027 · po terminie");
    expect(html.match(/Odrzucony</g)).toHaveLength(1);
    expect(html).toContain("Zatwierdzony<");
    expect(html).not.toContain("1 maja 2027<");
    expect(html).toContain("Odrzuceni i odwołani (3)");
  });

  it("bez odwołań etykieta zakładki jak dotąd", () => {
    expect(attendeeTabs({ pending: 0, approved: 0, rejected: 1 }).tabs.at(-1)?.label).toBe("Odrzuceni (1)");
  });
});

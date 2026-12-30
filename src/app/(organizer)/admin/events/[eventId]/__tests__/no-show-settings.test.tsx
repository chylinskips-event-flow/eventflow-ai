import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { NoShowSettings } from "../no-show-settings";
import { getEventTerms } from "@/lib/no-show-core";

const render = (event: Parameters<typeof NoShowSettings>[0]["event"]) =>
  renderToStaticMarkup(<NoShowSettings event={event} startsAt="2099-05-13T09:00" timezone="Europe/Warsaw" />);

describe("NoShowSettings", () => {
  it("podgląd pokazuje dokładnie tę treść, którą zobaczą uczestnicy", () => {
    const event = { no_show_fee_net: 25000, free_cancel_days: 3, registration_invoice: "required" };
    const html = render(event);
    const terms = getEventTerms({ ...event, starts_at: "2099-05-13T07:00:00Z", timezone: "Europe/Warsaw" })!;
    expect(terms.notice).toContain("do 10 maja 2099");
    expect(html).toContain(terms.notice);
    expect(html).toContain(terms.consent);
    expect(html).toContain('name="no_show_fee_enabled" value="on"');
    expect(html).toContain('name="registration_invoice" value="required"');
  });

  it("wyłączone: bez pól kwoty i podglądu, znacznik i tryb nadal w formularzu", () => {
    const html = render({ no_show_fee_net: null, free_cancel_days: 3, registration_invoice: "off" });
    expect(html).toContain('name="no_show_fee_enabled" value=""');
    expect(html).toContain('name="registration_invoice" value="off"');
    expect(html).not.toContain('name="no_show_fee_net"');
    expect(html).not.toContain("Tak zobaczą to uczestnicy");
  });
});

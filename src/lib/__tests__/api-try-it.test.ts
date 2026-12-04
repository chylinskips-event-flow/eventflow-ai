import { describe, expect, it } from "vitest";
import { TRY_IT_ENDPOINTS, buildTryItPath, maskKey, prettyBody, tryItCommands } from "@/lib/api-try-it";

const ep = (key: string) => TRY_IT_ENDPOINTS.find((e) => e.key === key)!;

describe("buildTryItPath", () => {
  it("listy z limitem 10; wydarzenie wstawione do ścieżki", () => {
    expect(buildTryItPath(ep("events"), null)).toBe("/events?limit=10");
    expect(buildTryItPath(ep("event"), "e1")).toBe("/events/e1");
    expect(buildTryItPath(ep("sessions"), "e1")).toBe("/events/e1/sessions");
  });
  it("filtry tylko z dozwolonych wartości; puste pominięte", () => {
    expect(buildTryItPath(ep("attendees"), "e1", { status: "approved", checked_in: "true" })).toBe(
      "/events/e1/attendees?status=approved&checked_in=true&limit=10",
    );
    expect(buildTryItPath(ep("attendees"), "e1", { status: "", checked_in: "zle" })).toBe("/events/e1/attendees?limit=10");
    expect(buildTryItPath(ep("orders"), "e1", { status: "paid" })).toBe("/events/e1/orders?status=paid&limit=10");
  });
  it("bez wydarzenia dla zapytania, które go wymaga → null", () => {
    expect(buildTryItPath(ep("attendees"), null)).toBeNull();
  });
  it("tylko odczyt — w „Wypróbuj” nie ma zapytań zmieniających dane", () => {
    expect(TRY_IT_ENDPOINTS.every((e) => !/POST|DELETE|PATCH|PUT/i.test(e.label))).toBe(true);
  });
});

describe("podgląd poleceń", () => {
  it("klucz zamaskowany — pełnego nie pokazujemy", () => {
    const key = "evk_AD5VtTZFeOnn8ncz0JoCEG1rz_zac4H2MMt6PAb9LAE";
    expect(maskKey(key)).toBe("evk_AD5VtTZF…");
    expect(maskKey("")).toBe("evk_…");
    const c = tryItCommands("https://eventro.pl/api/v1/events?limit=10", key);
    expect(c.curl).toBe('curl "https://eventro.pl/api/v1/events?limit=10" -H "Authorization: Bearer evk_AD5VtTZF…"');
    expect(c.powershell).toContain('Invoke-RestMethod "https://eventro.pl/api/v1/events?limit=10"');
    expect(`${c.curl}${c.powershell}`).not.toContain(key);
  });
  it("prettyBody: JSON wcięty, inny tekst bez zmian", () => {
    expect(prettyBody('{"a":1}')).toBe('{\n  "a": 1\n}');
    expect(prettyBody("Internal error")).toBe("Internal error");
  });
});

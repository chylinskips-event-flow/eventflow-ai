import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  GUS_BIR_PROD_URL,
  GUS_BIR_TEST_KEY,
  GUS_BIR_TEST_URL,
  GusBirClient,
  decodeXmlEntities,
  getCachedGusLookup,
  getGusBirConfig,
  lookupCompanyByNip,
  parseSearchResponse,
  pickMainEntity,
  resetGusBirStateForTests,
  toInvoiceCompany,
  type GusBirConfig,
  type GusEntity,
} from "@/lib/gus-bir";

// Klient BIR1.1 GUS: próbki odpowiedzi w formacie serwera testowego GUS (SOAP 1.2 w kopercie MTOM,
// wynik wyszukiwania jako XML zakodowany encjami, wiersze zakończone &#xD;).

const BOUNDARY = "uuid:cf0ffcdd-3d3a-4596-9d49-87017ffd4ad9+id=335313";

function mtom(action: string, resultXml: string): string {
  return (
    `\r\n--${BOUNDARY}\r\nContent-ID: <http://tempuri.org/0>\r\nContent-Transfer-Encoding: 8bit\r\n` +
    `Content-Type: application/xop+xml;charset=utf-8;type="application/soap+xml"\r\n\r\n` +
    `<s:Envelope xmlns:s="http://www.w3.org/2003/05/soap-envelope" xmlns:a="http://www.w3.org/2005/08/addressing">` +
    `<s:Header><a:Action s:mustUnderstand="1">http://CIS/BIR/PUBL/2014/07/IUslugaBIRzewnPubl/${action}Response</a:Action></s:Header>` +
    `<s:Body><${action}Response xmlns="http://CIS/BIR/PUBL/2014/07">${resultXml}</${action}Response></s:Body></s:Envelope>` +
    `\r\n--${BOUNDARY}--\r\n`
  );
}

/** Wynik DaneSzukajPodmioty: XML zakodowany encjami, jak zwraca GUS. */
function searchResult(innerXml: string): string {
  const encoded = innerXml.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\n/g, "&#xD;\n");
  return mtom("DaneSzukajPodmioty", `<DaneSzukajPodmiotyResult>${encoded}</DaneSzukajPodmiotyResult>`);
}

// Odpowiedź środowiska testowego GUS dla NIP 5261040828 (dane testowe GUS).
const SAMPLE_P = `<root>
  <dane>
    <Regon>000331501</Regon>
    <Nip>5261040828</Nip>
    <StatusNip />
    <Nazwa>GŁÓWNY URZĄD STATYSTYCZNY</Nazwa>
    <Wojewodztwo>MAZOWIECKIE</Wojewodztwo>
    <Powiat>m. st. Warszawa</Powiat>
    <Gmina>Śródmieście</Gmina>
    <Miejscowosc>Warszawa</Miejscowosc>
    <KodPocztowy>00-925</KodPocztowy>
    <Ulica>ul. Test-Krucza</Ulica>
    <NrNieruchomosci>208</NrNieruchomosci>
    <NrLokalu />
    <Typ>P</Typ>
    <SilosID>6</SilosID>
    <DataZakonczeniaDzialalnosci />
    <MiejscowoscPoczty>Warszawa</MiejscowoscPoczty>
  </dane>
</root>`;

const SAMPLE_NOT_FOUND = `<root>
  <dane>
    <ErrorCode>4</ErrorCode>
    <ErrorMessagePl>Nie znaleziono podmiotu dla podanych kryteriów wyszukiwania.</ErrorMessagePl>
    <ErrorMessageEn>No data found for the specified search criteria.</ErrorMessageEn>
    <Nip>1234563218</Nip>
  </dane>
</root>`;

// Działalność osoby fizycznej z lokalem, nazwa z encjami, wieś bez ulic (poczta w innej miejscowości),
// a przed nią jednostka lokalna (LF) — wybieramy jednostkę macierzystą.
const SAMPLE_F_WITH_LOCAL = `<root>
  <dane>
    <Regon>12345678900012</Regon>
    <Nip>1234563218</Nip>
    <Nazwa>Oddział &amp; magazyn</Nazwa>
    <Miejscowosc>Kraków</Miejscowosc>
    <KodPocztowy>30-001</KodPocztowy>
    <Ulica>ul. Inna</Ulica>
    <NrNieruchomosci>1</NrNieruchomosci>
    <NrLokalu />
    <Typ>LF</Typ>
    <SilosID>1</SilosID>
    <DataZakonczeniaDzialalnosci />
    <MiejscowoscPoczty>Kraków</MiejscowoscPoczty>
  </dane>
  <dane>
    <Regon>123456789</Regon>
    <Nip>1234563218</Nip>
    <Nazwa>Jan Kowalski &quot;KOWAL&quot; &lt;Usługi&gt; &amp; Syn</Nazwa>
    <Miejscowosc>Zalesie</Miejscowosc>
    <KodPocztowy>05500</KodPocztowy>
    <Ulica />
    <NrNieruchomosci>12A</NrNieruchomosci>
    <NrLokalu>3</NrLokalu>
    <Typ>F</Typ>
    <SilosID>1</SilosID>
    <DataZakonczeniaDzialalnosci />
    <MiejscowoscPoczty>Piaseczno</MiejscowoscPoczty>
  </dane>
</root>`;

const EMPTY_RESULT = mtom("DaneSzukajPodmioty", "<DaneSzukajPodmiotyResult/>");
const login = (sid: string) => mtom("Zaloguj", `<ZalogujResult>${sid}</ZalogujResult>`);

const TEST_CONFIG: GusBirConfig = { key: "klucz-testowy-12345", url: GUS_BIR_PROD_URL, test: false };

type Call = { action: string; sid: string | undefined; body: string };

/** Atrapa fetch: odpowiedzi w kolejności wywołań; zapisuje akcję SOAP i nagłówek sid. */
function fakeFetch(responses: (string | Error)[]) {
  const calls: Call[] = [];
  const fn = vi.fn(async (_url: string, init: RequestInit) => {
    const body = String(init.body);
    const action = /IUslugaBIRzewnPubl\/(\w+)<\/wsa:Action>/.exec(body)?.[1] ?? "?";
    calls.push({ action, sid: (init.headers as Record<string, string>).sid, body });
    const next = responses.shift();
    if (next === undefined) throw new Error("brak odpowiedzi w atrapie");
    if (next instanceof Error) throw next;
    return { ok: true, status: 200, text: async () => next };
  });
  return { fn, calls };
}

let errorSpy: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  resetGusBirStateForTests();
  errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe("decodeXmlEntities", () => {
  it("dekoduje encje nazwane i numeryczne", () => {
    expect(decodeXmlEntities("&lt;a&gt; &amp;amp; &quot;x&quot; &apos;y&apos; &#xD;&#243;&#x142;")).toBe(
      "<a> &amp; \"x\" 'y' \rół",
    );
  });
});

describe("parseSearchResponse", () => {
  it("prawdziwa próbka GUS (osoba prawna) w kopercie MTOM", () => {
    const parsed = parseSearchResponse(searchResult(SAMPLE_P));
    expect(parsed.kind).toBe("ok");
    if (parsed.kind !== "ok") return;
    expect(parsed.entities).toHaveLength(1);
    expect(parsed.entities[0]).toMatchObject({
      regon: "000331501",
      nip: "5261040828",
      name: "GŁÓWNY URZĄD STATYSTYCZNY",
      street: "ul. Test-Krucza",
      buildingNo: "208",
      unitNo: "",
      postalCode: "00-925",
      locality: "Warszawa",
      type: "P",
      silosId: "6",
    });
    expect(toInvoiceCompany(parsed.entities[0])).toEqual({
      name: "GŁÓWNY URZĄD STATYSTYCZNY",
      street: "ul. Test-Krucza 208",
      postal_code: "00-925",
      city: "Warszawa",
    });
  });

  it("brak podmiotu (ErrorCode 4) → not_found", () => {
    expect(parseSearchResponse(searchResult(SAMPLE_NOT_FOUND))).toEqual({ kind: "not_found" });
  });

  it("pusty wynik (wygasła sesja) → empty", () => {
    expect(parseSearchResponse(EMPTY_RESULT)).toEqual({ kind: "empty" });
    expect(parseSearchResponse(mtom("DaneSzukajPodmioty", "<DaneSzukajPodmiotyResult></DaneSzukajPodmiotyResult>"))).toEqual({
      kind: "empty",
    });
  });

  it("inny kod błędu i odpowiedź bez wyniku → error z kodem", () => {
    const other = SAMPLE_NOT_FOUND.replace("<ErrorCode>4</ErrorCode>", "<ErrorCode>2</ErrorCode>");
    expect(parseSearchResponse(searchResult(other))).toEqual({ kind: "error", code: "gus_2" });
    expect(parseSearchResponse("<html>Service Unavailable</html>")).toEqual({ kind: "error", code: "no_result_element" });
  });

  it("jednostka lokalna i macierzysta: wybór F, lokal, encje w nazwie, wieś z pocztą", () => {
    const parsed = parseSearchResponse(searchResult(SAMPLE_F_WITH_LOCAL));
    expect(parsed.kind).toBe("ok");
    if (parsed.kind !== "ok") return;
    expect(parsed.entities.map((e) => e.type)).toEqual(["LF", "F"]);
    const main = pickMainEntity(parsed.entities)!;
    expect(main.type).toBe("F");
    expect(toInvoiceCompany(main)).toEqual({
      name: 'Jan Kowalski "KOWAL" <Usługi> & Syn',
      street: "Zalesie 12A/3",
      postal_code: "05-500",
      city: "Piaseczno",
    });
  });
});

describe("pickMainEntity", () => {
  const base: GusEntity = {
    regon: "1", nip: "1", name: "A", street: "", buildingNo: "", unitNo: "", postalCode: "",
    locality: "", postLocality: "", type: "P", silosId: "6", endDate: "",
  };
  it("preferuje działającą jednostkę macierzystą", () => {
    const closed = { ...base, name: "Zamknięta", endDate: "2020-01-01" };
    const active = { ...base, name: "Działająca" };
    expect(pickMainEntity([closed, active])?.name).toBe("Działająca");
    expect(pickMainEntity([closed])?.name).toBe("Zamknięta");
    expect(pickMainEntity([{ ...base, type: "LP", name: "Lokalna" }])?.name).toBe("Lokalna");
    expect(pickMainEntity([])).toBeNull();
  });
});

describe("toInvoiceCompany", () => {
  const base: GusEntity = {
    regon: "1", nip: "1", name: "Firma", street: "", buildingNo: "", unitNo: "", postalCode: "05509",
    locality: "", postLocality: "", type: "P", silosId: "6", endDate: "",
  };

  it("ulica w miejscowości innej niż poczta → miejscowość po ulicy, miasto = poczta", () => {
    const e = { ...base, street: "ul. Ogrodowa", buildingNo: "5", locality: "Józefosław", postLocality: "Piaseczno" };
    expect(toInvoiceCompany(e)).toEqual({
      name: "Firma",
      street: "ul. Ogrodowa 5, Józefosław",
      postal_code: "05-509",
      city: "Piaseczno",
    });
  });

  it("ulica w miejscowości z własną pocztą → bez powtórzenia miejscowości", () => {
    const e = { ...base, street: "ul. Krucza", buildingNo: "12", unitNo: "3", locality: "Warszawa", postLocality: "Warszawa" };
    expect(toInvoiceCompany(e).street).toBe("ul. Krucza 12/3");
  });

  it("bez ulicy, miejscowość = poczta → „Zalesie 12A/3”, nie sam numer", () => {
    const e = { ...base, buildingNo: "12A", unitNo: "3", locality: "Zalesie", postLocality: "Zalesie" };
    expect(toInvoiceCompany(e)).toMatchObject({ street: "Zalesie 12A/3", city: "Zalesie" });
  });

  it("bez ulicy i bez poczty → miejscowość jako ulica i miasto", () => {
    const e = { ...base, buildingNo: "7", locality: "Zalesie" };
    expect(toInvoiceCompany(e)).toMatchObject({ street: "Zalesie 7", city: "Zalesie" });
  });
});

describe("getGusBirConfig", () => {
  it("bez klucza → null (przycisk ukryty)", () => {
    expect(getGusBirConfig({})).toBeNull();
    expect(getGusBirConfig({ GUS_BIR_KEY: "  " })).toBeNull();
  });

  it("domyślnie produkcja; klucz testowy → serwer testowy GUS", () => {
    expect(getGusBirConfig({ GUS_BIR_KEY: "prawdziwy" })).toEqual({ key: "prawdziwy", url: GUS_BIR_PROD_URL, test: false });
    expect(getGusBirConfig({ GUS_BIR_KEY: GUS_BIR_TEST_KEY })).toEqual({ key: GUS_BIR_TEST_KEY, url: GUS_BIR_TEST_URL, test: true });
  });

  it("GUS_BIR_URL: tylko serwery GUS; localhost wyłącznie z kluczem testowym", () => {
    expect(getGusBirConfig({ GUS_BIR_KEY: "prawdziwy", GUS_BIR_URL: GUS_BIR_TEST_URL })?.url).toBe(GUS_BIR_TEST_URL);
    expect(getGusBirConfig({ GUS_BIR_KEY: "prawdziwy", GUS_BIR_URL: "https://evil.example.com/svc" })?.url).toBe(GUS_BIR_PROD_URL);
    expect(getGusBirConfig({ GUS_BIR_KEY: "prawdziwy", GUS_BIR_URL: "http://wyszukiwarkaregon.stat.gov.pl/x" })?.url).toBe(GUS_BIR_PROD_URL);
    expect(getGusBirConfig({ GUS_BIR_KEY: "prawdziwy", GUS_BIR_URL: "http://127.0.0.1:3199/wsBIR/UslugaBIRzewnPubl.svc" })?.url).toBe(
      GUS_BIR_PROD_URL,
    );
    expect(
      getGusBirConfig({ GUS_BIR_KEY: GUS_BIR_TEST_KEY, GUS_BIR_URL: "http://127.0.0.1:3199/wsBIR/UslugaBIRzewnPubl.svc" })?.url,
    ).toBe("http://127.0.0.1:3199/wsBIR/UslugaBIRzewnPubl.svc");
    expect(getGusBirConfig({ GUS_BIR_KEY: GUS_BIR_TEST_KEY, GUS_BIR_URL: "nie-adres" })?.url).toBe(GUS_BIR_TEST_URL);
  });
});

describe("GusBirClient", () => {
  it("loguje się, wysyła sid w nagłówku i zwraca dane firmy; sesja użyta ponownie", async () => {
    const { fn, calls } = fakeFetch([login("sid1"), searchResult(SAMPLE_P), searchResult(SAMPLE_NOT_FOUND)]);
    const client = new GusBirClient(TEST_CONFIG, fn);
    await expect(client.lookupNip("5261040828")).resolves.toEqual({
      status: "found",
      company: { name: "GŁÓWNY URZĄD STATYSTYCZNY", street: "ul. Test-Krucza 208", postal_code: "00-925", city: "Warszawa" },
    });
    await expect(client.lookupNip("1234563218")).resolves.toEqual({ status: "not_found" });
    expect(calls.map((c) => [c.action, c.sid])).toEqual([
      ["Zaloguj", undefined],
      ["DaneSzukajPodmioty", "sid1"],
      ["DaneSzukajPodmioty", "sid1"],
    ]);
    expect(calls[0].body).toContain(`<ns:pKluczUzytkownika>${TEST_CONFIG.key}</ns:pKluczUzytkownika>`);
    expect(calls[1].body).toContain("<dat:Nip>5261040828</dat:Nip>");
    expect(calls[1].body).toContain(`<wsa:To>${GUS_BIR_PROD_URL}</wsa:To>`);
  });

  it("wygasła sesja (pusty wynik) → ponowne logowanie i jedna ponowna próba", async () => {
    const { fn, calls } = fakeFetch([login("sid1"), searchResult(SAMPLE_P), EMPTY_RESULT, login("sid2"), searchResult(SAMPLE_P)]);
    const client = new GusBirClient(TEST_CONFIG, fn);
    await client.lookupNip("5261040828");
    await expect(client.lookupNip("5261040828")).resolves.toMatchObject({ status: "found" });
    expect(calls.map((c) => [c.action, c.sid])).toEqual([
      ["Zaloguj", undefined],
      ["DaneSzukajPodmioty", "sid1"],
      ["DaneSzukajPodmioty", "sid1"],
      ["Zaloguj", undefined],
      ["DaneSzukajPodmioty", "sid2"],
    ]);
  });

  it("pusty wynik także po ponownym logowaniu → unavailable, bez pętli", async () => {
    const { fn, calls } = fakeFetch([login("sid1"), EMPTY_RESULT, login("sid2"), EMPTY_RESULT]);
    const client = new GusBirClient(TEST_CONFIG, fn);
    await expect(client.lookupNip("5261040828")).resolves.toEqual({ status: "unavailable" });
    expect(calls).toHaveLength(4);
    expect(errorSpy).toHaveBeenCalledWith("[gus-bir] lookup failed (session)");
  });

  it("odrzucony klucz (pusty ZalogujResult) → unavailable", async () => {
    const { fn } = fakeFetch([mtom("Zaloguj", "<ZalogujResult/>")]);
    await expect(new GusBirClient(TEST_CONFIG, fn).lookupNip("5261040828")).resolves.toEqual({ status: "unavailable" });
    expect(errorSpy).toHaveBeenCalledWith("[gus-bir] lookup failed (login_rejected)");
  });

  it("timeout → unavailable; w logu tylko kod (bez NIP-u i klucza)", async () => {
    const hang = vi.fn(
      (_url: string, init: RequestInit) =>
        new Promise<never>((_, reject) => {
          init.signal?.addEventListener("abort", () => reject(init.signal!.reason));
        }),
    );
    const client = new GusBirClient(TEST_CONFIG, hang, 20);
    await expect(client.lookupNip("5261040828")).resolves.toEqual({ status: "unavailable" });
    expect(errorSpy).toHaveBeenCalledWith("[gus-bir] lookup failed (timeout)");
    const logged = errorSpy.mock.calls.flat().join(" ");
    expect(logged).not.toContain("5261040828");
    expect(logged).not.toContain(TEST_CONFIG.key);
  });

  it("jeden termin na całe wyszukiwanie: po wygaśnięciu sesji bez ponownego logowania ponad budżet", async () => {
    const responses = [login("sid1"), EMPTY_RESULT, login("sid2"), searchResult(SAMPLE_P)];
    const actions: string[] = [];
    const slow = vi.fn(
      (_url: string, init: RequestInit) =>
        new Promise<{ ok: boolean; status: number; text: () => Promise<string> }>((resolve, reject) => {
          actions.push(/IUslugaBIRzewnPubl\/(\w+)<\/wsa:Action>/.exec(String(init.body))?.[1] ?? "?");
          const next = responses.shift()!;
          const t = setTimeout(() => resolve({ ok: true, status: 200, text: async () => next }), 100);
          init.signal?.addEventListener("abort", () => {
            clearTimeout(t);
            reject(init.signal!.reason);
          });
        }),
    );
    const started = Date.now();
    const client = new GusBirClient(TEST_CONFIG, slow, 250);
    await expect(client.lookupNip("5261040828")).resolves.toEqual({ status: "unavailable" });
    // Logowanie (100 ms) + wyszukanie (100 ms) + ponowne logowanie przerwane po pozostałych ~50 ms.
    // Górna granica z zapasem na obciążony komputer; kluczowe jest, że nie ma czwartego zapytania.
    expect(Date.now() - started).toBeLessThan(1500);
    expect(actions).toEqual(["Zaloguj", "DaneSzukajPodmioty", "Zaloguj"]);
    expect(errorSpy).toHaveBeenCalledWith("[gus-bir] lookup failed (timeout)");
  });

  it("błąd HTTP → unavailable z kodem statusu", async () => {
    const fn = vi.fn(async () => ({ ok: false, status: 503, text: async () => "" }));
    await expect(new GusBirClient(TEST_CONFIG, fn).lookupNip("5261040828")).resolves.toEqual({ status: "unavailable" });
    expect(errorSpy).toHaveBeenCalledWith("[gus-bir] lookup failed (http_503)");
  });

  it("równoległe zapytania: jedno logowanie", async () => {
    const { fn, calls } = fakeFetch([login("sid1"), searchResult(SAMPLE_P), searchResult(SAMPLE_P)]);
    const client = new GusBirClient(TEST_CONFIG, fn);
    await Promise.all([client.lookupNip("5261040828"), client.lookupNip("5261040828")]);
    expect(calls.filter((c) => c.action === "Zaloguj")).toHaveLength(1);
  });
});

describe("lookupCompanyByNip", () => {
  it("brak konfiguracji (brak klucza) → unavailable bez zapytania", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    await expect(lookupCompanyByNip("5261040828", { config: null })).resolves.toEqual({ status: "unavailable" });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("pamięta wynik po NIP-ie; beforeRemoteCall=false → unavailable bez zapytania", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(login("sid1")))
      .mockResolvedValueOnce(new Response(searchResult(SAMPLE_P)));
    const before = vi.fn(async () => true);
    const first = await lookupCompanyByNip("5261040828", { config: TEST_CONFIG, beforeRemoteCall: before });
    expect(first.status).toBe("found");
    const second = await lookupCompanyByNip("5261040828", { config: TEST_CONFIG, beforeRemoteCall: before });
    expect(second).toEqual(first);
    expect(before).toHaveBeenCalledTimes(1);
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(getCachedGusLookup("5261040828")).toEqual(first);
    expect(getCachedGusLookup("5261040828", Date.now() + 25 * 3600_000)).toBeNull();

    await expect(
      lookupCompanyByNip("1234563218", { config: TEST_CONFIG, beforeRemoteCall: async () => false }),
    ).resolves.toEqual({ status: "unavailable" });
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });
});

// Klient API BIR1.1 GUS (rejestr REGON) — podpowiedź danych firmy do faktury po NIP-ie.
//
// Usługa SOAP 1.2 (odpowiedź w kopercie MTOM/multipart): Zaloguj(klucz) → identyfikator sesji (sid),
// który idzie w nagłówku HTTP „sid” kolejnych wywołań; DaneSzukajPodmioty(Nip) zwraca XML zakodowany
// jako tekst (encje &lt; …) z polami Nazwa, Ulica, NrNieruchomosci, NrLokalu, KodPocztowy, Miejscowosc,
// MiejscowoscPoczty, Typ (P/F/LP/LF), SilosID. Wynik wyszukiwania zawiera już adres siedziby, więc
// DanePobierzPelnyRaport nie jest potrzebny. Brak podmiotu: <dane><ErrorCode>4</ErrorCode>…;
// nieważna/wygasła sesja: pusty <DaneSzukajPodmiotyResult/> (wtedy logujemy się ponownie, raz).
//
// Bez zależności: fetch + wyrażenia regularne na płaskim XML-u GUS. W logach wyłącznie kody błędów —
// nigdy NIP, nazwa firmy, adres ani klucz.

export const GUS_BIR_PROD_URL = "https://wyszukiwarkaregon.stat.gov.pl/wsBIR/UslugaBIRzewnPubl.svc";
export const GUS_BIR_TEST_URL = "https://wyszukiwarkaregontest.stat.gov.pl/wsBIR/UslugaBIRzewnPubl.svc";
/** Publiczny klucz środowiska testowego z dokumentacji GUS (stara, zanonimizowana baza). */
export const GUS_BIR_TEST_KEY = "abcde12345abcde12345";
export const GUS_BIR_TIMEOUT_MS = 5000;

const GUS_HOSTS = new Set(["wyszukiwarkaregon.stat.gov.pl", "wyszukiwarkaregontest.stat.gov.pl"]);
const NS = "http://CIS/BIR/PUBL/2014/07";
const ACTION_PREFIX = `${NS}/IUslugaBIRzewnPubl/`;

export type GusBirConfig = { key: string; url: string; test: boolean };

/**
 * Konfiguracja z env. Brak GUS_BIR_KEY → null (funkcja wyłączona, przycisk ukryty).
 * GUS_BIR_URL może wskazać tylko serwer GUS (https, produkcyjny albo testowy); adres lokalny
 * (localhost / 127.0.0.1 — atrapa w testach E2E) działa wyłącznie z publicznym kluczem testowym,
 * więc prawdziwy klucz nie trafi nigdzie poza GUS. Klucz testowy bez GUS_BIR_URL → serwer testowy.
 */
export function getGusBirConfig(env: Record<string, string | undefined> = process.env): GusBirConfig | null {
  const key = env.GUS_BIR_KEY?.trim();
  if (!key) return null;
  const test = key === GUS_BIR_TEST_KEY;
  const fallback = test ? GUS_BIR_TEST_URL : GUS_BIR_PROD_URL;
  const raw = env.GUS_BIR_URL?.trim();
  if (!raw) return { key, url: fallback, test };
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    console.warn("[gus-bir] GUS_BIR_URL invalid, using default");
    return { key, url: fallback, test };
  }
  const isGus = url.protocol === "https:" && GUS_HOSTS.has(url.hostname);
  const isLocal =
    test && (url.protocol === "http:" || url.protocol === "https:") &&
    (url.hostname === "localhost" || url.hostname === "127.0.0.1");
  if (!isGus && !isLocal) {
    console.warn("[gus-bir] GUS_BIR_URL not allowed, using default");
    return { key, url: fallback, test };
  }
  return { key, url: `${url.origin}${url.pathname}`, test };
}

export function isGusBirEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return getGusBirConfig(env) !== null;
}

// ---- XML ---------------------------------------------------------------------------------------

/** Encje XML: pięć nazwanych oraz numeryczne (&#xD; &#243; …). */
export function decodeXmlEntities(s: string): string {
  return s.replace(/&(#x[0-9a-fA-F]+|#\d+|lt|gt|amp|quot|apos);/g, (m, ent: string) => {
    switch (ent) {
      case "lt": return "<";
      case "gt": return ">";
      case "amp": return "&";
      case "quot": return '"';
      case "apos": return "'";
    }
    const code = ent[1] === "x" ? parseInt(ent.slice(2), 16) : parseInt(ent.slice(1), 10);
    return Number.isFinite(code) && code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : m;
  });
}

function escapeXml(s: string): string {
  return s.replace(/[<>&"']/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;" })[c]!);
}

/** Treść elementu `<…Result>` (dowolny prefiks przestrzeni nazw). Element pusty/samozamykający → "". */
export function extractSoapResult(body: string, method: string): string | null {
  const name = `${method}Result`;
  if (new RegExp(`<(?:[\\w-]+:)?${name}(?:\\s[^>]*)?/>`).test(body)) return "";
  const m = new RegExp(`<(?:[\\w-]+:)?${name}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:[\\w-]+:)?${name}>`).exec(body);
  return m ? m[1] : null;
}

/** Pola rekordu <dane>: tylko proste elementy tekstowe (GUS zwraca płaską strukturę). */
function parseFields(block: string): Record<string, string> {
  const out: Record<string, string> = {};
  const re = /<([A-Za-z_][\w.-]*)\s*\/>|<([A-Za-z_][\w.-]*)(?:\s[^>]*)?>([^<]*)<\/\2>/g;
  for (let m = re.exec(block); m; m = re.exec(block)) {
    if (m[1]) out[m[1]] = "";
    else out[m[2]] = decodeXmlEntities(m[3]).replace(/\s+/g, " ").trim();
  }
  return out;
}

export type GusEntity = {
  regon: string;
  nip: string;
  name: string;
  street: string;
  buildingNo: string;
  unitNo: string;
  postalCode: string;
  locality: string;
  postLocality: string;
  /** P — osoba prawna, F — osoba fizyczna (działalność), LP/LF — jednostki lokalne. */
  type: string;
  silosId: string;
  endDate: string;
};

export type GusSearchParse =
  | { kind: "ok"; entities: GusEntity[] }
  | { kind: "not_found" }
  /** Pusty wynik — w BIR1.1 oznacza brak/wygaśnięcie sesji. */
  | { kind: "empty" }
  | { kind: "error"; code: string };

/** Odpowiedź DaneSzukajPodmioty (cała treść HTTP, także z kopertą multipart MTOM). */
export function parseSearchResponse(body: string): GusSearchParse {
  const inner = extractSoapResult(body, "DaneSzukajPodmioty");
  if (inner === null) return { kind: "error", code: "no_result_element" };
  const xml = decodeXmlEntities(inner).trim();
  if (!xml) return { kind: "empty" };
  const blocks = [...xml.matchAll(/<dane>([\s\S]*?)<\/dane>/g)].map((m) => parseFields(m[1]));
  if (blocks.length === 0) return { kind: "error", code: "no_data" };
  const errorCode = blocks[0].ErrorCode;
  if (errorCode !== undefined) {
    return errorCode === "4" ? { kind: "not_found" } : { kind: "error", code: `gus_${errorCode.replace(/\W/g, "").slice(0, 8)}` };
  }
  return {
    kind: "ok",
    entities: blocks.map((f) => ({
      regon: f.Regon ?? "",
      nip: f.Nip ?? "",
      name: f.Nazwa ?? "",
      street: f.Ulica ?? "",
      buildingNo: f.NrNieruchomosci ?? "",
      unitNo: f.NrLokalu ?? "",
      postalCode: f.KodPocztowy ?? "",
      locality: f.Miejscowosc ?? "",
      postLocality: f.MiejscowoscPoczty ?? "",
      type: (f.Typ ?? "").toUpperCase(),
      silosId: f.SilosID ?? "",
      endDate: f.DataZakonczeniaDzialalnosci ?? "",
    })),
  };
}

/**
 * Podmiot do faktury: jednostka macierzysta (P/F), nie lokalna (LP/LF); spośród nich działająca
 * (bez daty zakończenia działalności), w ostateczności pierwsza z listy.
 */
export function pickMainEntity(entities: GusEntity[]): GusEntity | null {
  if (entities.length === 0) return null;
  const main = entities.filter((e) => e.type === "P" || e.type === "F");
  const pool = main.length > 0 ? main : entities;
  return pool.find((e) => !e.endDate) ?? pool[0];
}

export type GusCompany = { name: string; street: string; postal_code: string; city: string };

/**
 * Adres do faktury. Ulica z numerem budynku i lokalu („ul. Krucza 12/3”). Bez ulicy (wieś) —
 * nazwa miejscowości z numerem („Zalesie 5”). Jako miasto zawsze poczta; gdy siedziba leży w innej
 * miejscowości niż poczta, a jest ulica, miejscowość dopisujemy po ulicy
 * („ul. Ogrodowa 5, Józefosław”, „05-509 Piaseczno”).
 */
export function toInvoiceCompany(e: GusEntity): GusCompany {
  const number = [e.buildingNo, e.unitNo].filter(Boolean).join("/");
  const city = e.postLocality || e.locality;
  let street = [e.street || e.locality, number].filter(Boolean).join(" ");
  if (e.street && e.locality && e.locality !== city) street = `${street}, ${e.locality}`;
  const digits = e.postalCode.replace(/\D/g, "");
  const postal = digits.length === 5 ? `${digits.slice(0, 2)}-${digits.slice(2)}` : e.postalCode;
  return { name: e.name, street, postal_code: postal, city };
}

// ---- Klient --------------------------------------------------------------------------------------

export type GusLookupResult =
  | { status: "found"; company: GusCompany }
  | { status: "not_found" }
  | { status: "unavailable" };

type FetchLike = (input: string, init: RequestInit) => Promise<Pick<Response, "ok" | "status" | "text">>;

function envelope(url: string, method: string, body: string): string {
  return (
    `<soap:Envelope xmlns:soap="http://www.w3.org/2003/05/soap-envelope" xmlns:ns="${NS}" xmlns:dat="${NS}/DataContract">` +
    `<soap:Header xmlns:wsa="http://www.w3.org/2005/08/addressing">` +
    `<wsa:To>${escapeXml(url)}</wsa:To><wsa:Action>${ACTION_PREFIX}${method}</wsa:Action></soap:Header>` +
    `<soap:Body>${body}</soap:Body></soap:Envelope>`
  );
}

class GusBirError extends Error {
  readonly code: string;
  constructor(code: string) {
    super(code);
    this.code = code;
  }
}

/**
 * Klient z sesją w pamięci procesu. `fetchImpl` i `timeoutMs` wstrzykiwane w testach.
 * Sesja jest współdzielona przez równoległe zapytania (jedno logowanie naraz).
 */
export class GusBirClient {
  private sid: string | null = null;
  private loginInFlight: Promise<string> | null = null;
  private readonly config: GusBirConfig;
  private readonly fetchImpl: FetchLike;
  private readonly timeoutMs: number;

  constructor(
    config: GusBirConfig,
    fetchImpl: FetchLike = (input, init) => fetch(input, init),
    timeoutMs = GUS_BIR_TIMEOUT_MS,
  ) {
    this.config = config;
    this.fetchImpl = fetchImpl;
    this.timeoutMs = timeoutMs;
  }

  /** `deadline` — wspólny termin całego wyszukiwania (logowanie + ponowienia), ms od epoki. */
  private async call(method: string, body: string, deadline: number, sid?: string): Promise<string> {
    const remaining = deadline - Date.now();
    if (remaining <= 0) throw new GusBirError("timeout");
    const headers: Record<string, string> = { "Content-Type": "application/soap+xml; charset=utf-8" };
    if (sid) headers.sid = sid;
    let res: Pick<Response, "ok" | "status" | "text">;
    try {
      res = await this.fetchImpl(this.config.url, {
        method: "POST",
        headers,
        body: envelope(this.config.url, method, body),
        signal: AbortSignal.timeout(remaining),
        cache: "no-store",
      });
    } catch (e) {
      const name = typeof e === "object" && e !== null && "name" in e ? String(e.name) : "";
      throw new GusBirError(name === "TimeoutError" || name === "AbortError" ? "timeout" : "network");
    }
    if (!res.ok) throw new GusBirError(`http_${res.status}`);
    return res.text();
  }

  private async login(deadline: number): Promise<string> {
    if (!this.loginInFlight) {
      this.loginInFlight = (async () => {
        const text = await this.call(
          "Zaloguj",
          `<ns:Zaloguj><ns:pKluczUzytkownika>${escapeXml(this.config.key)}</ns:pKluczUzytkownika></ns:Zaloguj>`,
          deadline,
        );
        const sid = decodeXmlEntities(extractSoapResult(text, "Zaloguj") ?? "").trim();
        // Zły klucz → pusty wynik.
        if (!sid) throw new GusBirError("login_rejected");
        this.sid = sid;
        return sid;
      })().finally(() => {
        this.loginInFlight = null;
      });
    }
    return this.loginInFlight;
  }

  private async searchOnce(nip: string, sid: string, deadline: number): Promise<GusSearchParse> {
    const text = await this.call(
      "DaneSzukajPodmioty",
      `<ns:DaneSzukajPodmioty><ns:pParametryWyszukiwania><dat:Nip>${escapeXml(nip)}</dat:Nip></ns:pParametryWyszukiwania></ns:DaneSzukajPodmioty>`,
      deadline,
      sid,
    );
    return parseSearchResponse(text);
  }

  /**
   * Wyszukanie po NIP-ie (10 cyfr, już zwalidowany). Błędy → „unavailable”, w logu tylko kod.
   * Jeden termin (timeoutMs) na całość, także z ponownym logowaniem — po jego upływie bez kolejnych wywołań.
   */
  async lookupNip(nip: string): Promise<GusLookupResult> {
    const deadline = Date.now() + this.timeoutMs;
    try {
      let sid = this.sid ?? (await this.login(deadline));
      let parsed = await this.searchOnce(nip, sid, deadline);
      if (parsed.kind === "empty") {
        // Sesja wygasła (ok. 60 min bezczynności) albo została unieważniona — nowe logowanie, jedna próba.
        if (this.sid === sid) this.sid = null;
        sid = await this.login(deadline);
        parsed = await this.searchOnce(nip, sid, deadline);
      }
      switch (parsed.kind) {
        case "not_found":
          return { status: "not_found" };
        case "ok": {
          const main = pickMainEntity(parsed.entities);
          return main ? { status: "found", company: toInvoiceCompany(main) } : { status: "not_found" };
        }
        case "empty":
          this.sid = null;
          throw new GusBirError("session");
        case "error":
          throw new GusBirError(parsed.code);
      }
    } catch (e) {
      const code = e instanceof GusBirError ? e.code : "unexpected";
      console.error(`[gus-bir] lookup failed (${code})`);
      return { status: "unavailable" };
    }
  }

  /** Wylogowanie (sprzątanie; GUS i tak zamyka sesję po bezczynności). */
  async logout(): Promise<void> {
    const sid = this.sid;
    if (!sid) return;
    this.sid = null;
    try {
      await this.call(
        "Wyloguj",
        `<ns:Wyloguj><ns:pIdentyfikatorSesji>${escapeXml(sid)}</ns:pIdentyfikatorSesji></ns:Wyloguj>`,
        Date.now() + this.timeoutMs,
      );
    } catch {
      // bez znaczenia
    }
  }
}

// ---- Cache wyników i klient procesu ---------------------------------------------------------------

const FOUND_TTL_MS = 24 * 3600_000;
const NOT_FOUND_TTL_MS = 3600_000;
const CACHE_MAX = 1000;

type CacheEntry = { expires: number; result: GusLookupResult };
const resultCache = new Map<string, CacheEntry>();
let processClient: { key: string; url: string; client: GusBirClient } | null = null;

/** Wynik z pamięci (24 h dla znalezionych, 1 h dla „nie znaleziono”); „unavailable” nie jest zapamiętywane. */
export function getCachedGusLookup(nip: string, now = Date.now()): GusLookupResult | null {
  const hit = resultCache.get(nip);
  if (!hit) return null;
  if (hit.expires <= now) {
    resultCache.delete(nip);
    return null;
  }
  return hit.result;
}

function remember(nip: string, result: GusLookupResult, now = Date.now()): void {
  if (result.status === "unavailable") return;
  resultCache.delete(nip);
  if (resultCache.size >= CACHE_MAX) {
    const oldest = resultCache.keys().next().value;
    if (oldest !== undefined) resultCache.delete(oldest);
  }
  resultCache.set(nip, { expires: now + (result.status === "found" ? FOUND_TTL_MS : NOT_FOUND_TTL_MS), result });
}

/**
 * Dane firmy po NIP-ie: najpierw pamięć, potem GUS. `beforeRemoteCall` (np. limit dzienny) decyduje,
 * czy wolno odpytać GUS — false → „unavailable”. Brak konfiguracji → „unavailable”.
 */
export async function lookupCompanyByNip(
  nip: string,
  opts: { beforeRemoteCall?: () => Promise<boolean>; config?: GusBirConfig | null } = {},
): Promise<GusLookupResult> {
  const config = opts.config === undefined ? getGusBirConfig() : opts.config;
  if (!config) return { status: "unavailable" };
  const cached = getCachedGusLookup(nip);
  if (cached) return cached;
  if (opts.beforeRemoteCall && !(await opts.beforeRemoteCall())) return { status: "unavailable" };
  if (!processClient || processClient.key !== config.key || processClient.url !== config.url) {
    processClient = { key: config.key, url: config.url, client: new GusBirClient(config) };
  }
  const result = await processClient.client.lookupNip(nip);
  remember(nip, result);
  return result;
}

/** Tylko testy: czyści pamięć wyników i klienta procesu. */
export function resetGusBirStateForTests(): void {
  resultCache.clear();
  processClient = null;
}

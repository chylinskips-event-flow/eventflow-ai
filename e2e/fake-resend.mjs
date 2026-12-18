// Atrapa API Resend dla testów E2E. Aplikacja wysyła tu maile przez RESEND_BASE_URL,
// więc nic nie wychodzi do prawdziwych adresów. Testy czytają wysłane maile przez GET /__messages.
// Ten sam serwer udaje API modelu (ANTHROPIC_BASE_URL): POST /v1/messages ze stream: true
// odpowiada strumieniem SSE „Odpowiedź testowa: …”; zapytania do wglądu pod GET /__anthropic.
// Słowo ODMOWA w pytaniu = odmowa modelu (stop_reason "refusal"); BEZBETY = 400 dla zapytania z betą.
// Atrapa bramki Przelewy24 w trybie sandbox (P24_BASE_URL, tylko adres lokalny): rejestracja transakcji
// zwraca token, strona płatności to zwykła strona HTML, weryfikacja zawsze „success”. Powiadomienie
// (webhook) wysyła sam test — z podpisem liczonym z CRC konfiguracji. Zapytania pod GET /__p24.
// Atrapa API BIR1.1 GUS (GUS_BIR_URL, tylko z publicznym kluczem testowym): SOAP 1.2 z odpowiedzią
// w kopercie MTOM (multipart), jak serwer GUS. Zaloguj → sid; DaneSzukajPodmioty z innym sid → pusty
// wynik (wygasła sesja); NIP spoza GUS_COMPANIES → ErrorCode 4. Zapytania pod GET /__gus.
import http from "node:http";

const port = Number(process.argv[2] ?? 3199);
const messages = [];
const anthropicRequests = [];
const p24Requests = [];
const gusRequests = [];
const GUS_SID = "e2esid0000000000000a";
/** Firmy w atrapie rejestru REGON (NIP-y z poprawną sumą kontrolną). */
const GUS_COMPANIES = {
  "5261040828": {
    Regon: "000331501", Nip: "5261040828", Nazwa: "TESTOWA SPÓŁKA \"GUS\" & S-KA SP. Z O.O.",
    Wojewodztwo: "MAZOWIECKIE", Miejscowosc: "Warszawa", KodPocztowy: "00-925", Ulica: "ul. Test-Krucza",
    NrNieruchomosci: "208", NrLokalu: "3", Typ: "P", SilosID: "6", MiejscowoscPoczty: "Warszawa",
  },
};

function xmlEscape(s) {
  return String(s).replace(/[<>&"']/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;" })[c]);
}

function gusDane(fields) {
  const inner = Object.entries(fields).map(([k, v]) => (v ? `    <${k}>${xmlEscape(v)}</${k}>` : `    <${k} />`)).join("\r\n");
  return `<root>\r\n  <dane>\r\n${inner}\r\n  </dane>\r\n</root>`;
}

function fakeGus(req, res) {
  let body = "";
  req.on("data", (chunk) => (body += chunk));
  req.on("end", () => {
    const action = /IUslugaBIRzewnPubl\/(\w+)<\/wsa:Action>/.exec(body)?.[1] ?? "";
    const sid = req.headers.sid ?? "";
    let result = "";
    if (action === "Zaloguj") {
      result = /<ns:pKluczUzytkownika>abcde12345abcde12345</.test(body) ? GUS_SID : "";
    } else if (action === "DaneSzukajPodmioty") {
      const nip = /<dat:Nip>(\d+)<\/dat:Nip>/.exec(body)?.[1] ?? "";
      gusRequests.push({ action, nip, sessionOk: sid === GUS_SID });
      if (sid === GUS_SID) {
        const company = GUS_COMPANIES[nip];
        result = xmlEscape(
          company
            ? gusDane({ StatusNip: "", Powiat: "", Gmina: "", DataZakonczeniaDzialalnosci: "", ...company })
            : gusDane({ ErrorCode: "4", ErrorMessagePl: "Nie znaleziono podmiotu dla podanych kryteriów wyszukiwania.", Nip: nip }),
        );
      }
    } else if (action === "Wyloguj") {
      result = "true";
    }
    if (action !== "DaneSzukajPodmioty") gusRequests.push({ action });
    const boundary = "uuid:e2e-gus+id=1";
    const resultXml = result ? `<${action}Result>${result}</${action}Result>` : `<${action}Result/>`;
    const envelope =
      '<s:Envelope xmlns:s="http://www.w3.org/2003/05/soap-envelope" xmlns:a="http://www.w3.org/2005/08/addressing">' +
      `<s:Header><a:Action s:mustUnderstand="1">http://CIS/BIR/PUBL/2014/07/IUslugaBIRzewnPubl/${action}Response</a:Action></s:Header>` +
      `<s:Body><${action}Response xmlns="http://CIS/BIR/PUBL/2014/07">${resultXml}</${action}Response></s:Body></s:Envelope>`;
    res.writeHead(200, {
      "Content-Type": `multipart/related; type="application/xop+xml";start="<http://tempuri.org/0>";boundary="${boundary}";start-info="application/soap+xml"`,
    });
    res.end(
      `\r\n--${boundary}\r\nContent-ID: <http://tempuri.org/0>\r\nContent-Transfer-Encoding: 8bit\r\n` +
        `Content-Type: application/xop+xml;charset=utf-8;type="application/soap+xml"\r\n\r\n${envelope}\r\n--${boundary}--\r\n`,
    );
  });
}

function readJson(req, done) {
  let body = "";
  req.on("data", (chunk) => (body += chunk));
  req.on("end", () => done(JSON.parse(body || "{}")));
}

function sse(res, events) {
  res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache" });
  for (const [type, data] of events) res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
  res.end();
}

function fakeAnthropic(req, res) {
  let body = "";
  req.on("data", (chunk) => (body += chunk));
  req.on("end", () => {
    const payload = JSON.parse(body || "{}");
    anthropicRequests.push({ headers: { "anthropic-beta": req.headers["anthropic-beta"] ?? null }, body: payload });
    if (!payload.stream) {
      // Dopasowania (matchmaking) i inne wywołania bez strumienia — błąd bez ponawiania, jak bez klucza.
      return send(res, 400, { type: "error", error: { type: "invalid_request_error", message: "e2e fake" } });
    }
    const question = [...(payload.messages ?? [])].reverse().find((m) => m.role === "user")?.content ?? "";
    // BEZBETY w pytaniu = konto bez bety fallbacków: zapytanie z betą dostaje 400.
    if (String(question).includes("BEZBETY") && String(req.headers["anthropic-beta"] ?? "").includes("server-side-fallback")) {
      return send(res, 400, { type: "error", error: { type: "invalid_request_error", message: "e2e: beta niedostępna" } });
    }
    const refusal = String(question).includes("ODMOWA");
    const text = refusal ? "Częściowa" : `Odpowiedź testowa: ${question}`;
    const parts = text.match(/.{1,12}/gsu) ?? [text];
    const usage = { input_tokens: 10, output_tokens: parts.length };
    sse(res, [
      ["message_start", { message: { id: "msg_e2e", type: "message", role: "assistant", model: payload.model, content: [], stop_reason: null, stop_sequence: null, usage } }],
      ["content_block_start", { index: 0, content_block: { type: "text", text: "" } }],
      ...parts.map((part) => ["content_block_delta", { index: 0, delta: { type: "text_delta", text: part } }]),
      ["content_block_stop", { index: 0 }],
      ["message_delta", { delta: { stop_reason: refusal ? "refusal" : "end_turn", stop_sequence: null }, usage }],
      ["message_stop", {}],
    ]);
  });
}

function send(res, status, body) {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
}

http
  .createServer((req, res) => {
    const url = new URL(req.url, `http://127.0.0.1:${port}`);
    if (req.method === "GET" && url.pathname === "/__health") return send(res, 200, { ok: true });
    if (req.method === "GET" && url.pathname === "/__messages") {
      const to = url.searchParams.get("to");
      return send(res, 200, to ? messages.filter((m) => [].concat(m.to).includes(to)) : messages);
    }
    if (req.method === "DELETE" && url.pathname === "/__messages") {
      messages.length = 0;
      return send(res, 200, { ok: true });
    }
    if (req.method === "GET" && url.pathname === "/__anthropic") return send(res, 200, anthropicRequests);
    if (req.method === "GET" && url.pathname === "/__p24") return send(res, 200, p24Requests);
    if (req.method === "GET" && url.pathname === "/__gus") return send(res, 200, gusRequests);
    if (req.method === "POST" && url.pathname === "/wsBIR/UslugaBIRzewnPubl.svc") return fakeGus(req, res);
    if (req.method === "POST" && url.pathname === "/api/v1/transaction/register") {
      return readJson(req, (payload) => {
        const token = `E2E-${p24Requests.length + 1}-${Date.now().toString(36)}`;
        p24Requests.push({ type: "register", token, body: payload });
        send(res, 200, { data: { token }, responseCode: 0 });
      });
    }
    if (req.method === "PUT" && url.pathname === "/api/v1/transaction/verify") {
      return readJson(req, (payload) => {
        p24Requests.push({ type: "verify", body: payload });
        send(res, 200, { data: { status: "success" }, responseCode: 0 });
      });
    }
    if (req.method === "GET" && url.pathname.startsWith("/trnRequest/")) {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      return res.end("<!doctype html><title>Atrapa Przelewy24</title><h1>Atrapa Przelewy24 (E2E)</h1>");
    }
    if (req.method === "POST" && url.pathname === "/v1/messages") return fakeAnthropic(req, res);
    if (req.method === "POST" && url.pathname === "/emails") {
      let body = "";
      req.on("data", (chunk) => (body += chunk));
      req.on("end", () => {
        const payload = JSON.parse(body || "{}");
        const id = `e2e-${messages.length + 1}`;
        messages.push({
          id,
          to: payload.to,
          from: payload.from,
          subject: payload.subject,
          html: payload.html,
          attachments: (payload.attachments ?? []).map((a) => ({ filename: a.filename, contentId: a.content_id ?? a.contentId })),
        });
        send(res, 200, { id });
      });
      return;
    }
    send(res, 404, { message: "not found" });
  })
  .listen(port, "127.0.0.1");

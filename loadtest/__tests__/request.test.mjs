import { createServer } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { requestUrl } from "../lib.mjs";

// Serwer, który odpowiada na każde żądanie po 300 ms i liczy żądania obsługiwane naraz.
let server;
let base;
let inFlight = 0;
let maxInFlight = 0;

beforeAll(async () => {
  server = createServer((req, res) => {
    inFlight++;
    maxInFlight = Math.max(maxInFlight, inFlight);
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () =>
      setTimeout(() => {
        inFlight--;
        const body = Buffer.concat(chunks).toString();
        res.writeHead(req.url === "/redirect" ? 303 : 200, {
          "Content-Type": "text/plain",
          Location: "/gdzies",
          "X-Content-Type-Seen": req.headers["content-type"] ?? "",
        });
        res.end(`${req.method} ${body}`);
      }, 300),
    );
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${server.address().port}`;
});

afterAll(() => new Promise((r) => server.close(r)));

describe("requestUrl", () => {
  it("równoległe POST-y trafiają do serwera naraz, a nie jeden po drugim", async () => {
    maxInFlight = 0;
    const start = performance.now();
    const res = await Promise.all(
      Array.from({ length: 8 }, (_, i) => requestUrl(`${base}/akcja`, { method: "POST", headers: { "Content-Type": "text/plain" }, body: `[${i}]` })),
    );
    const elapsed = performance.now() - start;
    expect(await Promise.all(res.map((r) => r.text()))).toEqual(Array.from({ length: 8 }, (_, i) => `POST [${i}]`));
    expect(maxInFlight).toBe(8);
    expect(elapsed).toBeLessThan(1500); // szeregowo byłoby ≥ 2400 ms
  });

  it("nie podąża za przekierowaniem i zwraca jego status oraz nagłówki", async () => {
    const r = await requestUrl(`${base}/redirect`);
    expect(r.status).toBe(303);
    expect(r.headers.get("location")).toBe("/gdzies");
  });

  it("FormData wysyła jako multipart z poprawnym nagłówkiem", async () => {
    const fd = new FormData();
    fd.append("pole", "wartość");
    const r = await requestUrl(`${base}/form`, { method: "POST", body: fd });
    expect(r.headers.get("x-content-type-seen")).toMatch(/^multipart\/form-data; boundary=/);
    expect(await r.text()).toContain("wartość");
  });

  it("przekroczenie czasu kończy się błędem TimeoutError", async () => {
    await expect(requestUrl(`${base}/wolno`, { timeoutMs: 50 })).rejects.toMatchObject({ name: "TimeoutError" });
  });
});

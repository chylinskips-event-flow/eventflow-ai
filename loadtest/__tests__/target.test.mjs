import { describe, it, expect } from "vitest";
import {
  actionIdFromFlight,
  actionRefsFromScript,
  checkStagingConfig,
  jwtPayload,
  parseArgs,
  parseEnvFile,
  parseMaxErrors,
  resolveTarget,
  scriptPathsFromHtml,
  shouldAbort,
  supabaseRef,
  testEmail,
} from "../target.mjs";

// Bezpieczniki trybu staging testów obciążenia: produkcja nie może być celem.

const STAGING = "abcdefghijklmnopqrst";
const PROD = "zyxwvutsrqponmlkjihg";
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const jwt = (payload) => `eyJ${b64({ alg: "HS256", typ: "JWT" }).slice(3)}.${b64(payload)}.podpis`;

const good = {
  LT_APP_URL: "https://eventro-git-staging-zespol.vercel.app",
  LT_SUPABASE_URL: `https://${STAGING}.supabase.co`,
  LT_SUPABASE_SERVICE_ROLE_KEY: jwt({ role: "service_role", ref: STAGING }),
  LT_PRODUCTION_SUPABASE_REF: PROD,
};
const problems = (env) => {
  try {
    checkStagingConfig(env);
    return "";
  } catch (e) {
    return e.message;
  }
};

describe("resolveTarget", () => {
  it("domyślnie local, --target ma pierwszeństwo przed LT_TARGET", () => {
    expect(resolveTarget([], {})).toBe("local");
    expect(resolveTarget([], { LT_TARGET: "staging" })).toBe("staging");
    expect(resolveTarget(["--target", "local"], { LT_TARGET: "staging" })).toBe("local");
    expect(resolveTarget(["--target=staging"], {})).toBe("staging");
  });

  it("odrzuca nieznany cel, w tym produkcję", () => {
    expect(() => resolveTarget(["--target", "production"], {})).toThrow(/Nieznany cel/);
    // brak wartości nie może po cichu przejść na local
    expect(() => resolveTarget(["--target"], { LT_TARGET: "staging" })).toThrow(/wymaga wartości/);
    expect(() => resolveTarget(["--target", "--yes"], {})).toThrow(/wymaga wartości/);
  });
});

describe("parseEnvFile", () => {
  it("czyta KLUCZ=wartość, pomija komentarze i zdejmuje cudzysłowy", () => {
    expect(parseEnvFile('# komentarz\r\nA=1\n\nB = "dwa"\nC=\'trzy\'\n#D=4')).toEqual({ A: "1", B: "dwa", C: "trzy" });
  });
});

describe("supabaseRef", () => {
  it("zwraca ref tylko dla samego adresu https://<ref>.supabase.co", () => {
    expect(supabaseRef(`https://${STAGING}.supabase.co`)).toBe(STAGING);
    expect(supabaseRef(`https://${STAGING}.supabase.co/`)).toBe(STAGING);
    expect(supabaseRef(`https://${STAGING}.supabase.co/rest/v1/`)).toBeNull();
    expect(supabaseRef(`http://${STAGING}.supabase.co`)).toBeNull();
    expect(supabaseRef("https://krotki.supabase.co")).toBeNull();
    expect(supabaseRef("nie-adres")).toBeNull();
  });
});

describe("jwtPayload", () => {
  it("dekoduje ładunek klucza JWT, inne wartości → null", () => {
    expect(jwtPayload(jwt({ role: "anon", ref: STAGING }))).toEqual({ role: "anon", ref: STAGING });
    expect(jwtPayload("sb_secret_abc")).toBeNull();
    expect(jwtPayload("")).toBeNull();
  });
});

describe("checkStagingConfig", () => {
  it("przyjmuje poprawną konfigurację stagingu", () => {
    const cfg = checkStagingConfig({ ...good, LT_VERCEL_BYPASS: " sekret " });
    expect(cfg).toMatchObject({
      appUrl: "https://eventro-git-staging-zespol.vercel.app",
      supabaseUrl: `https://${STAGING}.supabase.co`,
      ref: STAGING,
      bypassSecret: "sekret",
      warnings: [],
    });
  });

  it("odmawia, gdy adres Supabase to projekt produkcyjny", () => {
    expect(problems({ ...good, LT_SUPABASE_URL: `https://${PROD}.supabase.co` })).toMatch(/PRODUKCYJNY/);
  });

  it("odmawia, gdy klucz należy do produkcji albo do innego projektu", () => {
    expect(problems({ ...good, LT_SUPABASE_SERVICE_ROLE_KEY: jwt({ role: "service_role", ref: PROD }) })).toMatch(/PRODUKCYJNEGO/);
    expect(problems({ ...good, LT_SUPABASE_SERVICE_ROLE_KEY: jwt({ role: "service_role", ref: "inny0projekt0abcdefg" }) })).toMatch(/innego projektu/);
  });

  it("odmawia klucza anon zamiast service_role", () => {
    expect(problems({ ...good, LT_SUPABASE_SERVICE_ROLE_KEY: jwt({ role: "anon", ref: STAGING }) })).toMatch(/service_role/);
  });

  it("wymaga refu produkcji, żeby bezpiecznik miał z czym porównać", () => {
    expect(problems({ ...good, LT_PRODUCTION_SUPABASE_REF: "" })).toMatch(/LT_PRODUCTION_SUPABASE_REF/);
  });

  it("odmawia domeny produkcyjnej i adresu bez „staging”", () => {
    expect(problems({ ...good, LT_APP_URL: "https://eventro.pl" })).toMatch(/produkcję/);
    expect(problems({ ...good, LT_APP_URL: "https://sbca.eventro.pl" })).toMatch(/produkcję/);
    expect(problems({ ...good, LT_APP_URL: "https://eventro-git-main-zespol.vercel.app" })).toMatch(/staging/);
    expect(problems({ ...good, LT_APP_URL: "http://eventro-git-staging-zespol.vercel.app" })).toMatch(/https/);
  });

  it("kropka na końcu i wielkie litery nie omijają blokady produkcji", () => {
    expect(problems({ ...good, LT_APP_URL: "https://staging.eventro.pl." })).toMatch(/produkcję/);
    expect(problems({ ...good, LT_APP_URL: "https://eventro.pl./" })).toMatch(/produkcję/);
    expect(problems({ ...good, LT_APP_URL: "https://STAGING.EVENTRO.PL" })).toMatch(/produkcję/);
    expect(problems({ ...good, LT_APP_URL: "https://eventro-git-staging-zespol.vercel.app." })).toMatch(/kropkę/);
  });

  it("przyjmuje tylko Preview gałęzi dokładnie „staging” (inne Preview mają bazę produkcyjną)", () => {
    expect(problems({ ...good, LT_APP_URL: "https://eventro-git-feat-loadtest-staging-zespol.vercel.app" })).toMatch(/gałęzi staging/);
    expect(problems({ ...good, LT_APP_URL: "https://eventro-git-fix-staging-x-zespol.vercel.app" })).toMatch(/gałęzi staging/);
    expect(problems({ ...good, LT_APP_URL: "https://staging.klient.pl" })).toMatch(/gałęzi staging/);
    expect(problems({ ...good, LT_APP_URL: "https://eventro-abc123-zespol.vercel.app" })).toMatch(/gałęzi staging/);
    expect(problems({ ...good, LT_APP_URL: "https://eventro-git-staging-my-event-flow.vercel.app" })).toBe("");
  });

  it("odmawia adresu Supabase z /rest/v1 (częsta pomyłka z panelu)", () => {
    expect(problems({ ...good, LT_SUPABASE_URL: `https://${STAGING}.supabase.co/rest/v1/` })).toMatch(/bez \/rest\/v1/);
  });

  it("klucz sb_secret_ przechodzi z ostrzeżeniem (nie da się z niego odczytać projektu)", () => {
    const cfg = checkStagingConfig({ ...good, LT_SUPABASE_SERVICE_ROLE_KEY: "sb_secret_xyz" });
    expect(cfg.warnings).toHaveLength(1);
  });

  it("zgłasza wszystkie problemy naraz", () => {
    const msg = problems({});
    expect(msg).toMatch(/LT_APP_URL/);
    expect(msg).toMatch(/LT_SUPABASE_URL/);
    expect(msg).toMatch(/LT_PRODUCTION_SUPABASE_REF/);
    expect(msg).toMatch(/LT_SUPABASE_SERVICE_ROLE_KEY/);
  });
});

describe("testEmail", () => {
  it("na stagingu adres testowy Resend, lokalnie domena .test", () => {
    expect(testEmail("staging", "u1-abc")).toBe("delivered+u1-abc@resend.dev");
    expect(testEmail("local", "u1-abc")).toBe("u1-abc@load.test");
  });
});

describe("parseMaxErrors", () => {
  it("domyślnie 5% na stagingu, bez progu lokalnie; przyjmuje „5%”", () => {
    expect(parseMaxErrors(undefined, "staging")).toBe(5);
    expect(parseMaxErrors(undefined, "local")).toBe(Infinity);
    expect(parseMaxErrors("2.5", "staging")).toBe(2.5);
    expect(parseMaxErrors("5%", "staging")).toBe(5);
  });

  it("błędna wartość to błąd, a nie wyłączony bezpiecznik", () => {
    expect(() => parseMaxErrors("pięć", "staging")).toThrow(/--max-errors/);
    expect(() => parseMaxErrors(true, "staging")).toThrow(/--max-errors/);
    expect(() => parseMaxErrors("150", "staging")).toThrow(/--max-errors/);
    expect(() => parseMaxErrors("-1", "staging")).toThrow(/--max-errors/);
  });
});

describe("shouldAbort", () => {
  const s = (ok, n) => Array.from({ length: n }, () => ({ ok }));
  it("przerywa dopiero od minimalnej liczby próbek i powyżej progu", () => {
    expect(shouldAbort([...s(false, 10)], 5)).toBe(false);
    expect(shouldAbort([...s(true, 95), ...s(false, 5)], 5)).toBe(false);
    expect(shouldAbort([...s(true, 94), ...s(false, 6)], 5)).toBe(true);
    expect(shouldAbort([...s(false, 100)], Infinity)).toBe(false);
  });
});

describe("odczyt identyfikatorów Server Actions", () => {
  const ID1 = "70ffcfbe080fd7bd2f795d12b0afa9651c5799ba20";
  const ID2 = "7804ee5cf4d07158ceb7f664e84876b1ce07dde739";

  it("ścieżki plików JS z HTML (także z ?dpl= i z danych RSC)", () => {
    const html = `<script src="/_next/static/chunks/a1.js" async></script><script src="/_next/static/chunks/b2.js?dpl=dpl_X"></script>` +
      `self.__next_f.push([1,"2:I[1,[\\"/_next/static/chunks/c3.js\\"]]"])<script src="/_next/static/chunks/a1.js"></script>`;
    expect(scriptPathsFromHtml(html)).toEqual(["/_next/static/chunks/a1.js", "/_next/static/chunks/b2.js?dpl=dpl_X", "/_next/static/chunks/c3.js"]);
  });

  it("nazwa → identyfikator z createServerReference w zminifikowanym JS", () => {
    const js = `y=(0,x.createServerReference)("${ID1}",x.callServer,void 0,x.findSourceMapURL,"toggleQuestionVote"),` +
      `s=(0,r.createServerReference)("${ID2}",r.callServer,void 0,r.findSourceMapURL,"registerAttendee");`;
    const refs = actionRefsFromScript(js);
    expect([...refs.get("toggleQuestionVote")]).toEqual([ID1]);
    expect([...refs.get("registerAttendee")]).toEqual([ID2]);
  });

  it("akcja przekazana jako właściwość: przez wiersz $h i wpisana od razu", () => {
    const flight = `0:["$","main",null,{}]\n5:["$","$L6",null,{"checkInByQrAction":"$h1f","checkInByIdAction":"$h20"}]\n1f:{"id":"${ID1}","bound":"$@21"}\n20:{"id":"${ID2}","bound":"$@22"}\n`;
    expect(actionIdFromFlight(flight, "checkInByQrAction")).toBe(ID1);
    expect(actionIdFromFlight(flight, "checkInByIdAction")).toBe(ID2);
    expect(actionIdFromFlight(`{"checkInByQrAction":{"id":"${ID2}","bound":null}}`, "checkInByQrAction")).toBe(ID2);
    expect(actionIdFromFlight(flight, "brakTakiej")).toBeNull();
  });
});

describe("parseArgs", () => {
  it("--yes i --build nie zjadają następnego argumentu; obsługa --klucz=wartość", () => {
    expect(parseArgs(["--target", "staging", "--yes", "ostatnieBilety"])).toEqual({ _: ["ostatnieBilety"], target: "staging", yes: true });
    expect(parseArgs(["sesja", "--vus", "50,100", "--max-errors=3"])).toEqual({ _: ["sesja"], vus: "50,100", "max-errors": "3" });
    expect(parseArgs(["--build"])).toEqual({ _: [], build: true });
  });
});

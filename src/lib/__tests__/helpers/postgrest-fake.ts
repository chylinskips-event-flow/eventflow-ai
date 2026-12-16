// Atrapa klienta Supabase z limitem PostgREST max_rows = 1000: każdy select bez head zwraca najwyżej
// 1000 wierszy (także z większym .limit()), tak jak produkcja. Obsługuje eq/in/is/not/gt, order
// (wiele kolumn, rosnąco), limit oraz count:'exact', head:true — wystarczy do stronicowania po id.
// Osadzone relacje (np. attendee:attendees(...)) wpisuje się w wiersz testu jako gotowe obiekty.

export const MAX_ROWS = 1000;

type Row = Record<string, unknown>;

export type FakeCall = {
  table: string;
  op: "select" | "insert" | "update" | "upsert" | "delete";
  head: boolean;
  filters: [string, string, unknown][];
  limit: number | null;
};

/** Id w formacie UUID, rosnące jak liczba (porządek tekstowy = porządek liczbowy). */
export const uuid = (n: number, prefix = "0") =>
  `${prefix.repeat(8)}-0000-4000-8000-${String(n).padStart(12, "0")}`;

export function createPostgrestFake() {
  const tables: Record<string, Row[]> = {};
  const calls: FakeCall[] = [];
  /** Tabele, których odczyt zwraca błąd (np. limit czasu). */
  const failOn = new Set<string>();

  function from(table: string) {
    const filters: ((r: Row) => boolean)[] = [];
    const call: FakeCall = { table, op: "select", head: false, filters: [], limit: null };
    const order: string[] = [];
    let payload: Row | Row[] = {};
    const rows = () => (tables[table] ?? []).filter((r) => filters.every((f) => f(r)));

    const run = () => {
      calls.push(call);
      if (call.op === "select" && failOn.has(table)) {
        return { data: null, count: null, error: { code: "57014", message: "canceling statement due to statement timeout" } };
      }
      if (call.op === "insert" || call.op === "upsert") {
        (tables[table] ??= []).push(...(Array.isArray(payload) ? payload : [payload]).map((r) => ({ ...r })));
        return { data: null, error: null };
      }
      if (call.op === "update") {
        rows().forEach((r) => Object.assign(r, payload));
        return { data: null, error: null };
      }
      if (call.op === "delete") {
        const gone = new Set(rows());
        tables[table] = (tables[table] ?? []).filter((r) => !gone.has(r));
        return { data: null, error: null };
      }
      const hit = rows();
      if (call.head) return { data: null, count: hit.length, error: null };
      const sorted = order.length
        ? [...hit].sort((a, b) => {
            for (const c of order) {
              const x = String(a[c] ?? "");
              const y = String(b[c] ?? "");
              if (x !== y) return x < y ? -1 : 1;
            }
            return 0;
          })
        : hit;
      return { data: sorted.slice(0, Math.min(call.limit ?? Infinity, MAX_ROWS)), error: null };
    };

    const add = (name: string, c: string, v: unknown, f: (r: Row) => boolean) => {
      call.filters.push([name, c, v]);
      filters.push(f);
      return b;
    };
    const b: Record<string, unknown> = {
      select: (_cols?: string, opts?: { head?: boolean }) => {
        if (call.op === "select") call.head = !!opts?.head;
        return b;
      },
      insert: (p: Row | Row[]) => ((call.op = "insert"), (payload = p), b),
      upsert: (p: Row | Row[]) => ((call.op = "upsert"), (payload = p), b),
      update: (p: Row) => ((call.op = "update"), (payload = p), b),
      delete: () => ((call.op = "delete"), b),
      eq: (c: string, v: unknown) => add("eq", c, v, (r) => r[c] === v),
      in: (c: string, v: unknown[]) => add("in", c, v, (r) => v.includes(r[c])),
      is: (c: string, v: unknown) => add("is", c, v, (r) => (r[c] ?? null) === v),
      not: (c: string, _op: string, v: unknown) => add("not", c, v, (r) => (r[c] ?? null) !== v),
      gt: (c: string, v: unknown) => add("gt", c, v, (r) => String(r[c]) > String(v)),
      order: (c: string) => (order.push(c), b),
      limit: (n: number) => ((call.limit = n), b),
      maybeSingle: async () => {
        calls.push(call);
        return { data: rows()[0] ?? null, error: null };
      },
      then: (done: (v: unknown) => unknown, fail?: (e: unknown) => unknown) => Promise.resolve(run()).then(done, fail),
    };
    return b;
  }

  const reset = () => {
    for (const k of Object.keys(tables)) delete tables[k];
    calls.length = 0;
    failOn.clear();
  };

  return { tables, calls, failOn, reset, client: { from } };
}

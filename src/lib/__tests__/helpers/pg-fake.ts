// Atrapa klienta Supabase z zachowaniem PostgREST istotnym dla limitu wierszy: filtry, porządek,
// limit, count head i — jak max_rows = 1000 — po cichu ucina każdy odczyt do MAX_ROWS wierszy.
// Kolumn z select() nie zawęża (zwraca całe wiersze z osadzonymi polami podanymi w danych).

export type FakeRow = Record<string, unknown>;
type Pred = (r: FakeRow) => boolean;
type Result = { data: unknown; error: unknown; count?: number | null };

export const MAX_ROWS = 1000;

function cmp(a: unknown, b: unknown): number {
  if (a === b) return 0;
  if (a == null) return 1;
  if (b == null) return -1;
  if (typeof a === "number" && typeof b === "number") return a - b;
  const sa = String(a);
  const sb = String(b);
  return sa < sb ? -1 : sa > sb ? 1 : 0;
}

/** Dzieli „a.eq.1,and(b.eq.2,c.lt.3)” po przecinkach najwyższego poziomu. */
function splitTop(s: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = "";
  for (const ch of s) {
    if (ch === "(") depth++;
    if (ch === ")") depth--;
    if (ch === "," && depth === 0) {
      out.push(cur);
      cur = "";
    } else cur += ch;
  }
  if (cur) out.push(cur);
  return out;
}

function parseTerm(term: string): Pred {
  const t = term.trim();
  const logic = /^(and|or)\((.*)\)$/.exec(t);
  if (logic) {
    const parts = splitTop(logic[2]).map(parseTerm);
    return logic[1] === "and" ? (r) => parts.every((p) => p(r)) : (r) => parts.some((p) => p(r));
  }
  const [col, op, ...rest] = t.split(".");
  const raw = rest.join(".").replace(/^"|"$/g, "");
  const val: unknown = raw === "true" ? true : raw === "false" ? false : raw;
  const num = (v: unknown) => (typeof v === "number" ? Number(val) : val);
  switch (op) {
    case "eq":
      return (r) => r[col] === num(r[col]);
    case "neq":
      return (r) => r[col] !== num(r[col]);
    case "gt":
      return (r) => cmp(r[col], num(r[col])) > 0;
    case "lt":
      return (r) => cmp(r[col], num(r[col])) < 0;
    default:
      throw new Error(`pg-fake: nieobsługiwany operator ${op}`);
  }
}

export function createPgFake() {
  const tables: Record<string, FakeRow[]> = {};
  /** Błąd dla tabeli (np. { code: "57014" }) — każdy odczyt z niej go zwraca. */
  const errors: Record<string, { code: string } | null> = {};
  const calls: { table: string; head: boolean; limit?: number }[] = [];

  function from(table: string) {
    const preds: Pred[] = [];
    const orders: { col: string; asc: boolean }[] = [];
    let limit: number | undefined;
    let head = false;
    let isUpdate: FakeRow | null = null;

    const rows = () => {
      let rs = (tables[table] ?? []).filter((r) => preds.every((p) => p(r)));
      if (orders.length) {
        rs = [...rs].sort((a, b) => {
          for (const o of orders) {
            const c = cmp(a[o.col], b[o.col]);
            if (c !== 0) return o.asc ? c : -c;
          }
          return 0;
        });
      }
      return rs;
    };
    const run = (): Result => {
      calls.push({ table, head, limit });
      const error = errors[table] ?? null;
      if (error) return { data: null, error, count: null };
      const rs = rows();
      if (isUpdate) {
        rs.forEach((r) => Object.assign(r, isUpdate));
        return { data: rs, error: null };
      }
      if (head) return { data: null, error: null, count: rs.length };
      return { data: rs.slice(0, Math.min(limit ?? Infinity, MAX_ROWS)), error: null, count: null };
    };

    const b: Record<string, unknown> = {
      select: (_cols?: string, opts?: { head?: boolean }) => ((head = !!opts?.head), b),
      update: (p: FakeRow) => ((isUpdate = p), b),
      eq: (c: string, v: unknown) => (preds.push((r) => r[c] === v), b),
      neq: (c: string, v: unknown) => (preds.push((r) => r[c] !== v), b),
      gt: (c: string, v: unknown) => (preds.push((r) => cmp(r[c], v) > 0), b),
      lt: (c: string, v: unknown) => (preds.push((r) => cmp(r[c], v) < 0), b),
      gte: (c: string, v: unknown) => (preds.push((r) => cmp(r[c], v) >= 0), b),
      lte: (c: string, v: unknown) => (preds.push((r) => cmp(r[c], v) <= 0), b),
      in: (c: string, v: unknown[]) => (preds.push((r) => v.includes(r[c])), b),
      is: (c: string, v: unknown) => (preds.push((r) => (r[c] ?? null) === v), b),
      not: (c: string, op: string, v: unknown) => {
        if (op !== "is") throw new Error(`pg-fake: not.${op}`);
        preds.push((r) => (r[c] ?? null) !== v);
        return b;
      },
      or: (expr: string) => {
        const p = parseTerm(`or(${expr})`);
        preds.push(p);
        return b;
      },
      order: (col: string, opts?: { ascending?: boolean }) => (orders.push({ col, asc: opts?.ascending ?? true }), b),
      limit: (n: number) => ((limit = n), b),
      maybeSingle: async () => {
        const r = run();
        if (r.error) return r;
        return { data: (r.data as FakeRow[])[0] ?? null, error: null };
      },
      then: (res: (v: Result) => unknown, rej?: (e: unknown) => unknown) => Promise.resolve(run()).then(res, rej),
    };
    return b;
  }

  const reset = () => {
    for (const k of Object.keys(tables)) delete tables[k];
    for (const k of Object.keys(errors)) delete errors[k];
    calls.length = 0;
  };

  return { client: { from, rpc: async () => ({ data: [], error: null }) }, tables, errors, calls, reset };
}

/** Identyfikator o stałej szerokości — porządek tekstowy zgodny z kolejnością tworzenia. */
export const fakeId = (prefix: string, n: number) => `${prefix}-${String(n).padStart(6, "0")}`;

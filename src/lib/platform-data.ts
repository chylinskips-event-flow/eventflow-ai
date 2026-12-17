// Odczyty panelu operatora. KAŻDĄ funkcję wywoływać dopiero po requireSuperAdmin().
import { createAdminClient } from "@/lib/supabase/admin";
import {
  computeEntitlements,
  type EntitlementSource,
  type OverrideRow,
  type PlanRow,
} from "@/lib/entitlements-core";
import type { PlatformSelection } from "@/lib/platform-selection";
import { fetchAllByKey } from "@/lib/paginate";

export type { PlatformSelection };

export type PlatformPlan = PlanRow;

export type EffectivePlan = {
  planKey: string | null;
  planName: string | null;
  /** override / subscription (Stripe) / default (Free) */
  source: EntitlementSource;
  overrideExpired: boolean;
};

export type PlatformOverride = {
  plan_key: string | null;
  features: Record<string, boolean> | null;
  limits: Record<string, number | null> | null;
  reason: string | null;
  expires_at: string | null;
  updated_at: string;
};

export type PlatformSubscription = {
  plan_key: string;
  status: string;
  current_period_end: string | null;
  stripe_subscription_id: string | null;
};

export type PlatformOrganization = {
  id: string;
  name: string;
  slug: string;
  owner_user_id: string;
  owner_email: string | null;
  billing_email: string | null;
  created_at: string;
  event_count: number;
  effective: EffectivePlan;
  override: PlatformOverride | null;
  subscription: PlatformSubscription | null;
  /** Pakiet wybrany na czas testów (bezpłatnie) — obowiązuje tylko przy wyłączonym billingu. */
  selection: PlatformSelection | null;
  suspension: { reason: string | null; created_at: string } | null;
};

export type PlatformEvent = {
  id: string;
  name: string;
  slug: string;
  status: string;
  starts_at: string | null;
  created_at: string;
  organization_id: string;
  organization_name: string;
  attendees: number;
  tickets: number;
  suspension: { reason: string | null; created_at: string } | null;
  organization_suspended: boolean;
};

function effectivePlan(
  plans: PlanRow[],
  subscription: PlatformSubscription | null,
  override: PlatformOverride | null,
  now: Date,
): EffectivePlan {
  // Zawsze liczone tak, jakby billing był włączony — panel pokazuje plan, który obowiązuje
  // (albo zacznie obowiązywać po BILLING_ENABLED=true).
  const e = computeEntitlements({
    billingEnabled: true,
    plans,
    subscription,
    override: override as OverrideRow | null,
    now,
  });
  return {
    planKey: e.planKey,
    planName: e.planName,
    source: e.source,
    overrideExpired: Boolean(
      override?.expires_at && new Date(override.expires_at) <= now,
    ),
  };
}

type SelectionRow = {
  organization_id: string;
  plan_key: string;
  selected_by: string | null;
  created_at: string;
  updated_at: string;
};

/** Wybory pakietów na czas testów. Błąd (np. migracja niezastosowana) = brak wyborów, panel działa dalej. */
async function planSelections(): Promise<SelectionRow[]> {
  const admin = createAdminClient();
  const { data, error } = await allByOrg<SelectionRow>((after, size) => {
    let q = admin.from("plan_selections").select("organization_id, plan_key, selected_by, created_at, updated_at");
    if (after != null) q = q.gt("organization_id", after);
    return q.order("organization_id", { ascending: true }).limit(size);
  });
  if (error) {
    console.error("[platform] plan_selections read failed:", errorCode(error));
    return [];
  }
  return data;
}

type KeyPage<T> = PromiseLike<{ data: T[] | null; error: unknown }>;

/**
 * Komplet wierszy tabeli kluczowanej organization_id (keyset). PostgREST ucina każdy select do 1000
 * wierszy — także `.range(0, 4999)` — więc dawne odczyty „do 5000” po cichu gubiły organizacje.
 */
function allByOrg<T extends { organization_id: string }>(page: (after: string | null, size: number) => KeyPage<T>) {
  return fetchAllByKey<T, "organization_id">(page, { key: "organization_id" });
}

function errorMessage(error: unknown): string {
  return (error as { message?: string } | null)?.message ?? "unknown";
}

/** Do logów tylko kod błędu (bez treści zapytania). */
function errorCode(error: unknown): string {
  return (error as { code?: string } | null)?.code ?? "unknown";
}

/** E-maile właścicieli z Supabase Auth (stronicowane). */
async function ownerEmails(): Promise<Map<string, string | null>> {
  const admin = createAdminClient();
  const map = new Map<string, string | null>();
  for (let page = 1; page <= 50; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) {
      console.error("[platform] listUsers failed:", error.message);
      break;
    }
    for (const u of data.users) map.set(u.id, u.email ?? null);
    if (data.users.length < 1000) break;
  }
  return map;
}

export async function getPlans(): Promise<PlanRow[]> {
  const { data, error } = await createAdminClient()
    .from("plans")
    .select("key, name, sort_order, is_active, features, limits")
    .order("sort_order", { ascending: true });
  if (error) throw new Error(`plans read failed: ${error.message}`);
  return (data ?? []) as PlanRow[];
}

async function getEventCounts(
  eventIds: string[],
): Promise<Map<string, { attendees: number; tickets: number }>> {
  if (eventIds.length === 0) return new Map();
  const { data, error } = await createAdminClient().rpc("platform_event_counts", {
    p_event_ids: eventIds,
  });
  if (error) throw new Error(`platform_event_counts failed: ${error.message}`);
  const map = new Map<string, { attendees: number; tickets: number }>();
  for (const row of (data ?? []) as { event_id: string; attendees: number; tickets: number }[]) {
    map.set(row.event_id, { attendees: Number(row.attendees), tickets: Number(row.tickets) });
  }
  return map;
}

export async function listOrganizations(): Promise<PlatformOrganization[]> {
  const admin = createAdminClient();
  type OrgRow = {
    id: string;
    name: string;
    slug: string;
    owner_user_id: string;
    billing_email: string | null;
    created_at: string;
  };
  type SubRow = PlatformSubscription & { organization_id: string };
  type OverrideDbRow = PlatformOverride & { organization_id: string };
  type SuspensionRow = { organization_id: string; reason: string | null; created_at: string };
  const [orgs, events, subs, overrides, suspensions, plans, emails, selections] = await Promise.all([
    // Komplet organizacji stronami po id; kolejność (najnowsze na górze) ustawiamy niżej.
    fetchAllByKey<OrgRow>((after, size) => {
      let q = admin.from("organizations").select("id, name, slug, owner_user_id, billing_email, created_at");
      if (after != null) q = q.gt("id", after);
      return q.order("id", { ascending: true }).limit(size);
    }),
    // Funkcja zwraca wiersz na organizację — też podlega limitowi 1000, więc stronami po organization_id.
    allByOrg<{ organization_id: string; events: number }>((after, size) => {
      let q = admin.rpc("platform_org_event_counts").select("organization_id, events");
      if (after != null) q = q.gt("organization_id", after);
      return q.order("organization_id", { ascending: true }).limit(size) as unknown as KeyPage<{
        organization_id: string;
        events: number;
      }>;
    }),
    allByOrg<SubRow>((after, size) => {
      let q = admin
        .from("subscriptions")
        .select("organization_id, plan_key, status, current_period_end, stripe_subscription_id");
      if (after != null) q = q.gt("organization_id", after);
      return q.order("organization_id", { ascending: true }).limit(size);
    }),
    allByOrg<OverrideDbRow>((after, size) => {
      let q = admin
        .from("entitlement_overrides")
        .select("organization_id, plan_key, features, limits, reason, expires_at, updated_at");
      if (after != null) q = q.gt("organization_id", after);
      return q.order("organization_id", { ascending: true }).limit(size);
    }),
    allByOrg<SuspensionRow>((after, size) => {
      let q = admin.from("organization_suspensions").select("organization_id, reason, created_at");
      if (after != null) q = q.gt("organization_id", after);
      return q.order("organization_id", { ascending: true }).limit(size);
    }),
    getPlans(),
    ownerEmails(),
    planSelections(),
  ]);
  for (const res of [orgs, events, subs, overrides, suspensions]) {
    if (res.error) throw new Error(`platform read failed: ${errorMessage(res.error)}`);
  }

  const eventCount = new Map<string, number>();
  for (const row of events.data) {
    eventCount.set(row.organization_id, Number(row.events));
  }
  const subBy = new Map(subs.data.map((s) => [s.organization_id, s]));
  const ovBy = new Map(overrides.data.map((o) => [o.organization_id, o]));
  const susBy = new Map(suspensions.data.map((s) => [s.organization_id, s]));
  const selBy = new Map(selections.map((s) => [s.organization_id, s]));
  const planBy = new Map(plans.map((p) => [p.key, p]));
  const now = new Date();
  // Najnowsze organizacje na górze (jak dawne ORDER BY created_at DESC), remis po id.
  const orgRows = [...orgs.data].sort((a, b) =>
    a.created_at !== b.created_at ? (a.created_at < b.created_at ? 1 : -1) : a.id < b.id ? -1 : a.id > b.id ? 1 : 0,
  );

  return orgRows.map((o) => {
    const subscription = (subBy.get(o.id) ?? null) as PlatformSubscription | null;
    const override = (ovBy.get(o.id) ?? null) as PlatformOverride | null;
    const suspension = susBy.get(o.id) ?? null;
    const sel = selBy.get(o.id);
    const selPlan = sel ? planBy.get(sel.plan_key) : undefined;
    return {
      id: o.id,
      name: o.name,
      slug: o.slug,
      owner_user_id: o.owner_user_id,
      owner_email: emails.get(o.owner_user_id) ?? null,
      billing_email: o.billing_email,
      created_at: o.created_at,
      event_count: eventCount.get(o.id) ?? 0,
      effective: effectivePlan(plans, subscription, override, now),
      override,
      subscription,
      selection: sel
        ? {
            plan_key: sel.plan_key,
            plan_name: selPlan?.name ?? null,
            plan_active: Boolean(selPlan?.is_active),
            selected_by_email: sel.selected_by ? (emails.get(sel.selected_by) ?? null) : null,
            created_at: sel.created_at,
            updated_at: sel.updated_at,
          }
        : null,
      suspension: suspension
        ? { reason: suspension.reason, created_at: suspension.created_at }
        : null,
    };
  });
}

export async function getOrganization(id: string): Promise<PlatformOrganization | null> {
  const all = await listOrganizations();
  return all.find((o) => o.id === id) ?? null;
}

export async function listEvents(organizationId?: string): Promise<PlatformEvent[]> {
  const admin = createAdminClient();
  let query = admin
    .from("events")
    .select("id, name, slug, status, starts_at, created_at, organization_id, organizations(name)")
    .is("deleted_at", null)
    .order("created_at", { ascending: false })
    .limit(1000); // limit PostgREST — wystarczający na MVP
  if (organizationId) query = query.eq("organization_id", organizationId);

  const [events, eventSus, orgSus] = await Promise.all([
    query,
    // Zawieszenia: komplet stronami po kluczu (pojedynczy select ucina się na 1000 wierszach).
    fetchAllByKey<{ event_id: string; reason: string | null; created_at: string }, "event_id">(
      (after, size) => {
        let q = admin.from("event_suspensions").select("event_id, reason, created_at");
        if (after != null) q = q.gt("event_id", after);
        return q.order("event_id", { ascending: true }).limit(size);
      },
      { key: "event_id" },
    ),
    allByOrg<{ organization_id: string }>((after, size) => {
      let q = admin.from("organization_suspensions").select("organization_id");
      if (after != null) q = q.gt("organization_id", after);
      return q.order("organization_id", { ascending: true }).limit(size);
    }),
  ]);
  if (events.error) throw new Error(`platform read failed: ${events.error.message}`);
  for (const res of [eventSus, orgSus]) {
    if (res.error) throw new Error(`platform read failed: ${errorMessage(res.error)}`);
  }

  const counts = await getEventCounts((events.data ?? []).map((e) => e.id as string));
  const susBy = new Map(eventSus.data.map((s) => [s.event_id, s]));
  const suspendedOrgs = new Set(orgSus.data.map((s) => s.organization_id));

  return (events.data ?? []).map((e) => {
    const org = e.organizations as unknown as { name: string } | null;
    const s = susBy.get(e.id);
    const c = counts.get(e.id);
    return {
      id: e.id,
      name: e.name,
      slug: e.slug,
      status: e.status,
      starts_at: e.starts_at,
      created_at: e.created_at,
      organization_id: e.organization_id,
      organization_name: org?.name ?? "—",
      attendees: c?.attendees ?? 0,
      tickets: c?.tickets ?? 0,
      suspension: s ? { reason: s.reason, created_at: s.created_at } : null,
      organization_suspended: suspendedOrgs.has(e.organization_id),
    };
  });
}

export type AuditEntry = {
  id: number;
  actor_email: string | null;
  action: string;
  target_type: string | null;
  target_id: string | null;
  details: Record<string, unknown>;
  created_at: string;
};

export async function listAuditLog(limit = 200): Promise<AuditEntry[]> {
  const { data, error } = await createAdminClient()
    .from("super_admin_audit_log")
    .select("id, actor_email, action, target_type, target_id, details, created_at")
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw new Error(`audit read failed: ${error.message}`);
  return (data ?? []) as AuditEntry[];
}

export type SalesInquiry = {
  id: string;
  plan_key: string | null;
  name: string;
  email: string;
  company: string;
  phone: string | null;
  attendees: string | null;
  events_per_year: string | null;
  needs: string[];
  message: string | null;
  organization_id: string | null;
  status: "new" | "contacted" | "closed";
  handled_at: string | null;
  created_at: string;
};

/** Zapytania z /kontakt, od najnowszego. Błąd (np. migracja niezastosowana) = null. */
export async function listSalesInquiries(limit = 200): Promise<SalesInquiry[] | null> {
  const { data, error } = await createAdminClient()
    .from("sales_inquiries")
    .select("id, plan_key, name, email, company, phone, attendees, events_per_year, needs, message, organization_id, status, handled_at, created_at")
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) {
    console.error("[platform] sales_inquiries read failed:", error.message);
    return null;
  }
  return (data ?? []) as SalesInquiry[];
}

export type ExternalSiteEvent = {
  id: string;
  name: string;
  slug: string;
  status: string;
  organization_id: string;
  organization_name: string | null;
  external_site_url: string;
  trusted: boolean;
};

/**
 * Wydarzenia z przekierowaniem gości na stronę organizatora (dokąd prowadzi eventro.pl/e/…) i czy
 * organizacja jest zatwierdzona do bezpośredniego przekierowania. Opcjonalnie dla jednej organizacji.
 */
export async function listExternalSiteEvents(organizationId?: string): Promise<ExternalSiteEvent[]> {
  const admin = createAdminClient();
  let query = admin
    .from("events")
    .select("id, name, slug, status, organization_id, external_site_url, organizations(name)")
    .is("deleted_at", null)
    .eq("external_site_redirect", true)
    .not("external_site_url", "is", null)
    .order("updated_at", { ascending: false })
    .limit(500);
  if (organizationId) query = query.eq("organization_id", organizationId);
  const [events, trust] = await Promise.all([
    query,
    allByOrg<{ organization_id: string }>((after, size) => {
      let q = admin.from("organization_redirect_trust").select("organization_id");
      if (after != null) q = q.gt("organization_id", after);
      return q.order("organization_id", { ascending: true }).limit(size);
    }),
  ]);
  if (events.error) throw new Error(`platform read failed: ${events.error.message}`);
  // Jak dotąd: błąd odczytu zaufania = brak zatwierdzeń (lista działa dalej), ale bez cichego ucinania.
  if (trust.error) console.error("[platform] redirect trust read failed:", errorCode(trust.error));
  const trusted = new Set(trust.data.map((t) => t.organization_id));
  return (events.data ?? []).map((e) => ({
    id: e.id as string,
    name: e.name as string,
    slug: e.slug as string,
    status: e.status as string,
    organization_id: e.organization_id as string,
    organization_name: (e.organizations as unknown as { name: string } | null)?.name ?? null,
    external_site_url: e.external_site_url as string,
    trusted: trusted.has(e.organization_id as string),
  }));
}

/** Czy organizacja jest zatwierdzona do bezpośredniego przekierowania (panel operatora). */
export async function getRedirectTrust(organizationId: string): Promise<{ created_at: string } | null> {
  const { data, error } = await createAdminClient()
    .from("organization_redirect_trust")
    .select("created_at")
    .eq("organization_id", organizationId)
    .maybeSingle();
  if (error) return null;
  return (data as { created_at: string } | null) ?? null;
}

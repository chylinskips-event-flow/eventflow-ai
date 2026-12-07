"use server";

import { revalidatePath } from "next/cache";
import { getOwnOrganization } from "@/lib/organizations";
import { featureGate } from "@/lib/entitlements";
import { generateApiKey } from "@/lib/api-core";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export type ApiKeyState = {
  status: "idle" | "error" | "success";
  message?: string;
  /** Pełny klucz — tylko w odpowiedzi na utworzenie, nigdzie nie zapisywany. */
  key?: string;
};

const MAX_ACTIVE_KEYS = 10;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Nowy klucz API organizacji (pokazywany raz). */
export async function createApiKey(_prev: ApiKeyState, form: FormData): Promise<ApiKeyState> {
  const organization = await getOwnOrganization("owner");
  if (!organization) return { status: "error", message: "Klucze API może zmieniać tylko właściciel organizacji." };
  const gate = await featureGate(organization.id, "api");
  if (!gate.ok) return { status: "error", message: gate.message };

  const rawName = form.get("name");
  const name = typeof rawName === "string" ? rawName.trim().slice(0, 80) : "";
  if (!name) return { status: "error", message: "Nazwij klucz, np. „CRM” albo „Formularz na stronie”." };

  const admin = createAdminClient();
  const { count } = await admin
    .from("organization_api_keys")
    .select("id", { count: "exact", head: true })
    .eq("organization_id", organization.id)
    .is("revoked_at", null);
  if ((count ?? 0) >= MAX_ACTIVE_KEYS) {
    return { status: "error", message: `Możesz mieć najwyżej ${MAX_ACTIVE_KEYS} aktywnych kluczy. Unieważnij nieużywany.` };
  }

  const { data: auth } = await (await createClient()).auth.getUser();
  const { key, prefix, hash } = generateApiKey();
  const { error } = await admin.from("organization_api_keys").insert({
    organization_id: organization.id,
    name,
    key_prefix: prefix,
    key_hash: hash,
    can_write: form.get("can_write") === "on",
    created_by: auth.user?.id ?? null,
  });
  if (error) {
    console.error("[api-keys] insert failed:", error.message);
    return { status: "error", message: "Nie udało się utworzyć klucza. Spróbuj ponownie." };
  }
  revalidatePath("/admin/api");
  return { status: "success", message: "Klucz utworzony.", key };
}

/** Unieważnienie klucza — działa od razu, nie da się go przywrócić. */
export async function revokeApiKey(keyId: string): Promise<ApiKeyState> {
  const organization = await getOwnOrganization("owner");
  if (!organization) return { status: "error", message: "Klucze API może zmieniać tylko właściciel organizacji." };
  if (!UUID.test(keyId)) return { status: "error", message: "Nieprawidłowy klucz." };
  const { error } = await createAdminClient()
    .from("organization_api_keys")
    .update({ revoked_at: new Date().toISOString() })
    .eq("id", keyId)
    .eq("organization_id", organization.id)
    .is("revoked_at", null);
  if (error) return { status: "error", message: "Nie udało się unieważnić klucza." };
  revalidatePath("/admin/api");
  return { status: "success", message: "Klucz unieważniony." };
}

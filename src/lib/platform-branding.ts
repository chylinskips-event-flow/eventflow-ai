import { cache } from "react";
import { createAdminClient } from "@/lib/supabase/admin";
import { hasFeature } from "@/lib/entitlements";
import { isPlatformBrandingHidden } from "@/lib/platform-branding-core";

export {
  fromWithDisplayName,
  isPlatformBrandingHidden,
  pageTitle,
  stripPlatformFooter,
} from "@/lib/platform-branding-core";

/** Ustawienie organizacji (kolumna z migracji 20261205110000). Błąd odczytu = false. */
export const getPlatformBrandingSetting = cache(async (organizationId: string): Promise<boolean> => {
  const { data, error } = await createAdminClient()
    .from("organizations")
    .select("hide_platform_branding")
    .eq("id", organizationId)
    .maybeSingle();
  if (error) {
    console.error("[branding] organization read failed:", error.message);
    return false;
  }
  return data?.hide_platform_branding === true;
});

/** Czy uczestnicy i partnerzy tej organizacji mają widzieć stronę bez oznaczeń Eventro. */
export const hidesPlatformBranding = cache(async (organizationId: string): Promise<boolean> => {
  const setting = await getPlatformBrandingSetting(organizationId);
  if (!setting) return false;
  return isPlatformBrandingHidden(setting, await hasFeature(organizationId, "white_label"));
});

/** To samo dla wydarzenia (np. wysyłka maila zna tylko event). */
export const eventBranding = cache(
  async (eventId: string): Promise<{ hidden: boolean; eventName: string | null }> => {
    const { data, error } = await createAdminClient()
      .from("events")
      .select("name, organization_id")
      .eq("id", eventId)
      .maybeSingle();
    if (error || !data) return { hidden: false, eventName: null };
    return {
      hidden: await hidesPlatformBranding(data.organization_id as string),
      eventName: (data.name as string) ?? null,
    };
  },
);

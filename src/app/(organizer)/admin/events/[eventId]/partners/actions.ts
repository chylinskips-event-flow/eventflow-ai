"use server";

import { revalidatePath } from "next/cache";
import { invalidatePublicEvent } from "@/lib/public-event-tags";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { IMMUTABLE_CACHE_CONTROL, PUBLIC_IMAGE_SIZES, stripImageMetadata } from "@/lib/image-sanitize";
import { getOwnEvent } from "@/lib/events";
import { PARTNER_TIERS } from "@/lib/partner-options";
import { ORGANIZER_IMAGE_MAX_BYTES } from "@/lib/upload-validation";

export type PartnerFormState = {
  status: "idle" | "error" | "success";
  message?: string;
  warning?: boolean;
};

const TIER_VALUES = PARTNER_TIERS.map((t) => t.value) as readonly string[];

function readPartnerFields(formData: FormData) {
  const name = formData.get("name");
  const description = formData.get("description");
  const tier = formData.get("tier");
  const boothLocation = formData.get("booth_location");

  if (typeof name !== "string" || !name.trim()) {
    return { error: "Podaj nazwę partnera." } as const;
  }

  // Tier opcjonalny; jeśli podany, musi być z listy.
  const tierValue =
    typeof tier === "string" && tier.trim() ? tier.trim() : null;
  if (tierValue && !TIER_VALUES.includes(tierValue)) {
    return { error: "Nieprawidłowy poziom partnerstwa." } as const;
  }

  return {
    fields: {
      name: name.trim(),
      description:
        typeof description === "string" && description.trim()
          ? description.trim()
          : null,
      tier: tierValue,
      booth_location:
        typeof boothLocation === "string" && boothLocation.trim()
          ? boothLocation.trim()
          : null,
    },
  } as const;
}

const ALLOWED_LOGO_TYPES = ["image/jpeg", "image/png", "image/webp"];
const MAX_LOGO_SIZE_BYTES = ORGANIZER_IMAGE_MAX_BYTES;

type LogoUploadResult =
  | "ok"
  | "invalid_type"
  | "too_large"
  | "upload_error"
  | "update_error";

async function uploadPartnerLogoAndUpdateRecord(
  supabase: Awaited<ReturnType<typeof createClient>>,
  eventId: string,
  partnerId: string,
  logo: File,
): Promise<LogoUploadResult> {
  if (!ALLOWED_LOGO_TYPES.includes(logo.type)) {
    return "invalid_type";
  }

  if (logo.size > MAX_LOGO_SIZE_BYTES) {
    return "too_large";
  }

  // Publiczny bucket: zapisujemy kopię bez metadanych (EXIF/GPS), zmniejszoną do rozmiaru logo.
  const clean = await stripImageMetadata(logo, logo.type, PUBLIC_IMAGE_SIZES.logo);
  if (!clean) return "invalid_type";

  const path = `${eventId}/${partnerId}-${Date.now()}.${clean.ext}`;

  const { error: uploadError } = await supabase.storage
    .from("partner-logos")
    .upload(path, clean.body, { contentType: clean.contentType, upsert: true, cacheControl: IMMUTABLE_CACHE_CONTROL });

  if (uploadError) {
    return "upload_error";
  }

  const {
    data: { publicUrl },
  } = supabase.storage.from("partner-logos").getPublicUrl(path);

  const { error } = await supabase
    .from("partners")
    .update({ logo_url: publicUrl })
    .eq("id", partnerId);

  if (error) {
    return "update_error";
  }

  return "ok";
}

export async function createPartner(
  eventId: string,
  _prevState: PartnerFormState,
  formData: FormData,
): Promise<PartnerFormState> {
  const parsed = readPartnerFields(formData);
  if ("error" in parsed) {
    return { status: "error", message: parsed.error };
  }

  const supabase = await createClient();
  const { data: partner, error } = await supabase
    .from("partners")
    .insert({ event_id: eventId, ...parsed.fields })
    .select("id")
    .single();

  if (error || !partner) {
    return {
      status: "error",
      message: "Nie udało się dodać partnera. Spróbuj ponownie.",
    };
  }

  const logo = formData.get("logo");
  if (logo instanceof File && logo.size > 0) {
    const result = await uploadPartnerLogoAndUpdateRecord(
      supabase,
      eventId,
      partner.id,
      logo,
    );

    if (result !== "ok") {
      invalidatePublicEvent(eventId);
      revalidatePath(`/admin/events/${eventId}/partners`);
      const message =
        result === "invalid_type"
          ? "Partner dodany, ale logo nie zostało zapisane. Dozwolone formaty: JPEG, PNG, WebP."
          : result === "too_large"
            ? "Partner dodany, ale logo nie zostało zapisane, bo plik jest większy niż 4 MB."
            : "Partner dodany, ale nie udało się zapisać logo. Możesz dodać je później w edycji.";
      return { status: "success", warning: true, message };
    }
  }

  invalidatePublicEvent(eventId);
  revalidatePath(`/admin/events/${eventId}/partners`);
  return { status: "success", message: "Partner dodany." };
}

export async function updatePartner(
  eventId: string,
  partnerId: string,
  _prevState: PartnerFormState,
  formData: FormData,
): Promise<PartnerFormState> {
  const parsed = readPartnerFields(formData);
  if ("error" in parsed) {
    return { status: "error", message: parsed.error };
  }

  const supabase = await createClient();
  const { error } = await supabase
    .from("partners")
    .update(parsed.fields)
    .eq("id", partnerId)
    .eq("event_id", eventId);

  if (error) {
    return {
      status: "error",
      message: "Nie udało się zapisać zmian. Spróbuj ponownie.",
    };
  }

  invalidatePublicEvent(eventId);
  revalidatePath(`/admin/events/${eventId}/partners`);
  return { status: "success", message: "Zapisano zmiany." };
}

export async function uploadPartnerLogo(
  eventId: string,
  partnerId: string,
  _prevState: PartnerFormState,
  formData: FormData,
): Promise<PartnerFormState> {
  const file = formData.get("logo");

  if (!(file instanceof File) || file.size === 0) {
    return { status: "error", message: "Wybierz plik logo." };
  }

  const supabase = await createClient();
  const result = await uploadPartnerLogoAndUpdateRecord(
    supabase,
    eventId,
    partnerId,
    file,
  );

  if (result === "invalid_type") {
    return {
      status: "error",
      message: "Logo musi być w formacie JPEG, PNG lub WebP.",
    };
  }

  if (result === "too_large") {
    return { status: "error", message: "Logo nie może być większe niż 4 MB." };
  }

  if (result === "upload_error") {
    return {
      status: "error",
      message: "Nie udało się wgrać logo. Spróbuj ponownie.",
    };
  }

  if (result === "update_error") {
    return {
      status: "error",
      message: "Nie udało się zapisać logo. Spróbuj ponownie.",
    };
  }

  invalidatePublicEvent(eventId);
  revalidatePath(`/admin/events/${eventId}/partners`);
  return { status: "success", message: "Logo zapisane." };
}

export async function deletePartner(
  eventId: string,
  partnerId: string,
): Promise<PartnerFormState> {
  const supabase = await createClient();

  // Pliki materiałów (prywatny bucket) nie znikają z kaskadą FK — sprzątamy je przed
  // usunięciem partnera (tylko po potwierdzeniu, że event jest organizatora).
  if (await getOwnEvent(eventId)) {
    const admin = createAdminClient();
    const { data: files } = await admin
      .from("partner_materials")
      .select("file_path")
      .eq("partner_id", partnerId)
      .eq("event_id", eventId);
    const paths = (files ?? []).map((f) => f.file_path as string);
    if (paths.length > 0) await admin.storage.from("partner-materials").remove(paths);
  }

  // Kaskada FK (20260707100000) usuwa powiązane check-iny i zadania stoiska.
  const { error } = await supabase
    .from("partners")
    .delete()
    .eq("id", partnerId)
    .eq("event_id", eventId);

  if (error) {
    return {
      status: "error",
      message: `Nie udało się usunąć partnera: ${error.message}`,
    };
  }

  invalidatePublicEvent(eventId);
  revalidatePath(`/admin/events/${eventId}/partners`);
  return { status: "success", message: "Partner usunięty." };
}

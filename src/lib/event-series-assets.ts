import { createAdminClient } from "@/lib/supabase/admin";
import { eventAssetStoragePath, type EventAssetKind } from "@/lib/event-assets";
import { IMAGE_SECTION_TYPES } from "@/lib/event-sections";

const ASSET_COLUMNS: { column: "logo_url" | "badge_bg_url"; kind: EventAssetKind }[] = [
  { column: "logo_url", kind: "logo" },
  { column: "badge_bg_url", kind: "badge-bg" },
];

/**
 * Po skopiowaniu edycji w bazie: kopiuje pliki wydarzenia do katalogu nowej edycji, żeby
 * usunięcie logo, tła identyfikatora albo zdjęcia galerii w jednej edycji nie zepsuło drugiej.
 * Błąd kopiowania pliku zostawia odnośnik do pliku poprzedniej edycji (działa, tylko wspólny).
 * Zwraca liczbę plików, których nie udało się skopiować.
 */
export async function copyEditionAssets(sourceId: string, newId: string): Promise<number> {
  const admin = createAdminClient();
  let failed = 0;

  const { data: event } = await admin.from("events").select("logo_url, badge_bg_url").eq("id", newId).maybeSingle();
  if (event) {
    const logos = admin.storage.from("event-logos");
    const updates: Record<string, string> = {};
    for (const { column, kind } of ASSET_COLUMNS) {
      const path = eventAssetStoragePath(sourceId, (event as Record<string, string | null>)[column] ?? null, kind);
      if (!path) continue;
      const target = `${newId}/${path.slice(sourceId.length + 1)}`;
      const { error } = await logos.copy(path, target);
      if (error) {
        failed += 1;
        console.error(`[editions] ${kind} copy failed:`, error.message);
        continue;
      }
      updates[column] = logos.getPublicUrl(target).data.publicUrl;
    }
    if (Object.keys(updates).length > 0) {
      const { error } = await admin.from("events").update(updates).eq("id", newId);
      if (error) console.error("[editions] asset url update failed:", error.message);
    }
  }

  const { data: sections } = await admin
    .from("event_sections")
    .select("id, content")
    .eq("event_id", newId)
    .in("type", [...IMAGE_SECTION_TYPES]);
  const bucket = admin.storage.from("event-sections");
  for (const section of (sections ?? []) as { id: string; content: Record<string, unknown> | null }[]) {
    const images = Array.isArray(section.content?.images)
      ? (section.content.images as { storage_path: string; alt?: string }[])
      : [];
    if (images.length === 0) continue;
    const next = [];
    for (const img of images) {
      if (typeof img.storage_path !== "string" || !img.storage_path.startsWith(`${sourceId}/`)) {
        next.push(img);
        continue;
      }
      const file = img.storage_path.split("/").pop();
      const target = `${newId}/${section.id}/${file}`;
      const { error } = await bucket.copy(img.storage_path, target);
      if (error) {
        failed += 1;
        console.error("[editions] section image copy failed:", error.message);
        next.push(img);
      } else {
        next.push({ ...img, storage_path: target });
      }
    }
    const { error } = await admin
      .from("event_sections")
      .update({ content: { ...section.content, images: next } })
      .eq("id", section.id);
    if (error) console.error("[editions] gallery section update failed:", error.message);
  }
  return failed;
}

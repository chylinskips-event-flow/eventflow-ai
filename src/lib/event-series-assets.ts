import { createAdminClient } from "@/lib/supabase/admin";
import { eventAssetStoragePath, type EventAssetKind } from "@/lib/event-assets";
import { IMAGE_SECTION_TYPES } from "@/lib/event-sections";
import { remapBlockImages } from "@/lib/section-blocks";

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
    .select("id, type, content")
    .eq("event_id", newId);
  const bucket = admin.storage.from("event-sections");
  const copyFile = async (path: string, sectionId: string): Promise<string | null> => {
    const target = `${newId}/${sectionId}/${path.split("/").pop()}`;
    const { error } = await bucket.copy(path, target);
    if (error) {
      failed += 1;
      console.error("[editions] section image copy failed:", error.message);
      return null;
    }
    return target;
  };
  const fromSource = (path: unknown): path is string => typeof path === "string" && path.startsWith(`${sourceId}/`);

  for (const section of (sections ?? []) as { id: string; type: string; content: Record<string, unknown> | null }[]) {
    const content = section.content ?? {};
    const next: Record<string, unknown> = { ...content };
    let changed = false;

    if ((IMAGE_SECTION_TYPES as readonly string[]).includes(section.type) && Array.isArray(content.images)) {
      const images = [];
      const moved = new Map<string, string>();
      for (const img of content.images as { storage_path: string; alt?: string }[]) {
        const copied = fromSource(img?.storage_path) ? await copyFile(img.storage_path, section.id) : null;
        images.push(copied ? { ...img, storage_path: copied } : img);
        if (copied) moved.set(img.storage_path, copied);
        changed ||= !!copied;
      }
      next.images = images;
      // Własny układ: bloki „zdjęcie” wskazują pliki z puli — przepinamy je na kopie.
      if (section.type === "bloki" && moved.size) next.columns = remapBlockImages(content.columns, moved);
    }

    const style = content.style as Record<string, unknown> | undefined;
    if (style && fromSource(style.background_image)) {
      const copied = await copyFile(style.background_image, section.id);
      if (copied) {
        next.style = { ...style, background_image: copied };
        changed = true;
      }
    }

    if (!changed) continue;
    const { error } = await admin.from("event_sections").update({ content: next }).eq("id", section.id);
    if (error) console.error("[editions] section update failed:", error.message);
  }
  return failed;
}

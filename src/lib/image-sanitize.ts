// Obrazy wgrywane do PUBLICZNYCH bucketów (awatary, zdjęcia prelegentów, logo, grafiki
// wydarzenia) — tylko serwer. Ponowne zakodowanie przez sharp usuwa wszystkie metadane
// (EXIF, w tym GPS, XMP, IPTC, komentarze); orientację z EXIF wcześniej „wypalamy” w pikselach.
// Format wyjściowy = zadeklarowany typ (JPEG/PNG/WebP), więc rozszerzenie i Content-Type
// zawsze odpowiadają treści pliku, niezależnie od nazwy pliku z przeglądarki.
import sharp from "sharp";
import { MAX_INPUT_PIXELS } from "@/lib/gallery-core";

export const SANITIZABLE_IMAGE_TYPES = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
} as const;

export type SanitizableImageType = keyof typeof SANITIZABLE_IMAGE_TYPES;

export type SanitizedImage = {
  body: Buffer;
  contentType: SanitizableImageType;
  ext: (typeof SANITIZABLE_IMAGE_TYPES)[SanitizableImageType];
};

export const IMAGE_SANITIZE_ERROR = "Nie udało się odczytać obrazu. Wybierz inny plik JPG, PNG lub WebP.";

const isSanitizable = (t: string): t is SanitizableImageType => Object.hasOwn(SANITIZABLE_IMAGE_TYPES, t);

export type ImageResizeOptions = {
  /** Maksymalna szerokość w px; mniejszy obraz nie jest powiększany. */
  maxWidth?: number;
  /** Jakość JPEG/WebP (PNG jest bezstratny). Domyślnie 90. */
  quality?: number;
};

// Docelowe rozmiary obrazów pobieranych przez uczestników (często na telefonie):
// oryginał do 4 MB nie jest potrzebny do wyświetlenia banera czy logo.
export const PUBLIC_IMAGE_SIZES = {
  /** Baner i grafiki sekcji strony wydarzenia. */
  content: { maxWidth: 1600, quality: 80 },
  /** Logo wydarzenia i partnerów. */
  logo: { maxWidth: 512, quality: 80 },
  /** Zdjęcie prelegenta (karta i podgląd). */
  speakerPhoto: { maxWidth: 800, quality: 80 },
  /** Tło identyfikatora — drukowane, więc większy zapas (A6 przy 300 dpi to ok. 1240 px). */
  badgeBackground: { maxWidth: 2000, quality: 85 },
} as const satisfies Record<string, ImageResizeOptions>;

// Ścieżki w publicznych bucketach zawierają znacznik czasu, więc pod danym adresem
// nigdy nie pojawi się inna treść — przeglądarka i CDN mogą trzymać plik rok.
export const IMMUTABLE_CACHE_CONTROL = "31536000";

/**
 * Zwraca obraz bez metadanych w zadeklarowanym formacie albo null, gdy typ jest
 * niedozwolony lub pliku nie da się zdekodować jako obrazu. Opcjonalnie zmniejsza
 * obraz do maxWidth (bez powiększania) — format wyjściowy się nie zmienia.
 */
export async function stripImageMetadata(
  file: Blob,
  declaredType: string = file.type,
  options: ImageResizeOptions = {},
): Promise<SanitizedImage | null> {
  if (!isSanitizable(declaredType)) return null;
  const quality = options.quality ?? 90;
  try {
    const input = Buffer.from(await file.arrayBuffer());
    let img = sharp(input, { limitInputPixels: MAX_INPUT_PIXELS }).rotate();
    if (options.maxWidth) img = img.resize({ width: options.maxWidth, withoutEnlargement: true });
    if (declaredType === "image/jpeg") img = img.jpeg({ quality });
    else if (declaredType === "image/png") img = img.png();
    else img = img.webp({ quality });
    const body = await img.toBuffer();
    return { body, contentType: declaredType, ext: SANITIZABLE_IMAGE_TYPES[declaredType] };
  } catch {
    return null;
  }
}

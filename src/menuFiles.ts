import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';

/** A photo or PDF of a menu, ready to send to Claude. */
export type MenuFile = { name: string; mediaType: string; base64: string };

export const MAX_MENU_FILES = 5;
/** Claude's limit is 10 MB per image after base64 encoding, which adds a third. */
const MAX_IMAGE_BASE64 = 10_000_000;
/** Claude takes bigger PDFs, but they'd be slow to send from a phone. */
const MAX_PDF_BYTES = 20_000_000;

export class MenuFileError extends Error {}

/** Detects the type from the file's first bytes, since Android often mislabels files. */
export function sniffType(base64: string): string | null {
  if (base64.startsWith('/9j/')) return 'image/jpeg';
  if (base64.startsWith('iVBORw0KGgo')) return 'image/png';
  if (base64.startsWith('UklGR')) return 'image/webp';
  if (base64.startsWith('R0lGOD')) return 'image/gif';
  if (base64.startsWith('JVBERi')) return 'application/pdf';
  return null;
}

/** Lets the user pick photos or PDFs of a menu. Returns an empty list if they cancel. */
export async function pickMenuFiles(room: number): Promise<MenuFile[]> {
  const res = await DocumentPicker.getDocumentAsync({
    type: ['image/*', 'application/pdf'],
    multiple: true,
    copyToCacheDirectory: true,
  });
  if (res.canceled) return [];
  if (res.assets.length > room) throw new MenuFileError(`You can attach up to ${MAX_MENU_FILES} files.`);
  const files: MenuFile[] = [];
  for (const a of res.assets) {
    const tooBig = () => new MenuFileError(`“${a.name}” is too big. Try a screenshot of it instead.`);
    // Check before reading it all into memory.
    if ((a.size ?? 0) > MAX_PDF_BYTES) throw tooBig();
    let base64: string;
    try {
      base64 = await new File(a.uri).base64();
    } catch {
      throw new MenuFileError(`“${a.name}” could not be read.`);
    }
    const mediaType = sniffType(base64);
    if (!mediaType)
      throw new MenuFileError(`“${a.name}” isn’t a type Claude can read. Use a JPG, PNG or PDF, or a screenshot of it.`);
    if (mediaType !== 'application/pdf' && base64.length > MAX_IMAGE_BASE64) throw tooBig();
    files.push({ name: a.name, mediaType, base64 });
  }
  return files;
}

/**
 * File types that open in the system's own viewer (a PDF reader, an image viewer) rather than in
 * the code editor. The same list as `editors::DOCUMENT_EXTENSIONS`, which the backend enforces:
 * documents and media only, never anything that runs.
 */
const DOCUMENTS = new Set([
  "pdf", "png", "jpg", "jpeg", "gif", "webp", "bmp", "tif", "tiff", "ico", "heic", "avif", "mp3", "wav", "ogg", "flac", "m4a", "mp4", "mov", "mkv",
  "webm", "avi", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "odt", "ods", "odp", "rtf", "epub", "psd", "xcf",
]);

export function isDocument(path: string): boolean {
  const name = path.slice(path.lastIndexOf("/") + 1);
  const dot = name.lastIndexOf(".");
  return dot > 0 && DOCUMENTS.has(name.slice(dot + 1).toLowerCase());
}

/** "PDF reader", "image viewer", … for button labels. */
export function viewerName(path: string): string {
  const ext = path.slice(path.lastIndexOf(".") + 1).toLowerCase();
  if (ext === "pdf") return "PDF reader";
  if (["png", "jpg", "jpeg", "gif", "webp", "bmp", "tif", "tiff", "ico", "heic", "avif", "psd", "xcf"].includes(ext)) return "image viewer";
  if (["mp3", "wav", "ogg", "flac", "m4a", "mp4", "mov", "mkv", "webm", "avi"].includes(ext)) return "media player";
  return "default app";
}

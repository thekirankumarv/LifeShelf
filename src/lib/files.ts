'use client';

const EXT_MIME: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  bmp: 'image/bmp',
  avif: 'image/avif',
  heic: 'image/heic',
  heif: 'image/heif',
  tif: 'image/tiff',
  tiff: 'image/tiff',
  pdf: 'application/pdf',
  txt: 'text/plain',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};

export const IMAGE_ACCEPT = 'image/*,.heic,.heif';
export const BILL_ACCEPT = `${IMAGE_ACCEPT},application/pdf,.pdf`;
export const DOC_ACCEPT = `${BILL_ACCEPT},.txt,.doc,.docx,.xls,.xlsx`;

const MAX_FILE_BYTES = 50 * 1024 * 1024;

const ext = (name: string) => name.split('.').pop()?.toLowerCase() ?? '';

/** Some systems (Windows with HEIC, older Android) hand over files with an empty type. */
export function withMime(file: File): File {
  const type = file.type || EXT_MIME[ext(file.name)] || '';
  return type === file.type ? file : new File([file], file.name, { type, lastModified: file.lastModified });
}

export const isImage = (f: { type?: string; mimeType?: string; name?: string }) =>
  (f.type || f.mimeType || EXT_MIME[ext(f.name ?? '')] || '').startsWith('image/');

export const isPdf = (f: { type?: string; mimeType?: string; name?: string }) =>
  (f.type || f.mimeType) === 'application/pdf' || ext(f.name ?? '') === 'pdf';

/** Returns a user-facing problem with the file, or null when it can be used. */
export function fileProblem(file: File, accept: 'bill' | 'doc'): string | null {
  if (file.size === 0) return `${file.name} is empty.`;
  if (file.size > MAX_FILE_BYTES) return `${file.name} is over 50 MB. Use a smaller file or a compressed PDF.`;
  if (accept === 'bill' && !isImage(file) && !isPdf(file)) return `${file.name} isn't a photo or PDF. Bills can be scanned from JPG, PNG, HEIC, WEBP or PDF.`;
  return null;
}

/**
 * Re-encodes any image the browser can decode (JPG, PNG, WEBP, GIF, BMP, AVIF, and HEIC in Safari)
 * as a JPEG no larger than `maxEdge`. Returns null when this browser can't decode the format.
 */
export async function toJpeg(file: Blob, maxEdge = 1600, quality = 0.85): Promise<Blob | null> {
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#fff'; // transparent PNGs otherwise turn black
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    return await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
  } catch {
    return null;
  }
}

/**
 * Draws a PDF's first page as a JPEG. Mobile browsers (Android Chrome) have no inline PDF viewer,
 * so an <iframe> shows a broken-file icon there. pdf.js loads only when needed.
 */
export async function pdfToJpeg(file: Blob, width = 1200): Promise<Blob | null> {
  try {
    const pdfjs = await import('pdfjs-dist');
    pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString();
    const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
    // ponytail: first page only; bills are usually one page and the original file stays attached.
    const page = await doc.getPage(1);
    const viewport = page.getViewport({ scale: width / page.getViewport({ scale: 1 }).width });
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    await page.render({ canvas, viewport, background: '#fff' }).promise;
    void doc.loadingTask.destroy();
    return await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85));
  } catch {
    return null;
  }
}

export const formatName = (name: string) => ext(name).toUpperCase() || 'This';

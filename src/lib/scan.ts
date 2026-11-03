'use client';

import { getAccessToken } from '@/lib/google/auth';
import { formatName, isPdf, toJpeg } from '@/lib/files';

export interface ScanResult {
  productName?: string | null;
  brand?: string | null;
  model?: string | null;
  purchaseDate?: string | null;
  price?: number | null;
  sellerName?: string | null;
  invoiceNumber?: string | null;
  warrantyMonths?: number | null;
  customerCareNumber?: string | null;
}

/** Keeps requests well under hosting body limits (~4.5 MB on Vercel once base64-encoded). */
const MAX_RAW_BYTES = 3_000_000;
/** Formats Gemini reads directly, used when this browser can't convert the image itself. */
const GEMINI_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'];

const readDataUrl = (file: Blob) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as string);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });

async function toPayload(file: File): Promise<{ image: string; mimeType: string }> {
  if (isPdf(file)) {
    if (file.size > MAX_RAW_BYTES) throw new Error('This PDF is over 3 MB. Upload a photo or screenshot of the bill instead.');
    return { image: await readDataUrl(file), mimeType: 'application/pdf' };
  }
  const jpeg = await toJpeg(file);
  if (jpeg) return { image: await readDataUrl(jpeg), mimeType: 'image/jpeg' };
  // Browser can't decode it (e.g. HEIC in Chrome); Gemini can, if it's small enough.
  if (GEMINI_IMAGE_TYPES.includes(file.type) && file.size <= MAX_RAW_BYTES)
    return { image: await readDataUrl(file), mimeType: file.type };
  throw new Error(
    `${formatName(file.name)} photos can't be read in this browser. Save the bill as JPG, PNG or PDF, or set your camera to "Most compatible".`,
  );
}

export async function scanBill(file: File): Promise<ScanResult> {
  if (!navigator.onLine) throw new Error('Scanning needs an internet connection. You can enter the details by hand.');
  const token = getAccessToken();
  if (!token) throw new Error('Sign in with Google (or reconnect it) to scan bills.');
  const res = await fetch('/api/scan-bill', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify(await toPayload(file)),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? `Scan failed (${res.status})`);
  return body;
}

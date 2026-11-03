'use client';

import { formatName, isPdf, toJpeg } from '@/lib/files';
import { GeminiError, generateJson, getGeminiKey } from '@/lib/gemini';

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

/** Keeps inline request data well under Gemini's 20 MB limit and quick to upload on mobile. */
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

const PROMPT = `Extract purchase details from this bill or invoice. Return JSON with:
productName, brand, model, purchaseDate (YYYY-MM-DD), price (number in rupees, total paid for the main product),
sellerName, invoiceNumber,
warrantyMonths (number, only if the bill states a warranty period), customerCareNumber.
Use null for anything not present. Do not guess.`;

const text = { type: 'STRING', nullable: true };
const num = { type: 'NUMBER', nullable: true };
const SCHEMA = {
  type: 'OBJECT',
  properties: {
    productName: text,
    brand: text,
    model: text,
    purchaseDate: text,
    price: num,
    sellerName: text,
    invoiceNumber: text,
    warrantyMonths: num,
    customerCareNumber: text,
  },
};

export async function scanBill(file: File): Promise<ScanResult> {
  const key = getGeminiKey();
  if (!key) throw new Error('Add your free Gemini API key in Settings → Bill scanning to scan bills.');
  if (!navigator.onLine) throw new Error('Scanning needs an internet connection. You can enter the details by hand.');
  const { image, mimeType } = await toPayload(file);
  const data = image.replace(/^data:[\w/+.-]+;base64,/, '');
  try {
    return (await generateJson(key, [{ text: PROMPT }, { inlineData: { mimeType, data } }], SCHEMA)) as ScanResult;
  } catch (e) {
    throw e instanceof GeminiError ? new Error(`${e.title}. ${e.message}`) : e;
  }
}

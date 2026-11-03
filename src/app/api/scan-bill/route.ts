import { GoogleGenAI, Type } from '@google/genai';
import { rateLimit, verifyRequest } from '@/lib/google/server-auth';

// Base64 of a 3 MB file plus JSON overhead.
const MAX_BODY_BYTES = 4_200_000;
const ALLOWED = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'application/pdf'];

const PROMPT = `Extract purchase details from this bill or invoice. Return JSON with:
productName, brand, model, purchaseDate (YYYY-MM-DD), price (number in rupees, total paid for the main product),
sellerName, invoiceNumber,
warrantyMonths (number, only if the bill states a warranty period), customerCareNumber.
Use null for anything not present. Do not guess.`;

export async function POST(req: Request) {
  if (!process.env.GEMINI_API_KEY) {
    return Response.json(
      { error: 'Bill scanning is not set up on this server. Add GEMINI_API_KEY to the environment.' },
      { status: 503 },
    );
  }
  const user = await verifyRequest(req);
  if (!user) return Response.json({ error: 'Sign in with Google to scan bills.' }, { status: 401 });
  if (!rateLimit(`scan:${user.uid}`, 30, 60 * 60 * 1000)) {
    return Response.json({ error: 'Too many scans in the last hour. Try again later or enter the details by hand.' }, { status: 429 });
  }
  if (Number(req.headers.get('content-length') ?? 0) > MAX_BODY_BYTES) {
    return Response.json({ error: 'This file is too large to scan. Use a smaller photo.' }, { status: 413 });
  }

  const body = await req.text();
  if (body.length > MAX_BODY_BYTES) return Response.json({ error: 'This file is too large to scan. Use a smaller photo.' }, { status: 413 });
  const { image, mimeType } = (() => {
    try {
      return JSON.parse(body) as { image?: unknown; mimeType?: unknown };
    } catch {
      return {};
    }
  })();
  if (typeof image !== 'string' || !image) return Response.json({ error: 'Missing image data' }, { status: 400 });
  const type = typeof mimeType === 'string' && ALLOWED.includes(mimeType) ? mimeType : 'image/jpeg';
  const data = image.replace(/^data:[\w/+.-]+;base64,/, '');
  if (!/^[A-Za-z0-9+/]+=*$/.test(data)) return Response.json({ error: 'The file could not be read.' }, { status: 400 });

  try {
    const gemini = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
    const response = await gemini.models.generateContent({
      model: process.env.GEMINI_MODEL || 'gemini-2.5-flash',
      contents: [{ parts: [{ text: PROMPT }, { inlineData: { mimeType: type, data } }] }],
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            productName: { type: Type.STRING, nullable: true },
            brand: { type: Type.STRING, nullable: true },
            model: { type: Type.STRING, nullable: true },
            purchaseDate: { type: Type.STRING, nullable: true },
            price: { type: Type.NUMBER, nullable: true },
            sellerName: { type: Type.STRING, nullable: true },
            invoiceNumber: { type: Type.STRING, nullable: true },
            warrantyMonths: { type: Type.NUMBER, nullable: true },
            customerCareNumber: { type: Type.STRING, nullable: true },
          },
        },
      },
    });
    return Response.json(JSON.parse(response.text || '{}'));
  } catch (error) {
    console.error('OCR error:', error);
    const status = (error as { status?: number }).status;
    if (status && [400, 401, 403, 404].includes(status) && !(error instanceof SyntaxError)) {
      return Response.json(
        { error: 'Bill scanning is misconfigured on the server. Check GEMINI_API_KEY and GEMINI_MODEL.' },
        { status: 503 },
      );
    }
    if (status === 429) {
      return Response.json({ error: 'Bill scanning has hit its free usage limit for now. Try again later or enter the details by hand.' }, { status: 503 });
    }
    return Response.json({ error: 'The bill could not be read. Try a sharper, well-lit photo.' }, { status: 502 });
  }
}

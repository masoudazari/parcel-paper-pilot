import { LIMIT, type ExtractionInput } from './input-contract';
import { normalizeParcel, parcelSchema, type Parcel } from './parcels';
import { z } from 'zod';

type Extract = (input: ExtractionInput) => Promise<{ rows: Parcel[]; error: string | null }>;

export async function processPdfs(
  pdfs: File[], extract: Extract, encode: (file: File) => Promise<string>, status: (message: string) => void,
): Promise<Parcel[]> {
  // Preflight every part before the first billable request.
  for (const pdf of pdfs) if (pdf.size > LIMIT) throw new Error(`PDF «${pdf.name}» بیش از ۱۰ مگابایت است.`);
  const collected: Parcel[] = [];
  for (const [index, pdf] of pdfs.entries()) {
    status(`در حال پردازش… (${index + 1} از ${pdfs.length})`);
    try {
      const result = await extract({ name: pdf.name.slice(0, 200), pdf: await encode(pdf) });
      if (result.error) throw new Error(result.error);
      collected.push(...z.array(parcelSchema).parse(result.rows).map(normalizeParcel));
    } catch (error) {
      throw new Error(`بخش ${index + 1} از ${pdfs.length} (${pdf.name}) ناموفق بود: ${error instanceof Error ? error.message : 'پاسخ دریافت نشد.'} خروجی نهایی ساخته نشد.`);
    }
  }
  return collected;
}
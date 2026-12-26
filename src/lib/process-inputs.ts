import { LIMIT, type ExtractionInput } from './input-contract';
import { mapLimit } from './concurrency';
import { pageCounts } from './page-counts';
import { normalizeParcel, parcelSchema, type Parcel } from './parcels';
import { z } from 'zod';

type Extract = (input: ExtractionInput) => Promise<{ rows: Parcel[]; error: string | null }>;

// Two parts are sent at the same time; rows are joined in the original part order.
const PARALLEL_PARTS = 1;

export async function processPdfs(
  pdfs: File[], extract: Extract, encode: (file: File) => Promise<string>, status: (message: string) => void, notes?: string,
  // Parts that already succeeded in an earlier attempt (index -> rows). Kept between attempts, so a retry only sends the rest.
  done: Map<number, Parcel[]> = new Map(),
): Promise<Parcel[]> {
  // Preflight every part before the first billable request.
  for (const pdf of pdfs) if (pdf.size > LIMIT) throw new Error(`PDF «${pdf.name}» بیش از ۱۰ مگابایت است.`);
  // Page range of each part inside the whole submission, so notes like "1 1300 2 1500" can be matched per part.
  const counts = pdfs.map(pdf => pageCounts.get(pdf));
  const totalPages = counts.every((count): count is number => count !== undefined) ? counts.reduce((sum, count) => sum + count, 0) : undefined;
  const ranges = pdfs.map((_, index) => {
    if (!notes || totalPages === undefined) return {};
    const before = counts.slice(0, index).reduce<number>((sum, count) => sum + (count ?? 0), 0);
    return { pageStart: before + 1, pageEnd: before + (counts[index] ?? 0), totalPages };
  });
  let failed = false;
  let finished = done.size;
  status(`در حال پردازش… (${finished.toLocaleString('fa-IR')} از ${pdfs.length.toLocaleString('fa-IR')} بخش تمام شد)`);
  const parts = await mapLimit(pdfs, PARALLEL_PARTS, async (pdf, index) => {
    const earlier = done.get(index);
    if (earlier) return earlier;
    if (failed) return []; // after the first failure, do not start (and pay for) more parts
    try {
      const result = await extract({ name: pdf.name.slice(0, 200), pdf: await encode(pdf), ...(notes ? { notes, ...ranges[index] } : {}) });
      if (result.error) throw new Error(result.error);
      const rows = z.array(parcelSchema).parse(result.rows).map(normalizeParcel);
      done.set(index, rows);
      status(`در حال پردازش… (${(++finished).toLocaleString('fa-IR')} از ${pdfs.length.toLocaleString('fa-IR')} بخش تمام شد)`);
      return rows;
    } catch (error) {
      failed = true;
      throw new Error(`بخش ${index + 1} از ${pdfs.length} (${pdf.name}) ناموفق بود: ${error instanceof Error ? error.message : 'پاسخ دریافت نشد.'} خروجی نهایی ساخته نشد.${done.size ? ` ${done.size.toLocaleString('fa-IR')} بخش کامل‌شده نگه داشته شد؛ با زدن دوباره فقط بقیه ارسال می‌شود.` : ''}`);
    }
  });
  return parts.flat();
}

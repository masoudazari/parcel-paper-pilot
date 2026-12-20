import { z } from 'zod';

export const LIMIT = 10 * 1024 * 1024;
export const SAFE = Math.floor(LIMIT * 0.95);
export const MAX_TEXT_CHARS = 100_000;

export function checkText(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) throw new Error('متن خالی است.');
  if (trimmed.length > MAX_TEXT_CHARS) throw new Error('متن بیش از 100,000 کاراکتر است.');
  return trimmed;
}

export function selectInput(fileCount: number, text: string): 'files' | 'text' {
  const hasText = Boolean(text.trim());
  if (!fileCount && !hasText) throw new Error('فایل یا متن وارد کنید');
  return fileCount ? 'files' : 'text';
}

const prefix = 'data:application/pdf;base64,';
const pdfData = z.string().max(prefix.length + 4 * Math.ceil(LIMIT / 3)).refine(value => {
  if (!value.startsWith(prefix)) return false;
  const encoded = value.slice(prefix.length);
  if (!encoded.length || encoded.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) return false;
  const padding = encoded.endsWith('==') ? 2 : encoded.endsWith('=') ? 1 : 0;
  return encoded.length * 3 / 4 - padding <= LIMIT;
}, 'PDF ارسالی باید حداکثر ۱۰ مگابایت و دارای قالب معتبر باشد.');

// Strict alternatives preserve the existing PDF API and reject ambiguous inputs/prompts.
export const extractionInputSchema = z.union([
  z.object({
    name: z.string().max(200), pdf: pdfData,
    // Free text typed by the user, appended to the end of the prompt; page range tells the model which pages this part holds.
    notes: z.string().transform(checkText).optional(),
    pageStart: z.number().int().positive().optional(), pageEnd: z.number().int().positive().optional(), totalPages: z.number().int().positive().optional(),
  }).strict(),
  z.object({ text: z.string().transform(checkText) }).strict(),
]);
export type ExtractionInput = z.infer<typeof extractionInputSchema>;

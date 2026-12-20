import { z } from 'zod';

export const parcelKeys = ['recipient_name', 'recipient_phone', 'destination_city', 'weight_grams', 'size', 'full_address', 'postal_code'] as const;
export const parcelHeaders = ['اسم گیرنده', 'تلفن گیرنده', 'شهر مقصد', 'وزن (گرم)', 'سایز', 'آدرس کامل', 'کدپستی'];
export const parcelSchema = z.object({
  recipient_name: z.string(), recipient_phone: z.string(), destination_city: z.string(),
  weight_grams: z.string(), size: z.string(), full_address: z.string(), postal_code: z.string(),
});
export type Parcel = z.infer<typeof parcelSchema>;
const extractedSchema = parcelSchema.extend({ province: z.string().default('') });
const withAddressPrefix = (row: z.infer<typeof extractedSchema>): Parcel => {
  const { province, ...parcel } = row;
  const full_address = [province.trim(), parcel.destination_city.trim(), parcel.full_address.trim()].filter(Boolean).join('، ');
  return { ...parcel, full_address };
};
export const normalizeDigits = (text: string) => text.replace(/[۰-۹٠-٩]/g, digit => String('۰۱۲۳۴۵۶۷۸۹'.includes(digit) ? '۰۱۲۳۴۵۶۷۸۹'.indexOf(digit) : '٠١٢٣٤٥٦٧٨٩'.indexOf(digit)));
export const ALLOWED_SIZES = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '20', '40', '401'] as const;
export function normalizeSize(value: string): string {
  const raw = normalizeDigits(value).trim();
  // OCR/Gemini may read a round zero as the letter O in carton sizes 20 and 40.
  const size = raw.replace(/[oO]/g, '0').replace(/[\s،,.-]/g, '');
  return ALLOWED_SIZES.some(allowed => allowed === size) ? size : '';
}
export const normalizeParcel = (row: Parcel): Parcel => ({ ...row, size: normalizeSize(row.size) });

// Each non-empty correction line maps to the next parcel in document order.
// Format: carton size, then weight in grams (for example: "4 1500").
const correctionPattern = /^([0-9]{1,2})\s+([0-9]{1,7})$/;
export function splitParcelCorrectionNotes(notes: string) {
  const correctionLines: string[] = [];
  const promptLines: string[] = [];
  for (const rawLine of notes.split(/\r?\n/)) {
    const line = normalizeDigits(rawLine).trim();
    if (!line) continue;
    if (correctionPattern.test(line)) correctionLines.push(line);
    else promptLines.push(rawLine);
  }
  return { corrections: correctionLines.join('\n'), promptNotes: promptLines.join('\n').trim() };
}
export function applyOrderedParcelCorrections(rows: Parcel[], notes: string): Parcel[] {
  const corrections = notes.split(/\r?\n/).map(line => {
    const match = line.trim().match(correctionPattern);
    if (!match) return null;
    const size = normalizeSize(match[1] ?? '');
    const weight = match[2] ?? '';
    return size && weight ? { size, weight } : null;
  }).filter((value): value is { size: string; weight: string } => value !== null);
  return rows.map((row, index) => {
    const correction = corrections[index];
    return correction ? { ...row, size: correction.size, weight_grams: correction.weight } : row;
  });
}

const parseJson = (text: string): unknown => JSON.parse(text.trim().replace(/^```(?:json)?\s*/, '').replace(/\s*```$/, ''));
export function parseParcels(text: string): Parcel[] {
  const rows = z.array(extractedSchema).parse(parseJson(text));
  return rows
    .map(row => Object.fromEntries([...parcelKeys, 'province' as const].map(key => [key, normalizeDigits(row[key])])) )
    .map(row => extractedSchema.parse(row))
    .map(withAddressPrefix)
    .map(normalizeParcel)
    .filter(row => parcelKeys.some(key => row[key].trim()));
}
export function buildCsv(rows: Parcel[]) {
  const cell = (value: string) => `"${normalizeDigits(value).replace(/"/g, '""')}"`;
  return '\uFEFF' + [parcelHeaders.map(cell).join(','), ...rows.map(normalizeParcel).map(row => parcelKeys.map(key => cell(row[key])).join(','))].join('\r\n');
}

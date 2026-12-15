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
export const ALLOWED_SIZES = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12', '20', '40'] as const;
export function normalizeSize(value: string): string {
  const size = normalizeDigits(value).trim();
  return ALLOWED_SIZES.some(allowed => allowed === size) ? size : '';
}
export const normalizeParcel = (row: Parcel): Parcel => ({ ...row, size: normalizeSize(row.size) });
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
export const numberedParcelSchema = parcelSchema.pick({ recipient_name: true, destination_city: true, weight_grams: true, size: true }).extend({ index: z.number().int().positive().max(Number.MAX_SAFE_INTEGER) }).strict();
export function numberParcels(rows: Parcel[]) {
  return rows.map((row, index) => ({ index: index + 1, recipient_name: row.recipient_name, destination_city: row.destination_city, weight_grams: row.weight_grams, size: normalizeSize(row.size) }));
}
export const supplementSchema = z.object({ index: z.number().int().positive().max(Number.MAX_SAFE_INTEGER), weight_grams: z.string().optional(), size: z.string().optional() }).strict();
export type Supplement = z.infer<typeof supplementSchema>;
export const parseSupplements = (text: string): Supplement[] => z.array(supplementSchema).parse(parseJson(text));
export function mergeSupplements(rows: Parcel[], input: Supplement[], notes: string) {
  const patches = z.array(supplementSchema).parse(input);
  const merged = rows.map(normalizeParcel);
  const outOfRange = new Set<number>();
  const ignored = new Set<number>();
  const tokens = new Set(normalizeDigits(notes).match(/\d+(?:\.\d+)?/g) ?? []);
  const noteValues = new Set(normalizeDigits(notes).split(/[\s،,;؛:]+/).filter(Boolean));
  const counts = new Map<number, number>();
  for (const patch of patches) counts.set(patch.index, (counts.get(patch.index) ?? 0) + 1);
  for (const patch of patches) {
    // The model may interpret flexible notes, but cannot introduce numbers absent from them.
    if (!tokens.has(String(patch.index))) { ignored.add(patch.index); continue; }
    if (patch.index > rows.length) { outOfRange.add(patch.index); continue; }
    const row = merged[patch.index - 1];
    if (!row || counts.get(patch.index) !== 1) { ignored.add(patch.index); continue; }
    const weight = patch.weight_grams === undefined ? undefined : normalizeDigits(patch.weight_grams).trim();
    const size = patch.size === undefined ? undefined : normalizeSize(patch.size);
    if ((weight !== undefined && (!/^\d+(?:\.\d+)?$/.test(weight) || !tokens.has(weight))) ||
      (patch.size !== undefined && !noteValues.has(normalizeDigits(patch.size).trim()) && !tokens.has(normalizeDigits(patch.size).trim()))) {
      ignored.add(patch.index); continue;
    }
    if (weight === undefined && size === undefined) { ignored.add(patch.index); continue; }
    if (weight !== undefined) row.weight_grams = weight;
    if (size !== undefined) { row.size = size; if (!size) ignored.add(patch.index); }
  }
  const warnings: string[] = [];
  const list = (indices: Set<number>) => [...indices].sort((a, b) => a - b).map(index => index.toLocaleString('fa-IR')).join('، ');
  if (outOfRange.size) warnings.push(`شماره‌های خارج از تعداد مرسوله‌ها: ${list(outOfRange)}`);
  if (ignored.size) warnings.push(`یادداشت مبهم یا سایز نامعتبر برای مرسوله‌های ${list(ignored)} نادیده گرفته شد.`);
  if (!patches.length) warnings.push('یادداشت‌ها شماره و مقدار روشن و قابل‌استفاده‌ای نداشتند؛ تغییری اعمال نشد.');
  return { rows: merged, warnings };
}
export function buildCsv(rows: Parcel[]) {
  const cell = (value: string) => `"${normalizeDigits(value).replace(/"/g, '""')}"`;
  return '\uFEFF' + [parcelHeaders.map(cell).join(','), ...rows.map(normalizeParcel).map(row => parcelKeys.map(key => cell(row[key])).join(','))].join('\r\n');
}
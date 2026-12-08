import { z } from 'zod';

export const parcelKeys = ['recipient_name', 'recipient_phone', 'destination_city', 'weight_grams', 'size', 'full_address', 'postal_code'] as const;
export const parcelHeaders = ['اسم گیرنده', 'تلفن گیرنده', 'شهر مقصد', 'وزن (گرم)', 'سایز', 'آدرس کامل', 'کدپستی'];
export const parcelSchema = z.object({
  recipient_name: z.string(), recipient_phone: z.string(), destination_city: z.string(),
  weight_grams: z.string(), size: z.string(), full_address: z.string(), postal_code: z.string(),
});
export type Parcel = z.infer<typeof parcelSchema>;
export const normalizeDigits = (text: string) => text.replace(/[۰-۹٠-٩]/g, digit => String('۰۱۲۳۴۵۶۷۸۹'.includes(digit) ? '۰۱۲۳۴۵۶۷۸۹'.indexOf(digit) : '٠١٢٣٤٥٦٧٨٩'.indexOf(digit)));
export function parseParcels(text: string): Parcel[] {
  const clean = text.trim().replace(/^```(?:json)?\s*/, '').replace(/\s*```$/, '');
  const rows = z.array(parcelSchema).parse(JSON.parse(clean));
  return rows.map(row => Object.fromEntries(parcelKeys.map(key => [key, normalizeDigits(row[key])]))).map(row => parcelSchema.parse(row));
}
export function buildCsv(rows: Parcel[]) {
  const cell = (value: string) => `"${normalizeDigits(value).replace(/"/g, '""')}"`;
  return '\uFEFF' + [parcelHeaders.map(cell).join(','), ...rows.map(row => parcelKeys.map(key => cell(row[key])).join(','))].join('\r\n');
}
export function imageBatches<T>(images: T[]): T[][] {
  const batches: T[][] = [];
  for (let index = 0; index < images.length; index += 25) batches.push(images.slice(index, index + 25));
  return batches;
}
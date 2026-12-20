import { describe, expect, it } from 'vitest';
import { ALLOWED_SIZES, buildCsv, normalizeDigits, parseParcels } from '../lib/parcels';

describe('Parcel export rules', () => {
  it('puts province and city in front of the address once and keeps seven export fields', () => {
    const [row] = parseParcels(JSON.stringify([{ recipient_name: 'x', recipient_phone: '', destination_city: 'شیراز', province: 'فارس', weight_grams: '', size: '5', full_address: 'خیابان ۱', postal_code: '' }]));
    expect(row?.full_address).toBe('فارس، شیراز، خیابان 1');
    expect(row && 'province' in row).toBe(false);
    if (!row) throw new Error('Missing parcel');
    expect(buildCsv([row])).toContain('"فارس، شیراز، خیابان 1"');
    expect(Object.keys(row)).toHaveLength(7);
  });
  it('works when province is missing', () => {
    const [row] = parseParcels(JSON.stringify([{ recipient_name: 'x', recipient_phone: '', destination_city: 'تهران', weight_grams: '', size: '', full_address: 'a', postal_code: '' }]));
    expect(row?.full_address).toBe('تهران، a');
  });
  const row = { recipient_name: 'علی', recipient_phone: '09123456789', destination_city: 'تهران', weight_grams: '500', size: '5', full_address: '', postal_code: '0123456789' };
  it.each(['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12', '20', '40'])('allows carton size %s', size => {
    expect(ALLOWED_SIZES).toContain(size);
    expect(parseParcels(JSON.stringify([{ ...row, size }]))[0]?.size).toBe(size);
  });
  it.each(['13', '34', '0', '100', '5.5', 'abc'])('clears invalid carton size %s in extraction and CSV', size => {
    expect(parseParcels(JSON.stringify([{ ...row, size }]))[0]?.size).toBe('');
    expect(buildCsv([{ ...row, size }]).split('\r\n')[1]?.split(',')[4]).toBe('""');
  });
  it('normalizes and trims valid Persian and Arabic carton sizes', () => {
    expect(parseParcels(JSON.stringify([{ ...row, size: ' ۲۰ ' }, { ...row, size: '٤٠' }])).map(r => r.size)).toEqual(['20', '40']);
  });
  it('converts Persian and Arabic digits to English', () => expect(normalizeDigits('۰۹۱۲٣٤٥٦٧٨٩')).toBe('09123456789'));
  it('preserves phone and postal code leading zeros', () => {
    const rows = parseParcels(JSON.stringify([{ recipient_name: 'علی', recipient_phone: '۰۹۱۲۳۴۵۶۷۸۹', destination_city: 'تهران', weight_grams: '۵۰۰', size: '', full_address: '', postal_code: '۰۱۲۳۴۵۶۷۸۹' }]));
    expect(rows[0]?.recipient_phone).toBe('09123456789');
    expect(rows[0]?.postal_code).toBe('0123456789');
    expect(buildCsv(rows)).toContain('"500"');
  });
  it('omits completely empty extracted rows', () => {
    expect(parseParcels(JSON.stringify([{ recipient_name: '', recipient_phone: '', destination_city: '', weight_grams: '', size: '', full_address: '', postal_code: '' }]))).toEqual([]);
  });
  it('exports exactly the seven requested fields and escapes addresses', () => {
    const row = { recipient_name: 'علی', recipient_phone: '09123456789', destination_city: 'تهران', weight_grams: '500', size: '', full_address: 'پلاک "۱۲", واحد ۲', postal_code: '0123456789' };
    const csv = buildCsv([row]);
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(csv).toContain('"پلاک ""12"", واحد 2"');
    expect(csv.split('\r\n')).toHaveLength(2);
  });
});

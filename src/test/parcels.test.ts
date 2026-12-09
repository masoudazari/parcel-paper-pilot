import { describe, expect, it } from 'vitest';
import { buildCsv, normalizeDigits, parseParcels } from '../lib/parcels';

describe('Parcel export rules', () => {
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
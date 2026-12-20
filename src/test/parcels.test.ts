import { describe, expect, it } from 'vitest';
import { ALLOWED_SIZES, applyOrderedParcelCorrections, buildCsv, normalizeDigits, parseParcels, splitParcelCorrectionNotes } from '../lib/parcels';

describe('Ordered parcel corrections', () => {
  const makeRow = (weight: string, size: string) => ({
    recipient_name: 'گیرنده', recipient_phone: '', destination_city: 'تهران',
    weight_grams: weight, size, full_address: '', postal_code: '',
  });
  it('overrides only the first parcel when the first correction line is supplied', () => {
    const rows = [makeRow('1500', '1'), makeRow('800', '2'), makeRow('900', '3')];
    const split = splitParcelCorrectionNotes('4 1500');
    expect(split).toEqual({ corrections: '4 1500', promptNotes: '' });
    expect(applyOrderedParcelCorrections(rows, split.corrections)).toEqual([
      makeRow('1500', '4'), makeRow('800', '2'), makeRow('900', '3'),
    ]);
  });
  it('applies multiple correction lines to parcels in order and keeps other notes for Gemini', () => {
    const rows = [makeRow('100', '1'), makeRow('200', '2'), makeRow('300', '3')];
    const split = splitParcelCorrectionNotes('4 1500\nلطفاً نام گیرنده را دقیق بررسی کن\n5 2200');
    expect(split.corrections).toBe('4 1500\n5 2200');
    expect(split.promptNotes).toBe('لطفاً نام گیرنده را دقیق بررسی کن');
    expect(applyOrderedParcelCorrections(rows, split.corrections).map(row => [row.size, row.weight_grams]))
      .toEqual([['4', '1500'], ['5', '2200'], ['3', '300']]);
  });
  it('normalizes Persian digits in ordered corrections', () => {
    const split = splitParcelCorrectionNotes('۴ ۱۵۰۰');
    expect(split.corrections).toBe('4 1500');
    expect(applyOrderedParcelCorrections([makeRow('1', '1')], split.corrections)[0])
      .toMatchObject({ size: '4', weight_grams: '1500' });
  });
});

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
  it.each(['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '20', '40', '401'])('allows carton size %s', size => {
    expect(ALLOWED_SIZES).toContain(size);
    expect(parseParcels(JSON.stringify([{ ...row, size }]))[0]?.size).toBe(size);
  });
  it.each(['11', '12', '13', '34', '0', '100', '5.5', 'abc'])('clears invalid carton size %s in extraction and CSV', size => {
    expect(parseParcels(JSON.stringify([{ ...row, size }]))[0]?.size).toBe('');
    expect(buildCsv([{ ...row, size }]).split('\r\n')[1]?.split(',')[4]).toBe('""');
  });
  it('normalizes and trims valid Persian and Arabic carton sizes', () => {
    expect(parseParcels(JSON.stringify([{ ...row, size: ' ۲۰ ' }, { ...row, size: '٤٠' }, { ...row, size: '۴۰۱' }])).map(r => r.size)).toEqual(['20', '40', '401']);
  });
  it('normalizes OCR letter O in sizes 20 and 40', () => {
    expect(parseParcels(JSON.stringify([{ ...row, size: '2O' }, { ...row, size: '4O' }])).map(r => r.size)).toEqual(['20', '40']);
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

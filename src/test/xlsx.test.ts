import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { buildXlsxBytes } from '../lib/xlsx';
import type { Parcel } from '../lib/parcels';

const base: Parcel = { recipient_name: 'A & B', recipient_phone: '09123456789', destination_city: 'تهران', weight_grams: '1300', size: '', full_address: '', postal_code: '0123456789' };
const sheet = (rows: Parcel[]) => strFromU8(unzipSync(buildXlsxBytes(rows))['xl/worksheets/sheet1.xml']!);

describe('buildXlsxBytes', () => {
  it('colors empty and invalid sizes, not valid ones', () => {
    const xml = sheet([base, { ...base, size: '34' }, { ...base, size: '5' }]);
    expect(xml).toContain('<c r="E2" s="2"/>');
    expect(xml).toContain('<c r="E3" s="2"/>');
    expect(xml).not.toContain('<c r="E4" s="2"');
    expect(xml).toContain('<c r="E4" t="inlineStr" s="0">');
  });
  it('escapes XML, keeps leading zeros as text and weight as a number', () => {
    const xml = sheet([base]);
    expect(xml).toContain('A &amp; B');
    expect(xml).toContain('>0123456789<');
    expect(xml).toContain('<c r="D2"><v>1300</v></c>');
  });
  it('contains the required package parts', () => {
    expect(Object.keys(unzipSync(buildXlsxBytes([base]))).sort()).toEqual(['[Content_Types].xml', '_rels/.rels', 'xl/_rels/workbook.xml.rels', 'xl/styles.xml', 'xl/workbook.xml', 'xl/worksheets/sheet1.xml']);
  });
});

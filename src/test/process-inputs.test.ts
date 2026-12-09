import { describe, expect, it, vi } from 'vitest';
import { processPdfs } from '../lib/process-inputs';
import { buildCsv, parseParcels, type Parcel } from '../lib/parcels';
const row = (name: string): Parcel => ({ recipient_name: name, recipient_phone: '09123456789', destination_city: 'تهران', weight_grams: '500', size: '', full_address: 'خیابان، پلاک "12"\nطبقه 2', postal_code: '0123456789' });
const files = ['first', 'second', 'third'].map(name => new File(['PDF'], `${name}.pdf`, { type: 'application/pdf' }));
describe('Sequential extraction and final CSV', () => {
  it('sends three parts one at a time and reports their actual order', async () => {
    let active = 0;
    let maxActive = 0;
    const names: string[] = [];
    const status = vi.fn();
    const result = await processPdfs(files, async input => {
      active++;
      maxActive = Math.max(maxActive, active);
      if (!('name' in input)) throw new Error('expected PDF');
      names.push(input.name);
      await new Promise(resolve => setTimeout(resolve, 5));
      active--;
      return { rows: [row(input.name)], error: null };
    }, async () => 'encoded', status);
    expect(maxActive).toBe(1);
    expect(names).toEqual(['first.pdf', 'second.pdf', 'third.pdf']);
    expect(result.map(item => item.recipient_name)).toEqual(names);
    expect(status.mock.calls.map(call => call[0])).toEqual(['در حال پردازش… (1 از 3)', 'در حال پردازش… (2 از 3)', 'در حال پردازش… (3 از 3)']);
  });
  it('produces one BOM/header and all ordered rows with CSV quoting intact', async () => {
    const result = await processPdfs(files, async input => ({ rows: [row('name' in input ? input.name : '')], error: null }), async () => '', () => {});
    const csv = buildCsv(result);
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(csv.match(/اسم گیرنده/g)).toHaveLength(1);
    expect(csv.indexOf('first.pdf')).toBeLessThan(csv.indexOf('second.pdf'));
    expect(csv.indexOf('second.pdf')).toBeLessThan(csv.indexOf('third.pdf'));
    expect(csv).toContain('"خیابان، پلاک ""12""\nطبقه 2"');
    expect(result).toHaveLength(3);
  });
  it('stops at a failed part and returns no partial success', async () => {
    const extract = vi.fn().mockResolvedValueOnce({ rows: [row('one')], error: null }).mockResolvedValueOnce({ rows: [], error: 'Gemini failed' });
    await expect(processPdfs(files, extract, async () => '', () => {})).rejects.toThrow('بخش 2 از 3 (second.pdf)');
    expect(extract).toHaveBeenCalledTimes(2);
  });
  it('checks every size before sending even the first part', async () => {
    const large = new File(['x'], 'large.pdf', { type: 'application/pdf' });
    Object.defineProperty(large, 'size', { value: 10 * 1024 * 1024 + 1 });
    const extract = vi.fn();
    await expect(processPdfs([files[0] ?? large, large], extract, async () => '', () => {})).rejects.toThrow('۱۰ مگابایت');
    expect(extract).not.toHaveBeenCalled();
  });
  it('rejects malformed output instead of silently losing fields', () => {
    expect(() => parseParcels('[{"recipient_name":"one"}]')).toThrow();
  });
});

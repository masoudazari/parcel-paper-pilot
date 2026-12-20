import { describe, expect, it, vi } from 'vitest';
import { processPdfs } from '../lib/process-inputs';
import { buildCsv, parseParcels, type Parcel } from '../lib/parcels';
import { pageCounts } from '../lib/page-counts';
const row = (name: string): Parcel => ({ recipient_name: name, recipient_phone: '09123456789', destination_city: 'تهران', weight_grams: '500', size: '', full_address: 'خیابان، پلاک "12"\nطبقه 2', postal_code: '0123456789' });
const files = ['first', 'second', 'third'].map(name => new File(['PDF'], `${name}.pdf`, { type: 'application/pdf' }));
describe('Parallel extraction and final CSV', () => {
  it('sends at most two parts at once and keeps the original part order', async () => {
    let active = 0;
    let maxActive = 0;
    const delays: Record<string, number> = { 'first.pdf': 30, 'second.pdf': 5, 'third.pdf': 1 };
    const status = vi.fn();
    const result = await processPdfs(files, async input => {
      active++;
      maxActive = Math.max(maxActive, active);
      if (!('name' in input)) throw new Error('expected PDF');
      await new Promise(resolve => setTimeout(resolve, delays[input.name] ?? 1));
      active--;
      return { rows: [row(input.name)], error: null };
    }, async () => 'encoded', status);
    expect(maxActive).toBe(2);
    // second.pdf and third.pdf finish before first.pdf, yet rows stay in selection order
    expect(result.map(item => item.recipient_name)).toEqual(['first.pdf', 'second.pdf', 'third.pdf']);
    expect(status.mock.calls.at(-1)?.[0]).toContain('۳ از ۳');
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
  it('fails with the part number and starts no new part after a failure', async () => {
    const many = ['a', 'b', 'c', 'd', 'e'].map(name => new File(['PDF'], `${name}.pdf`, { type: 'application/pdf' }));
    const started: string[] = [];
    const extract = vi.fn(async (input: { name?: string }) => {
      started.push(input.name ?? '');
      await new Promise(resolve => setTimeout(resolve, 5));
      return input.name === 'b.pdf' ? { rows: [], error: 'Gemini failed' } : { rows: [row(input.name ?? '')], error: null };
    });
    await expect(processPdfs(many, extract as never, async () => '', () => {})).rejects.toThrow('بخش 2 از 5 (b.pdf)');
    expect(started).not.toContain('e.pdf');
  });
  it('sends notes with each part and its page range inside the whole submission', async () => {
    const parts = [3, 2, 4].map((count, index) => { const file = new File(['PDF'], `p${index}.pdf`, { type: 'application/pdf' }); pageCounts.set(file, count); return file; });
    const extract = vi.fn(async () => ({ rows: [], error: null }));
    await processPdfs(parts, extract as never, async () => '', () => {}, '1 1300');
    const sent = extract.mock.calls.map(call => (call as unknown[])[0]).sort((a, b) => (a as { name: string }).name.localeCompare((b as { name: string }).name));
    expect(sent).toMatchObject([
      { name: 'p0.pdf', notes: '1 1300', pageStart: 1, pageEnd: 3, totalPages: 9 },
      { name: 'p1.pdf', notes: '1 1300', pageStart: 4, pageEnd: 5, totalPages: 9 },
      { name: 'p2.pdf', notes: '1 1300', pageStart: 6, pageEnd: 9, totalPages: 9 },
    ]);
  });
  it('sends no notes or ranges when there is no text', async () => {
    const extract = vi.fn(async () => ({ rows: [], error: null }));
    await processPdfs([files[0] as File], extract as never, async () => '', () => {});
    expect(Object.keys((extract.mock.calls[0] as unknown[])[0] as object).sort()).toEqual(['name', 'pdf']);
  });
  it('keeps finished parts and sends only the rest on the next attempt', async () => {
    const five = ['a', 'b', 'c', 'd', 'e'].map(name => new File(['PDF'], `${name}.pdf`, { type: 'application/pdf' }));
    const done = new Map<number, Parcel[]>();
    let failC = true;
    const sent: string[] = [];
    const extract = vi.fn(async (input: { name?: string }) => {
      const name = input.name ?? '';
      sent.push(name);
      await new Promise(resolve => setTimeout(resolve, name === 'c.pdf' ? 20 : 2));
      return name === 'c.pdf' && failC ? { rows: [], error: 'Gemini failed' } : { rows: [row(name)], error: null };
    });
    await expect(processPdfs(five, extract as never, async () => '', () => {}, undefined, done)).rejects.toThrow(/نگه داشته شد/);
    expect(done.size).toBeGreaterThanOrEqual(2); // a and b finished before c failed
    const names = five.map(file => file.name);
    const kept = names.filter((_, index) => done.has(index));
    sent.length = 0; failC = false;
    const result = await processPdfs(five, extract as never, async () => '', () => {}, undefined, done);
    expect(result.map(item => item.recipient_name)).toEqual(names);
    for (const name of kept) expect(sent).not.toContain(name); // finished parts are not sent again
    expect(sent).toContain('c.pdf');
    expect(done.size).toBe(5);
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

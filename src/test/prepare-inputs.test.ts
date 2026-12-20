// @vitest-environment node
import { PDFDocument, PDFName, PDFRawStream } from 'pdf-lib';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { preparePdfs } from '../lib/prepare-inputs';
import { pageCounts } from '../lib/page-counts';
import { LIMIT, SAFE, checkText, selectInput, extractionInputSchema } from '../lib/input-contract';

async function fixture(pages: number, bytesPerPage = 0) {
  const doc = await PDFDocument.create();
  for (let index = 0; index < pages; index++) {
    const page = doc.addPage([600 + index, 800]);
    if (bytesPerPage) {
      const bytes = new Uint8Array(bytesPerPage).fill(32);
      bytes[0] = 37;
      bytes[bytes.length - 1] = 10;
      const stream = PDFRawStream.of(doc.context.obj({}), bytes);
      page.node.set(PDFName.of('Contents'), doc.context.register(stream));
    }
  }
  return new File([new Uint8Array(await doc.save()).buffer], 'ordered.pdf', { type: 'application/pdf' });
}
async function pageOrder(files: File[]) {
  const widths: number[] = [];
  for (const file of files) {
    expect(file.size).toBeLessThanOrEqual(LIMIT);
    const doc = await PDFDocument.load(await file.arrayBuffer());
    widths.push(...doc.getPages().map(page => page.getWidth()));
  }
  return widths;
}
afterEach(() => vi.unstubAllGlobals());
describe('PDF preparation limits and order', () => {
  it('leaves a PDF below 10 MiB unchanged', async () => {
    const file = await fixture(3);
    const result = await preparePdfs([file], () => {});
    expect(result).toEqual([file]);
    expect(result[0]).toBe(file);
  });
  it('splits a real 35 MiB multipage PDF by serialized size without losing page order', async () => {
    const file = await fixture(35, 1024 * 1024);
    expect(file.size).toBeGreaterThan(35 * 1024 * 1024);
    const files = await preparePdfs([file], () => {});
    expect(files.length).toBeGreaterThan(1);
    expect(files.every(part => part.size <= SAFE)).toBe(true);
    expect(await pageOrder(files)).toEqual(Array.from({ length: 35 }, (_, i) => 600 + i));
  }, 60_000);
  it('splits a valid PDF larger than 70 MiB without an overall cap', async () => {
    const file = await fixture(75, 1024 * 1024);
    expect(file.size).toBeGreaterThan(75 * 1024 * 1024);
    const parts = await preparePdfs([file], () => {});
    expect(await pageOrder(parts)).toEqual(Array.from({ length: 75 }, (_, i) => 600 + i));
  }, 60_000);
  it('reports the source name and page for a single page above 10 MiB', async () => {
    const file = await fixture(1, LIMIT + 1024);
    await expect(preparePdfs([file], () => {})).rejects.toThrow('صفحهٔ 1 از «ordered.pdf»');
  });
  it('rejects corrupt PDFs rather than bypassing validation for small files', async () => {
    await expect(preparePdfs([new File(['not PDF'], 'broken.pdf', { type: 'application/pdf' })], () => {})).rejects.toThrow('خراب یا رمزگذاری‌شده');
  });
  it('packs 60 precompressed JPEGs below 10 MiB in order', async () => {
    const jpeg = Uint8Array.from(Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAAeABQDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwD3+iiigAooooAKKKKACiiigD//2Q==', 'base64'));
    vi.stubGlobal('createImageBitmap', vi.fn(async (file: File) => ({ width: 600 + Number(file.name.split('.')[0]), height: 800, close() {} })));
    const files = Array.from({ length: 60 }, (_, i) => new File([jpeg], `${i}.jpg`, { type: 'image/jpeg' }));
    const parts = await preparePdfs(files, () => {});
    expect(await pageOrder(parts)).toEqual(Array.from({ length: 60 }, (_, i) => 600 + i));
  });
  it('keeps multiple PDF inputs in their original order', async () => {
    const first = await fixture(1);
    const second = await fixture(2);
    expect(await pageOrder(await preparePdfs([first, second], () => {}))).toEqual([600, 600, 601]);
  });
});
describe('Input selection and server contract', () => {
  it('requires a file or text', () => expect(() => selectInput(0, '  ')).toThrow('فایل یا متن وارد کنید'));
  it('processes files when notes are also present', () => expect(selectInput(5, '1 1300 2 1500')).toBe('files'));
  it('processes text alone', () => expect(selectInput(0, 'text')).toBe('text'));
  it('accepts exactly 100,000 text characters and rejects one more', () => {
    expect(checkText('x'.repeat(100_000))).toHaveLength(100_000);
    expect(() => checkText('x'.repeat(100_001))).toThrow('100,000');
  });
  it('trims text and rejects empty text', () => {
    expect(checkText('  recipient  ')).toBe('recipient');
    expect(() => checkText('  ')).toThrow('خالی');
  });
  it('validates text again on the server and forbids a client prompt', () => {
    expect(extractionInputSchema.parse({ text: ' hello ' })).toEqual({ text: 'hello' });
    expect(() => extractionInputSchema.parse({ text: 'x'.repeat(100_001) })).toThrow();
    expect(extractionInputSchema.safeParse({ text: 'hello', prompt: 'replace system' }).success).toBe(false);
    expect(extractionInputSchema.safeParse({ name: 'x.pdf', pdf: 'data:application/pdf;base64,JVBERi0=', text: 'hello' }).success).toBe(false);
  });
  it('validates the decoded PDF byte limit on the server', () => {
    const valid = 'data:application/pdf;base64,' + Buffer.alloc(10 * 1024 * 1024).toString('base64');
    expect(extractionInputSchema.safeParse({ name: 'x.pdf', pdf: valid }).success).toBe(true);
    const invalid = 'data:application/pdf;base64,' + Buffer.alloc(10 * 1024 * 1024 + 1).toString('base64');
    expect(extractionInputSchema.safeParse({ name: 'x.pdf', pdf: invalid }).success).toBe(false);
    expect(extractionInputSchema.safeParse({ name: 'x.pdf', pdf: 'data:application/pdf;base64,@@@@' }).success).toBe(false);
  });
  it('records the page count of every prepared part', async () => {
    const doc = await PDFDocument.create();
    doc.addPage([600, 800]); doc.addPage([601, 800]); doc.addPage([602, 800]);
    const file = new File([new Uint8Array(await doc.save())], 'three.pdf', { type: 'application/pdf' });
    const parts = await preparePdfs([file], () => {});
    expect(parts).toHaveLength(1);
    expect(pageCounts.get(parts[0] as File)).toBe(3);
  });
});

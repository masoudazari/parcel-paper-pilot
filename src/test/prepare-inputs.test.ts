// @vitest-environment node
import { PDFDocument, PDFName, PDFRawStream } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { preparePdfs } from '../lib/prepare-inputs';
import { LIMIT, SAFE, MAX_PDF_INPUT, checkText, selectInput, extractionInputSchema } from '../lib/input-contract';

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
  it('prepares a valid PDF near the 70 MiB input ceiling', async () => {
    const file = await fixture(69, 1024 * 1024);
    expect(file.size).toBeGreaterThan(69 * 1024 * 1024);
    expect(file.size).toBeLessThan(MAX_PDF_INPUT);
    const parts = await preparePdfs([file], () => {});
    expect(await pageOrder(parts)).toEqual(Array.from({ length: 69 }, (_, i) => 600 + i));
  }, 60_000);
  it('rejects an input above 70 MiB before opening it', async () => {
    const file = new File(['invalid'], 'too-big.pdf', { type: 'application/pdf' });
    Object.defineProperty(file, 'size', { value: 70 * 1024 * 1024 + 1 });
    await expect(preparePdfs([file], () => {})).rejects.toThrow('۷۰ مگابایت');
  });
  it('reports the source name and page for a single page above 10 MiB', async () => {
    const file = await fixture(1, LIMIT + 1024);
    await expect(preparePdfs([file], () => {})).rejects.toThrow('صفحهٔ 1 از «ordered.pdf»');
  });
  it('rejects corrupt PDFs rather than bypassing validation for small files', async () => {
    await expect(preparePdfs([new File(['not PDF'], 'broken.pdf', { type: 'application/pdf' })], () => {})).rejects.toThrow('خراب یا رمزگذاری‌شده');
  });
  it('rejects more than 50 images before decoding', async () => {
    const files = Array.from({ length: 51 }, (_, i) => new File(['x'], `${i}.jpg`, { type: 'image/jpeg' }));
    await expect(preparePdfs(files, () => {})).rejects.toThrow('۵۰ عکس');
  });
  it('keeps multiple PDF inputs in their original order', async () => {
    const first = await fixture(1);
    const second = await fixture(2);
    expect(await pageOrder(await preparePdfs([first, second], () => {}))).toEqual([600, 600, 601]);
  });
});
describe('Input selection and server contract', () => {
  it('requires a file or text', () => expect(() => selectInput(0, '  ')).toThrow('فایل یا متن وارد کنید'));
  it('does not guess when both methods are filled', () => expect(() => selectInput(1, 'text')).toThrow('یکی'));
  it('respects explicit selection without discarding either input', () => {
    expect(selectInput(1, 'text', 'text')).toBe('text');
    expect(selectInput(1, 'text', 'files')).toBe('files');
  });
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
});

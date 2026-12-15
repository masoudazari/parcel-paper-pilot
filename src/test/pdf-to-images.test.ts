// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const { getDocument, destroy, cleanup, render } = vi.hoisted(() => ({ getDocument: vi.fn(), destroy: vi.fn(), cleanup: vi.fn(), render: vi.fn() }));
vi.mock('pdfjs-dist/legacy/build/pdf.mjs', () => ({ GlobalWorkerOptions: {}, getDocument }));
vi.mock('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url', () => ({ default: '/worker.mjs' }));
import { pdfToJpegs, needsRasterizing } from '../lib/pdf-to-images';
import { prepareItem } from '../lib/compress-client';
import { LIMIT } from '../lib/input-contract';
beforeEach(() => {
  vi.resetAllMocks();
  destroy.mockResolvedValue(undefined);
  render.mockReturnValue({ promise: Promise.resolve() });
  getDocument.mockReturnValue({ destroy, promise: Promise.resolve({ numPages: 3, getPage: async () => ({ getViewport: ({ scale }: { scale: number }) => ({ width: 600 * scale, height: 800 * scale }), render, cleanup }) }) });
  vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => ({ fillRect() {} }), toBlob: (callback: (blob: Blob) => void) => callback(new Blob(['jpeg'], { type: 'image/jpeg' })) }) });
});
afterEach(() => vi.unstubAllGlobals());
describe('large PDF rasterization', () => {
  it('renders three pages in order with progress ending at 100', async () => {
    const progress = vi.fn();
    const pages = await pdfToJpegs(new File(['pdf'], 'x.pdf', { type: 'application/pdf' }), { preserveDetails: false, onProgress: progress });
    expect(pages.map(page => page.name)).toEqual(['x-p1.jpg', 'x-p2.jpg', 'x-p3.jpg']);
    expect(pages.map(page => page.type)).toEqual(Array(3).fill('image/jpeg'));
    expect(progress.mock.calls.map(([value]) => value)).toEqual([33, 67, 100]);
    expect(cleanup).toHaveBeenCalledTimes(3);
    expect(destroy).toHaveBeenCalledOnce();
  });
  it('leaves a 2 MiB PDF untouched', async () => {
    const file = new File([new Uint8Array(2 * 1024 * 1024)], 'small.pdf', { type: 'application/pdf' });
    expect(await prepareItem(file, { preserveDetails: false })).toEqual([file]);
    expect(getDocument).not.toHaveBeenCalled();
  });
  it('rasterizes only PDFs above exactly 10 MiB', () => {
    expect(needsRasterizing(new File([new Uint8Array(LIMIT)], 'x.pdf', { type: 'application/pdf' }))).toBe(false);
    expect(needsRasterizing(new File([new Uint8Array(LIMIT + 1)], 'x.pdf', { type: 'application/pdf' }))).toBe(true);
  });
  it('falls back to original splitting input when pdf.js fails', async () => {
    getDocument.mockReturnValue({ destroy, promise: Promise.reject(new Error('bad PDF')) });
    const file = new File([new Uint8Array(LIMIT + 1)], 'large.pdf', { type: 'application/pdf' });
    expect(await prepareItem(file, { preserveDetails: false })).toEqual([file]);
    expect(destroy).toHaveBeenCalledOnce();
  });
  it('does not fall back after cancellation', async () => {
    const controller = new AbortController(); controller.abort();
    const file = new File([new Uint8Array(LIMIT + 1)], 'large.pdf', { type: 'application/pdf' });
    await expect(prepareItem(file, { preserveDetails: false, signal: controller.signal })).rejects.toThrow();
    expect(getDocument).not.toHaveBeenCalled();
  });
});
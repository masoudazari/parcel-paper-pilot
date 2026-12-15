import { LIMIT } from './input-contract';
import type { PrepareOptions } from './compress-client';

const toBlob = (canvas: HTMLCanvasElement, quality: number) => new Promise<Blob>((resolve, reject) =>
  canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('تبدیل صفحه به عکس ناموفق بود.')), 'image/jpeg', quality));

export async function pdfToJpegs(file: File, { preserveDetails, signal, onProgress }: PrepareOptions): Promise<File[]> {
  signal?.throwIfAborted();
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const worker = (await import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url')).default;
  pdfjs.GlobalWorkerOptions.workerSrc = worker;
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
  const abort = () => { void task.destroy(); };
  signal?.addEventListener('abort', abort, { once: true });
  const side = preserveDetails ? 3000 : 1600;
  const ceiling = preserveDetails ? 1.8 * 1024 * 1024 : 500 * 1024;
  const base = file.name.replace(/\.pdf$/i, '');
  const pages: File[] = [];
  try {
    let doc;
    try { doc = await task.promise; }
    catch { signal?.throwIfAborted(); throw new Error(`PDF «${file.name}» خراب یا رمزگذاری‌شده است؛ نسخهٔ سالم و بدون رمز انتخاب کنید.`); }
    for (let number = 1; number <= doc.numPages; number++) {
      signal?.throwIfAborted();
      const page = await doc.getPage(number);
      const canvas = document.createElement('canvas');
      try {
        const unit = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({ scale: Math.min(4, side / Math.max(unit.width, unit.height)) });
        canvas.width = Math.max(1, Math.round(viewport.width));
        canvas.height = Math.max(1, Math.round(viewport.height));
        const context = canvas.getContext('2d');
        if (!context) throw new Error('تبدیل PDF در این مرورگر پشتیبانی نمی‌شود.');
        context.fillStyle = 'white';
        context.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvasContext: context, viewport }).promise;
        let blob = await toBlob(canvas, preserveDetails ? 0.85 : 0.75);
        if (blob.size > ceiling) blob = await toBlob(canvas, 0.6);
        signal?.throwIfAborted();
        pages.push(new File([blob], `${base}-p${number}.jpg`, { type: 'image/jpeg' }));
        onProgress?.(Math.round(number / doc.numPages * 100));
      } finally {
        canvas.width = canvas.height = 0;
        page.cleanup();
      }
    }
  } finally {
    signal?.removeEventListener('abort', abort);
    await task.destroy();
  }
  return pages;
}

export const needsRasterizing = (file: File) => file.type === 'application/pdf' && file.size > LIMIT;
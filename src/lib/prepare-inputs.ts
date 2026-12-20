import { PDFDocument } from 'pdf-lib';
import { LIMIT, SAFE } from './input-contract';
import { pageCounts } from './page-counts';
export { LIMIT, SAFE, MAX_TEXT_CHARS, checkText } from './input-contract';

type Status = (message: string) => void;
type CompressedImage = { bytes: Uint8Array; width: number; height: number };

function pdfFile(bytes: Uint8Array, name: string, pages: number) {
  const file = new File([new Uint8Array(bytes).buffer], name, { type: 'application/pdf' });
  pageCounts.set(file, pages);
  return file;
}

async function readJpeg(file: File): Promise<CompressedImage> {
  if (file.type !== 'image/jpeg') throw new Error(`عکس «${file.name}» باید JPEG فشرده‌شده باشد.`);
  const bitmap = await createImageBitmap(file);
  try { return { bytes: new Uint8Array(await file.arrayBuffer()), width: bitmap.width, height: bitmap.height }; }
  finally { bitmap.close(); }
}

async function addImage(doc: PDFDocument, image: CompressedImage) {
  const embedded = await doc.embedJpg(image.bytes);
  doc.addPage([image.width, image.height]).drawImage(embedded, { x: 0, y: 0, width: image.width, height: image.height });
}

const PAGE_OVERHEAD = 4 * 1024;
async function prepareImages(images: File[], status: Status, namePrefix: string): Promise<File[]> {
  const result: File[] = [];
  let group: CompressedImage[] = [];
  let size = 0;
  const flush = async () => {
    if (!group.length) return;
    const doc = await PDFDocument.create();
    for (const image of group) await addImage(doc, image);
    const bytes = await doc.save();
    if (bytes.byteLength > LIMIT) throw new Error('یکی از PDFهای ساخته‌شده بیش از ۱۰ مگابایت شد؛ «حفظ جزئیات» را خاموش کنید.');
    result.push(pdfFile(bytes, `${namePrefix}-${result.length + 1}.pdf`, group.length));
    group = []; size = 0;
  };
  for (const [index, file] of images.entries()) {
    status(`در حال چیدن عکس ${index + 1} از ${images.length} در PDF…`);
    const image = await readJpeg(file);
    const cost = image.bytes.byteLength + PAGE_OVERHEAD;
    if (cost > LIMIT) throw new Error(`عکس «${file.name}» به‌تنهایی بیش از ۱۰ مگابایت است.`);
    if (group.length && size + cost > SAFE) await flush();
    group.push(image); size += cost;
  }
  await flush();
  return result;
}

async function splitPdf(file: File, status: Status): Promise<File[]> {
  let source: PDFDocument;
  try { source = await PDFDocument.load(await file.arrayBuffer()); }
  catch { throw new Error(`PDF «${file.name}» خراب یا رمزگذاری‌شده است؛ نسخهٔ سالم و بدون رمز انتخاب کنید.`); }
  const total = source.getPageCount();
  if (!total) throw new Error(`PDF «${file.name}» صفحه‌ای ندارد.`);
  if (file.size <= LIMIT) { pageCounts.set(file, total); return [file]; }
  const result: File[] = [];
  const base = file.name.replace(/\.pdf$/i, '');
  let start = 0;
  let guess = Math.max(1, Math.floor(total * SAFE * 0.85 / file.size));
  while (start < total) {
    status(`در حال تقسیم «${file.name}»: صفحهٔ ${start + 1} از ${total}…`);
    let count = Math.min(guess, total - start);
    for (;;) {
      const doc = await PDFDocument.create();
      const pages = await doc.copyPages(source, Array.from({ length: count }, (_, index) => start + index));
      pages.forEach(page => doc.addPage(page));
      const bytes = await doc.save();
      if (bytes.byteLength <= SAFE || (count === 1 && bytes.byteLength <= LIMIT)) {
        result.push(pdfFile(bytes, `${base}-part${result.length + 1}.pdf`, count));
        break;
      }
      if (count === 1) throw new Error(`صفحهٔ ${start + 1} از «${file.name}» به‌تنهایی از ۱۰ مگابایت بزرگ‌تر است؛ آن را کوچک‌تر کنید.`);
      count = Math.max(1, Math.floor(count / 2));
      guess = count;
    }
    start += count;
  }
  return result;
}

export async function preparePdfs(files: File[], status: Status, options: { preserveDetails?: boolean } = {}): Promise<File[]> {
  const result: File[] = [];
  let imageRun: File[] = [];
  let group = 0;
  const flushImages = async () => {
    if (!imageRun.length) return;
    result.push(...await prepareImages(imageRun, status, `photos-${++group}`));
    imageRun = [];
  };
  // Only adjacent photos share a PDF. The array index is the part's stable order ID.
  for (const file of files) {
    if (file.type.startsWith('image/')) imageRun.push(file);
    else if (file.type === 'application/pdf') {
      await flushImages();
      result.push(...await splitPdf(file, status));
    } else throw new Error(`فرمت فایل «${file.name}» پشتیبانی نمی‌شود.`);
  }
  await flushImages();
  return result;
}

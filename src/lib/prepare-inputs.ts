import { PDFDocument } from 'pdf-lib';
import { LIMIT, SAFE, MAX_IMAGES, MAX_PDF_INPUT } from './input-contract';
export { LIMIT, SAFE, MAX_IMAGES, MAX_PDF_INPUT, MAX_TEXT_CHARS, checkText } from './input-contract';

type Status = (message: string) => void;
type CompressedImage = { bytes: Uint8Array; width: number; height: number };

function pdfFile(bytes: Uint8Array, name: string) {
  return new File([new Uint8Array(bytes).buffer], name, { type: 'application/pdf' });
}

async function shrinkImage(file: File, quality = 0.72, maxSide = 1800): Promise<CompressedImage> {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
    throw new Error(`فرمت عکس «${file.name}» پشتیبانی نمی‌شود؛ HEIC را به JPG تبدیل کنید.`);
  }
  let image: ImageBitmap | HTMLImageElement;
  let objectUrl: string | undefined;
  try {
    if (typeof createImageBitmap === 'function') {
      try { image = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
      catch { image = await createImageBitmap(file); }
    } else {
      objectUrl = URL.createObjectURL(file);
      const element = new Image();
      element.src = objectUrl;
      await element.decode();
      image = element;
    }
  } catch {
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    throw new Error(`عکس «${file.name}» خوانده نشد؛ فایل معتبر JPG، PNG یا WebP انتخاب کنید.`);
  }
  const canvas = document.createElement('canvas');
  try {
    const scale = Math.min(1, maxSide / Math.max(image.width, image.height));
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('کوچک‌کردن عکس در این مرورگر پشتیبانی نمی‌شود.');
    // Document pixels use a white paper background, independent of the UI theme.
    context.fillStyle = 'white';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(
      result => result ? resolve(result) : reject(new Error('تبدیل عکس ناموفق بود.')),
      'image/jpeg', quality,
    ));
    return { bytes: new Uint8Array(await blob.arrayBuffer()), width: canvas.width, height: canvas.height };
  } finally {
    if ('close' in image) image.close();
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    canvas.width = canvas.height = 0;
  }
}

async function addImage(doc: PDFDocument, image: CompressedImage) {
  const embedded = await doc.embedJpg(image.bytes);
  doc.addPage([image.width, image.height]).drawImage(embedded, { x: 0, y: 0, width: image.width, height: image.height });
}

async function imagePdf(image: CompressedImage) {
  const doc = await PDFDocument.create();
  await addImage(doc, image);
  return { doc, bytes: await doc.save() };
}

async function prepareImages(images: File[], status: Status, namePrefix: string, preserveDetails: boolean): Promise<File[]> {
  const result: File[] = [];
  let current = await PDFDocument.create();
  let currentBytes: Uint8Array | undefined;
  const flush = () => {
    if (currentBytes) result.push(pdfFile(currentBytes, `${namePrefix}-${result.length + 1}.pdf`));
    currentBytes = undefined;
  };
  for (const [index, file] of images.entries()) {
    status(`در حال کوچک‌کردن عکس ${index + 1} از ${images.length}…`);
    const side = preserveDetails ? 3000 : 1800;
    let compressed = await shrinkImage(file, 0.72, side);
    let single = await imagePdf(compressed);
    // Only an oversized single image warrants reducing quality; never degrade a batch to fit.
    for (const quality of [0.65, 0.55]) {
      if (single.bytes.byteLength <= LIMIT || preserveDetails) break;
      compressed = await shrinkImage(file, quality, side);
      single = await imagePdf(compressed);
    }
    if (single.bytes.byteLength > LIMIT) throw new Error(`عکس «${file.name}» به‌تنهایی بیش از ۱۰ مگابایت است؛ با حفظ خوانایی کوچک‌ترش کنید.`);
    if (single.bytes.byteLength > SAFE) {
      flush();
      result.push(pdfFile(single.bytes, `${namePrefix}-${result.length + 1}.pdf`));
      current = await PDFDocument.create();
      status(`عکس «${file.name}» برای حفظ خوانایی در PDF جداگانه قرار گرفت.`);
      continue;
    }
    if (!currentBytes) { current = single.doc; currentBytes = single.bytes; continue; }
    // Measure the serialized candidate, not the sum of JPEG sizes.
    const candidate = await PDFDocument.create();
    const pages = await candidate.copyPages(current, current.getPageIndices());
    pages.forEach(page => candidate.addPage(page));
    await addImage(candidate, compressed);
    const bytes = await candidate.save();
    if (bytes.byteLength <= SAFE) { current = candidate; currentBytes = bytes; }
    else { flush(); current = single.doc; currentBytes = single.bytes; }
  }
  flush();
  return result;
}

async function splitPdf(file: File, status: Status): Promise<File[]> {
  let source: PDFDocument;
  try { source = await PDFDocument.load(await file.arrayBuffer()); }
  catch { throw new Error(`PDF «${file.name}» خراب یا رمزگذاری‌شده است؛ نسخهٔ سالم و بدون رمز انتخاب کنید.`); }
  const total = source.getPageCount();
  if (!total) throw new Error(`PDF «${file.name}» صفحه‌ای ندارد.`);
  if (file.size <= LIMIT) return [file];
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
        result.push(pdfFile(bytes, `${base}-part${result.length + 1}.pdf`));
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
  const oversized = files.find(file => file.type === 'application/pdf' && file.size > MAX_PDF_INPUT);
  if (oversized) throw new Error(`حجم «${oversized.name}» بیشتر از سقف مجاز ۷۰ مگابایت است.`);
  if (files.filter(file => file.type.startsWith('image/')).length > MAX_IMAGES) throw new Error('حداکثر ۵۰ عکس در هر نوبت.');
  const result: File[] = [];
  let imageRun: File[] = [];
  let group = 0;
  const flushImages = async () => {
    if (!imageRun.length) return;
    result.push(...await prepareImages(imageRun, status, `photos-${++group}`, options.preserveDetails ?? false));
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
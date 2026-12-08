import { PDFDocument } from 'pdf-lib';
import { imageBatches } from './parcels';

export async function imagesToPdfs(files: File[]): Promise<File[]> {
  const result: File[] = [];
  for (const [index, batch] of imageBatches(files).entries()) {
    const pdf = await PDFDocument.create();
    for (const file of batch) {
      const bitmap = await createImageBitmap(file);
      const canvas = document.createElement('canvas');
      const scale = Math.min(1, 2000 / Math.max(bitmap.width, bitmap.height));
      canvas.width = Math.round(bitmap.width * scale);
      canvas.height = Math.round(bitmap.height * scale);
      const ctx = canvas.getContext('2d');
      if (!ctx) { bitmap.close(); throw new Error('تبدیل عکس در این مرورگر پشتیبانی نمی‌شود.'); }
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      bitmap.close();
      const image = await pdf.embedPng(await (await fetch(canvas.toDataURL('image/png'))).arrayBuffer());
      const page = pdf.addPage([595.28, 841.89]);
      const dimensions = image.scale(Math.min((page.getWidth() - 32) / image.width, (page.getHeight() - 32) / image.height));
      page.drawImage(image, { x: (page.getWidth() - dimensions.width) / 2, y: (page.getHeight() - dimensions.height) / 2, ...dimensions });
    }
    const bytes = await pdf.save();
    result.push(new File([new Uint8Array(bytes).buffer], `photos-${index + 1}.pdf`, { type: 'application/pdf' }));
  }
  return result;
}
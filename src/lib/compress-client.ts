import imageCompression from 'browser-image-compression';
import { LIMIT } from './input-contract';

export type PrepareOptions = { preserveDetails: boolean; signal?: AbortSignal; onProgress?: (percent: number) => void };
export const isHeic = (file: File) => /^image\/hei[cf]$/i.test(file.type) || /\.hei[cf]$/i.test(file.name);
export function formatSize(bytes: number) {
  const mb = bytes / 1024 / 1024;
  return mb >= 1 ? `${mb.toLocaleString('fa-IR', { maximumFractionDigits: 1 })}MB` : `${Math.max(1, Math.round(bytes / 1024)).toLocaleString('fa-IR')}KB`;
}
async function heicToJpeg(file: File): Promise<File> {
  const { default: heic2any } = await import('heic2any');
  const converted = await heic2any({ blob: file, toType: 'image/jpeg', quality: 0.9 });
  const blob = Array.isArray(converted) ? converted[0] : converted;
  if (!blob) throw new Error(`تبدیل «${file.name}» به JPEG ناموفق بود.`);
  return new File([blob], file.name.replace(/\.hei[cf]$/i, '') + '.jpg', { type: 'image/jpeg' });
}
export async function compressPhoto(input: File, { preserveDetails, signal, onProgress }: PrepareOptions): Promise<File> {
  signal?.throwIfAborted();
  const file = isHeic(input) ? await heicToJpeg(input) : input;
  signal?.throwIfAborted();
  const base = preserveDetails
    ? { maxWidthOrHeight: 3000, maxSizeMB: 1.5, initialQuality: 0.85 }
    : { maxWidthOrHeight: 1600, maxSizeMB: 0.4, initialQuality: 0.75 };
  const options = { ...base, useWebWorker: true, fileType: 'image/jpeg', ...(signal ? { signal } : {}), ...(onProgress ? { onProgress } : {}) };
  let output = await imageCompression(file, options);
  const ceiling = preserveDetails ? 1.8 * 1024 * 1024 : 500 * 1024;
  if (output.size > ceiling) {
    const { onProgress: _progress, ...retryOptions } = options;
    output = await imageCompression(output, { ...retryOptions, initialQuality: 0.6 });
  }
  signal?.throwIfAborted();
  return new File([output], file.name.replace(/\.[^.]+$/, '') + '.jpg', { type: 'image/jpeg' });
}
export async function prepareItem(file: File, options: PrepareOptions): Promise<File[]> {
  if (file.type === 'application/pdf') {
    if (file.size <= LIMIT) return [file];
    try {
      const { pdfToJpegs } = await import('./pdf-to-images');
      return await pdfToJpegs(file, options);
    } catch (error) {
      if (options.signal?.aborted) throw error;
      return [file];
    }
  }
  return [await compressPhoto(file, options)];
}
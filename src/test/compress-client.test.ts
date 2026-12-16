// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
const { compress, heic } = vi.hoisted(() => ({ compress: vi.fn(), heic: vi.fn() }));
vi.mock('browser-image-compression', () => ({ default: compress }));
vi.mock('heic2any', () => ({ default: heic }));
import { compressPhoto } from '../lib/compress-client';
beforeEach(() => { vi.resetAllMocks(); compress.mockResolvedValue(new Blob(['jpeg'])); heic.mockResolvedValue(new Blob(['converted'])); });
describe('photo compression', () => {
  it('uses 1600 pixels and 0.4 MB with a worker in normal mode', async () => {
    const file = new File(['png'], 'photo.png', { type: 'image/png' });
    const output = await compressPhoto(file, { preserveDetails: false });
    expect(compress).toHaveBeenCalledWith(file, expect.objectContaining({ maxWidthOrHeight: 1600, maxSizeMB: 0.4, initialQuality: 0.75, useWebWorker: true, fileType: 'image/jpeg' }));
    expect(output.name).toBe('photo.jpg');
    expect(output.type).toBe('image/jpeg');
  });
  it('uses 3000 pixels and 1.5 MB when preserving details', async () => {
    await compressPhoto(new File(['jpeg'], 'x.jpg', { type: 'image/jpeg' }), { preserveDetails: true });
    expect(compress).toHaveBeenCalledWith(expect.any(File), expect.objectContaining({ maxWidthOrHeight: 3000, maxSizeMB: 1.5, initialQuality: 0.85 }));
  });
  it('makes one lower-quality pass above 500 KB', async () => {
    compress.mockResolvedValueOnce(new Blob([new Uint8Array(500 * 1024 + 1)]));
    await compressPhoto(new File(['jpeg'], 'x.jpg', { type: 'image/jpeg' }), { preserveDetails: false });
    expect(compress).toHaveBeenCalledTimes(2);
    expect(compress.mock.calls[1]?.[1].initialQuality).toBe(0.6);
  });
  it('converts HEIC only when needed before compression', async () => {
    await compressPhoto(new File(['heic'], 'x.heic', { type: '' }), { preserveDetails: false });
    expect(heic).toHaveBeenCalledWith(expect.objectContaining({ toType: 'image/jpeg', quality: 0.9 }));
    expect(compress.mock.calls[0]?.[0].name).toBe('x.jpg');
  });
});
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const { extract, prepare } = vi.hoisted(() => ({ extract: vi.fn(), prepare: vi.fn() }));
vi.mock('@tanstack/react-start', () => ({ useServerFn: () => extract }));
vi.mock('../lib/extract.functions', () => ({ extractParcels: vi.fn() }));
vi.mock('../lib/prepare-inputs', () => ({ preparePdfs: prepare }));
import { Route } from '../routes/index';
const row = { recipient_name: 'علی', recipient_phone: '09123456789', destination_city: 'تهران', weight_grams: '500', size: '', full_address: '', postal_code: '0123456789' };
function mount() {
  const Component = Route.options.component;
  if (!Component) throw new Error('Missing component');
  return render(<Component />);
}
function consent() { fireEvent.click(screen.getByLabelText('با ارسال فایل‌ها یا متن انتخاب‌شده به Google Gemini موافقم.')); }
function start() { fireEvent.click(screen.getByRole('button', { name: 'استخراج و ساخت CSV' })); }
function attach(container: HTMLElement, names = ['one.pdf']) {
  const input = container.querySelector('input[accept="application/pdf"]');
  if (!input) throw new Error('Missing file input');
  fireEvent.change(input, { target: { files: names.map(name => new File(['PDF'], name, { type: 'application/pdf' })) } });
}
beforeEach(() => { vi.clearAllMocks(); extract.mockResolvedValue({ rows: [row], error: null }); prepare.mockImplementation(async (files: File[]) => files); });
afterEach(cleanup);
describe('Input flow', () => {
  it('sends only raw text and enables the same final CSV download', async () => {
    mount();
    fireEvent.change(screen.getByLabelText('ورود مستقیم متن مدارک'), { target: { value: '  نام علی، وزن 500 گرم  ' } });
    consent(); start();
    await waitFor(() => expect(screen.getByRole('button', { name: 'دریافت فایل CSV' })).toBeEnabled());
    expect(extract).toHaveBeenCalledWith({ data: { text: 'نام علی، وزن 500 گرم' } });
    expect(prepare).not.toHaveBeenCalled();
  });
  it('asks for an explicit method when both inputs exist, then sends only the chosen text', async () => {
    const { container } = mount(); attach(container);
    fireEvent.change(screen.getByLabelText('ورود مستقیم متن مدارک'), { target: { value: 'text' } });
    consent(); start();
    expect(extract).not.toHaveBeenCalled();
    expect(prepare).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toContain('یکی');
    fireEvent.click(screen.getByRole('button', { name: 'فقط متن' })); start();
    await waitFor(() => expect(extract).toHaveBeenCalledTimes(1));
    expect(extract).toHaveBeenCalledWith({ data: { text: 'text' } });
    expect(prepare).not.toHaveBeenCalled();
  });
  it('shows an empty-input error and sends nothing', () => {
    mount(); consent(); start();
    expect(screen.getByRole('alert').textContent).toBe('فایل یا متن وارد کنید');
    expect(extract).not.toHaveBeenCalled();
  });
  it('blocks text above 100,000 characters before sending', () => {
    mount(); fireEvent.change(screen.getByLabelText('ورود مستقیم متن مدارک'), { target: { value: 'x'.repeat(100_001) } });
    consent(); start();
    expect(screen.getByRole('alert').textContent).toContain('100,000');
    expect(extract).not.toHaveBeenCalled();
  });
  it('does not allow download when the second of three requests fails', async () => {
    const { container } = mount(); attach(container, ['one.pdf', 'two.pdf', 'three.pdf']);
    extract.mockResolvedValueOnce({ rows: [row], error: null }).mockResolvedValueOnce({ rows: [], error: 'خطای آزمایشی' });
    consent(); start();
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('بخش 2 از 3'));
    expect(extract).toHaveBeenCalledTimes(2);
    expect(screen.getByRole('button', { name: 'دریافت فایل CSV' })).toBeDisabled();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });
  it('prevents duplicate clicks while text is being processed', async () => {
    mount();
    let finish: ((value: { rows: typeof row[]; error: null }) => void) | undefined;
    extract.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
    fireEvent.change(screen.getByLabelText('ورود مستقیم متن مدارک'), { target: { value: 'text' } });
    consent(); start();
    fireEvent.click(screen.getByRole('button', { name: 'در حال استخراج…' }));
    expect(extract).toHaveBeenCalledTimes(1);
    finish?.({ rows: [row], error: null });
    await waitFor(() => expect(screen.getByRole('button', { name: 'دریافت فایل CSV' })).toBeEnabled());
  });
});

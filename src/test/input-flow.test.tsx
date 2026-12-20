import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const { extract, prepare, extractionFn } = vi.hoisted(() => ({ extract: vi.fn(), prepare: vi.fn(), extractionFn: vi.fn() }));
vi.mock('@tanstack/react-start', () => ({ useServerFn: () => extract }));
vi.mock('../lib/extract.functions', () => ({ extractParcels: extractionFn }));
vi.mock('../lib/prepare-inputs', () => ({ preparePdfs: prepare }));
import { Route } from '../routes/index';
const row = { recipient_name: 'علی', recipient_phone: '09123456789', destination_city: 'تهران', weight_grams: '500', size: '', full_address: '', postal_code: '0123456789' };
function mount() {
  const Component = Route.options.component;
  if (!Component) throw new Error('Missing component');
  return render(<Component />);
}
function consent() { fireEvent.click(screen.getByLabelText('با ارسال فایل‌ها و متن واردشده به Google Gemini موافقم.')); }
function start() { fireEvent.click(screen.getByRole('button', { name: 'استخراج و ساخت CSV' })); }
async function attach(container: HTMLElement, names = ['one.pdf']) {
  const input = container.querySelector('input[accept="application/pdf"]');
  if (!input) throw new Error('Missing file input');
  await act(async () => { fireEvent.change(input, { target: { files: names.map(name => new File(['PDF'], name, { type: 'application/pdf' })) } }); });
}
beforeEach(() => { vi.resetAllMocks(); extract.mockResolvedValue({ rows: [row], error: null }); prepare.mockImplementation(async (files: File[]) => files); });
afterEach(cleanup);
describe('Input flow', () => {
  it('sends only raw text and enables the same final CSV download', async () => {
    mount();
    fireEvent.change(screen.getByLabelText('متن مدارک یا یادداشت وزن و سایز'), { target: { value: '  نام علی، وزن 500 گرم  ' } });
    consent(); start();
    await waitFor(() => expect(screen.getByRole('button', { name: 'دریافت فایل CSV' })).toBeEnabled());
    expect(extract).toHaveBeenCalledWith({ data: { text: 'نام علی، وزن 500 گرم' } });
    expect(prepare).not.toHaveBeenCalled();
  });
  it('appends the typed text, unchanged, to every PDF part', async () => {
    const { container } = mount(); await attach(container, ['one.pdf', 'two.pdf']);
    extract.mockResolvedValueOnce({ rows: [row, { ...row, recipient_name: 'سارا' }], error: null }).mockResolvedValueOnce({ rows: [{ ...row, recipient_name: 'رضا' }], error: null });
    fireEvent.change(screen.getByLabelText('متن مدارک یا یادداشت وزن و سایز'), { target: { value: '  ۱ ۱۳۰۰ ۵\n۳ ۱۶۰۰ ۴۰  ' } });
    consent(); start();
    await waitFor(() => expect(screen.getByRole('button', { name: 'دریافت فایل CSV' })).toBeEnabled());
    expect(extract).toHaveBeenCalledTimes(2);
    for (const [request] of extract.mock.calls) {
      expect(request.data.notes).toBe('۱ ۱۳۰۰ ۵\n۳ ۱۶۰۰ ۴۰');
      expect(Object.keys(request.data).sort()).toEqual(['name', 'notes', 'pdf']);
    }
    // The model decides what to apply; the app does not post-edit weights.
    expect(screen.getAllByRole('row').slice(1).map(tr => tr.querySelectorAll('td')[3]?.textContent)).toEqual(['500', '500', '500']);
  });
  it('files alone send no notes', async () => {
    const { container } = mount(); await attach(container); consent(); start();
    await waitFor(() => expect(screen.getByRole('button', { name: 'دریافت فایل CSV' })).toBeEnabled());
    expect(extract).toHaveBeenCalledTimes(1);
    expect(Object.keys(extract.mock.calls[0]?.[0].data).sort()).toEqual(['name', 'pdf']);
  });
  it('shows an empty-input error and sends nothing', () => {
    mount(); consent(); start();
    expect(screen.getByRole('alert').textContent).toBe('فایل یا متن وارد کنید');
    expect(extract).not.toHaveBeenCalled();
  });
  it('blocks text above 100,000 characters before sending', () => {
    mount(); fireEvent.change(screen.getByLabelText('متن مدارک یا یادداشت وزن و سایز'), { target: { value: 'x'.repeat(100_001) } });
    consent(); start();
    expect(screen.getByRole('alert').textContent).toContain('100,000');
    expect(extract).not.toHaveBeenCalled();
  });
  it('does not allow download when the second of three requests fails', async () => {
    const { container } = mount(); await attach(container, ['one.pdf', 'two.pdf', 'three.pdf']);
    extract.mockResolvedValueOnce({ rows: [row], error: null }).mockResolvedValueOnce({ rows: [], error: 'خطای آزمایشی' });
    consent(); start();
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('بخش 2 از 3'));
    // Two parts run at once, so the third may already have started when the second fails.
    expect(extract.mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(extract.mock.calls.length).toBeLessThanOrEqual(3);
    expect(screen.getByRole('button', { name: 'دریافت فایل CSV' })).toBeDisabled();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });
  it('retry after a failed part reuses prepared parts and finished results', async () => {
    const { container } = mount(); await attach(container, ['one.pdf', 'two.pdf', 'three.pdf']);
    let failTwo = true;
    extract.mockImplementation(async ({ data }: { data: { name: string } }) => data.name === 'two.pdf' && failTwo
      ? { rows: [], error: 'خطای آزمایشی' }
      : { rows: [{ ...row, recipient_name: data.name }], error: null });
    consent(); start();
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('بخش 2 از 3'));
    expect(screen.getByRole('alert').textContent).toContain('نگه داشته شد');
    expect(prepare).toHaveBeenCalledTimes(1);
    const firstRunCalls = extract.mock.calls.length;
    failTwo = false;
    start();
    await waitFor(() => expect(screen.getByRole('button', { name: 'دریافت فایل CSV' })).toBeEnabled());
    expect(prepare).toHaveBeenCalledTimes(1);
    const secondRun = extract.mock.calls.slice(firstRunCalls).map(call => call[0].data.name);
    expect(secondRun).toContain('two.pdf');
    expect(secondRun).not.toContain('one.pdf');
    expect(screen.getAllByRole('row')).toHaveLength(4);
  });
  it('starts from scratch when the text changes after a failure', async () => {
    const { container } = mount(); await attach(container, ['one.pdf', 'two.pdf']);
    extract.mockResolvedValueOnce({ rows: [row], error: null }).mockResolvedValueOnce({ rows: [], error: 'خطا' });
    consent(); start();
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('بخش 2 از 2'));
    extract.mockResolvedValue({ rows: [row], error: null });
    fireEvent.change(screen.getByLabelText('متن مدارک یا یادداشت وزن و سایز'), { target: { value: 'همه سایز ۵' } });
    start();
    await waitFor(() => expect(screen.getByRole('button', { name: 'دریافت فایل CSV' })).toBeEnabled());
    expect(prepare).toHaveBeenCalledTimes(2);
  });
  it('prevents duplicate clicks while text is being processed', async () => {
    mount();
    let finish: ((value: { rows: typeof row[]; error: null }) => void) | undefined;
    extract.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
    fireEvent.change(screen.getByLabelText('متن مدارک یا یادداشت وزن و سایز'), { target: { value: 'text' } });
    consent(); start();
    fireEvent.click(screen.getByRole('button', { name: 'در حال استخراج…' }));
    expect(extract).toHaveBeenCalledTimes(1);
    finish?.({ rows: [row], error: null });
    await waitFor(() => expect(screen.getByRole('button', { name: 'دریافت فایل CSV' })).toBeEnabled());
  });
});

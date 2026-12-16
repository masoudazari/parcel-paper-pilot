import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const { extract, supplement, prepare, extractionFn, supplementFn } = vi.hoisted(() => ({ extract: vi.fn(), supplement: vi.fn(), prepare: vi.fn(), extractionFn: vi.fn(), supplementFn: vi.fn() }));
vi.mock('@tanstack/react-start', () => ({ useServerFn: (fn: unknown) => fn === supplementFn ? supplement : extract }));
vi.mock('../lib/extract.functions', () => ({ extractParcels: extractionFn, extractSupplements: supplementFn }));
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
beforeEach(() => { vi.resetAllMocks(); supplement.mockResolvedValue({ patches: [], error: null }); extract.mockResolvedValue({ rows: [row], error: null }); prepare.mockImplementation(async (files: File[]) => files); });
afterEach(cleanup);
describe('Input flow', () => {
  it('sends only raw text and enables the same final CSV download', async () => {
    mount();
    fireEvent.change(screen.getByLabelText('متن مدارک یا یادداشت وزن و سایز'), { target: { value: '  نام علی، وزن 500 گرم  ' } });
    consent(); start();
    await waitFor(() => expect(screen.getByRole('button', { name: 'دریافت فایل CSV' })).toBeEnabled());
    expect(extract).toHaveBeenCalledWith({ data: { text: 'نام علی، وزن 500 گرم' } });
    expect(prepare).not.toHaveBeenCalled();
    expect(supplement).not.toHaveBeenCalled();
  });
  it('extracts all parts before one compact globally numbered notes call and overrides weights', async () => {
    const { container } = mount(); await attach(container, ['one.pdf', 'two.pdf']);
    extract.mockResolvedValueOnce({ rows: [row, { ...row, recipient_name: 'سارا' }], error: null }).mockResolvedValueOnce({ rows: [{ ...row, recipient_name: 'رضا' }], error: null });
    supplement.mockResolvedValue({ patches: [{ index: 1, weight_grams: '۱۳۰۰', size: '۵' }, { index: 3, weight_grams: '۱۶۰۰', size: '۴۰' }], error: null });
    fireEvent.change(screen.getByLabelText('متن مدارک یا یادداشت وزن و سایز'), { target: { value: '۱ ۱۳۰۰ ۵\n۳ ۱۶۰۰ ۴۰' } });
    consent(); start();
    await waitFor(() => expect(screen.getByRole('button', { name: 'دریافت فایل CSV' })).toBeEnabled());
    expect(extract).toHaveBeenCalledTimes(2);
    for (const [request] of extract.mock.calls) expect(Object.keys(request.data).sort()).toEqual(['name', 'pdf']);
    expect(supplement).toHaveBeenCalledTimes(1);
    expect(supplement.mock.invocationCallOrder[0]).toBeGreaterThan(extract.mock.invocationCallOrder[1] ?? 0);
    expect(supplement).toHaveBeenCalledWith({ data: { rows: [
      { index: 1, recipient_name: 'علی', destination_city: 'تهران', weight_grams: '500', size: '' },
      { index: 2, recipient_name: 'سارا', destination_city: 'تهران', weight_grams: '500', size: '' },
      { index: 3, recipient_name: 'رضا', destination_city: 'تهران', weight_grams: '500', size: '' },
    ], notes: '۱ ۱۳۰۰ ۵\n۳ ۱۶۰۰ ۴۰' } });
    const cells = screen.getAllByRole('row').slice(1).map(tr => Array.from(tr.querySelectorAll('td')).map(td => td.textContent));
    expect(cells.map(c => c[3])).toEqual(['1300', '500', '1600']);
    expect(cells.map(c => c[4])).toEqual(['5', '—', '40']);
  });
  it('reports out-of-range and ambiguous notes without adding rows or guessing', async () => {
    const { container } = mount(); await attach(container);
    supplement.mockResolvedValue({ patches: [{ index: 9, weight_grams: '1800' }, { index: 1 }], error: null });
    fireEvent.change(screen.getByLabelText('متن مدارک یا یادداشت وزن و سایز'), { target: { value: '۹ ۱۸۰۰\n۱ نامشخص' } });
    consent(); start();
    await waitFor(() => expect(screen.getByRole('button', { name: 'دریافت فایل CSV' })).toBeEnabled());
    expect(screen.getAllByRole('row')).toHaveLength(2);
    expect(screen.getAllByRole('row')[1]?.textContent).toContain('500');
    expect(screen.getAllByRole('status').map(node => node.textContent).join(' ')).toContain('۹');
    expect(screen.getAllByRole('status').map(node => node.textContent).join(' ')).toContain('۱ ردیف بدون سایز معتبر');
  });
  it('files alone require no supplementary call', async () => {
    const { container } = mount(); await attach(container); consent(); start();
    await waitFor(() => expect(screen.getByRole('button', { name: 'دریافت فایل CSV' })).toBeEnabled());
    expect(extract).toHaveBeenCalledTimes(1);
    expect(supplement).not.toHaveBeenCalled();
  });
  it('does not publish extracted rows when the final notes call fails', async () => {
    const { container } = mount(); await attach(container);
    supplement.mockResolvedValue({ patches: [], error: 'یادداشت‌ها ناموفق بود' });
    fireEvent.change(screen.getByLabelText('متن مدارک یا یادداشت وزن و سایز'), { target: { value: '۱ ۱۳۰۰' } });
    consent(); start();
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('ناموفق'));
    expect(screen.getByRole('button', { name: 'دریافت فایل CSV' })).toBeDisabled();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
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
    expect(extract).toHaveBeenCalledTimes(2);
    expect(screen.getByRole('button', { name: 'دریافت فایل CSV' })).toBeDisabled();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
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

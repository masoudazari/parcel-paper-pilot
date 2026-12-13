import { createFileRoute } from '@tanstack/react-router';
import { useServerFn } from '@tanstack/react-start';
import { useRef, useState } from 'react';
import { ArrowDownToLine, ArrowLeft, Check, CheckCheck, ChevronDown, Camera, FileText, ImagePlus, LoaderCircle, Package, Plus, ShieldCheck, Sparkles, Trash2, Upload, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { extractParcels, extractSupplements } from '@/lib/extract.functions';
import { buildCsv, mergeSupplements, normalizeParcel, numberParcels, parcelHeaders, parcelKeys, type Parcel } from '@/lib/parcels';
import { checkText, selectInput, MAX_TEXT_CHARS } from '@/lib/input-contract';
import { processPdfs } from '@/lib/process-inputs';

export const Route = createFileRoute('/')({
  head: () => ({ meta: [
    { title: 'مرسوله | تبدیل PDF به CSV با Gemini' },
    { name: 'description', content: 'استخراج اطلاعات مرسوله‌های پستی از PDF و عکس و دریافت فایل CSV با ارقام انگلیسی.' },
    { property: 'og:title', content: 'مرسوله | PDF به CSV' },
    { property: 'og:description', content: 'اطلاعات مرسوله‌های پستی را از PDF و عکس به CSV تبدیل کنید.' },
    { property: 'og:type', content: 'website' }, { name: 'twitter:card', content: 'summary_large_image' },
  ] }),
  component: Index,
});

function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url; link.download = filename; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
const asDataUrl = (file: File) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('خواندن فایل ناموفق بود.'));
  reader.onerror = () => reject(new Error('خواندن فایل ناموفق بود.'));
  reader.readAsDataURL(file);
});

function Index() {
  const [files, setFiles] = useState<File[]>([]);
  const [rows, setRows] = useState<Parcel[]>([]);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [consent, setConsent] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [prepared, setPrepared] = useState<File[]>([]);
  const [text, setText] = useState('');
  const [warnings, setWarnings] = useState<string[]>([]);
  const [preserveDetails, setPreserveDetails] = useState(false);
  const processing = useRef(false);
  const pdfInput = useRef<HTMLInputElement>(null);
  const photoInput = useRef<HTMLInputElement>(null);
  const cameraInput = useRef<HTMLInputElement>(null);
  const extract = useServerFn(extractParcels);
  const supplement = useServerFn(extractSupplements);
  const missingSizes = rows.filter(row => !row.size).length;
  const resetOutput = () => { setDone(false); setRows([]); setPrepared([]); setWarnings([]); };
  const addFiles = (incoming: File[]) => {
    const supported = incoming.filter(file => file.type === 'application/pdf' || file.type === 'image/jpeg' || file.type === 'image/png' || file.type === 'image/webp');
    setError(supported.length !== incoming.length ? 'فقط PDF و عکس‌های JPEG، PNG و WebP پذیرفته می‌شوند.' : '');
    setFiles(current => [...current, ...supported]); resetOutput();
  };
  async function process() {
    if (processing.current) return;
    let method: 'files' | 'text';
    try {
      method = selectInput(files.length, text);
      if (text.trim()) checkText(text);
      if (!consent) throw new Error('برای ارسال به Gemini، موافقت خود را اعلام کنید.');
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'ورودی را بررسی کنید.'); return; }
    processing.current = true;
    setBusy(true); setError(''); setDone(false); setRows([]); setPrepared([]); setWarnings([]);
    try {
      if (method === 'text') {
        setStatus('در حال پردازش متن…');
        const result = await extract({ data: { text: checkText(text) } });
        if (result.error) throw new Error(result.error);
        setRows(result.rows.map(normalizeParcel));
      } else {
        setStatus('در حال آماده‌سازی فایل‌ها روی دستگاه شما…');
        const { preparePdfs } = await import('@/lib/prepare-inputs');
        const pdfs = await preparePdfs(files, setStatus, { preserveDetails });
        setPrepared(pdfs);
        let collected = await processPdfs(pdfs, data => extract({ data }), asDataUrl, setStatus);
        if (text.trim()) {
          setStatus('در حال اعمال یادداشت‌های وزن و سایز…');
          const result = await supplement({ data: { rows: numberParcels(collected), notes: checkText(text) } });
          if (result.error) throw new Error(result.error);
          const merged = mergeSupplements(collected, result.patches, text);
          collected = merged.rows;
          setWarnings(merged.warnings);
        }
        setRows(collected);
      }
      setDone(true); setStatus('استخراج کامل شد');
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'ارسال انجام نشد؛ دوباره امتحان کنید.'); }
    finally { setBusy(false); processing.current = false; }
  }
  return <div dir="rtl" className="app-shell">
    <header className="app-header">
      <a href="/" className="brand"><span className="brand-mark"><Package strokeWidth={1.8} /></span><span>مرسوله<span className="brand-caption">PDF به CSV</span></span></a>
      <div className="header-end"><span className="prototype-badge">نسخهٔ آزمایشی</span><span className="header-divider"/><span className="gemini-label"><Sparkles size={15}/> Gemini</span></div>
    </header>
    <main className="workspace">
      <section className="intro">
        <div className="eyebrow"><span className="status-dot"/> از سند تا اطلاعات مرتب</div>
        <h1>مرسوله‌ها، <span>بدون تایپ دوباره.</span></h1>
        <p>فایل مرسوله‌های شما، آمادهٔ تبدیل به یک CSV مرتب.</p>
      </section>
      <div className="workflow-steps" aria-label="مراحل پردازش">
        <div className="step current"><span>{files.length ? <Check size={14}/> : '۱'}</span>انتخاب فایل</div><div className="step-line"/>
        <div className={`step ${busy || done ? 'current' : ''}`}><span>{done ? <Check size={14}/> : '۲'}</span>استخراج با Gemini</div><div className="step-line"/>
        <div className={`step ${done ? 'current' : ''}`}><span>۳</span>دریافت CSV</div>
      </div>
      <div className="workspace-grid">
        <section className="upload-section">
          <div className="section-heading"><h2><span className="section-number">01</span> ورودی شما</h2><span>PDF، عکس یا متن</span></div>
          <div className={`upload-zone ${dragging ? 'dragging' : ''}`} onDragOver={event => { event.preventDefault(); if (!busy) setDragging(true); }} onDragLeave={() => setDragging(false)} onDrop={event => { event.preventDefault(); setDragging(false); if (!busy) addFiles(Array.from(event.dataTransfer.files)); }}>
            <div className="document-art" aria-hidden="true"><div className="back-document"/><div className="front-document"><FileText size={27} strokeWidth={1.4}/><span className="document-rule"/><span className="document-rule short"/><span className="pdf-stamp">PDF</span></div><span className="upload-art-icon"><Upload size={20}/></span></div>
            <h3>فایل PDF را انتخاب کنید</h3><p>یا فایل‌ها را اینجا رها کنید</p>
            <Button size="lg" onClick={() => pdfInput.current?.click()} disabled={busy}><Plus/> انتخاب PDF</Button>
            <span className="upload-limit">هر تعداد فایل؛ تقسیم خودکار به بخش‌های حداکثر ۱۰ مگابایت</span>
          </div>
          <div className="photo-actions"><Button variant="outline" onClick={() => photoInput.current?.click()} disabled={busy}><ImagePlus/> انتخاب از گالری</Button><Button variant="outline" onClick={() => cameraInput.current?.click()} disabled={busy}><Camera/> گرفتن عکس</Button></div>
          <input ref={pdfInput} type="file" accept="application/pdf" multiple hidden onChange={event => { addFiles(Array.from(event.target.files ?? [])); event.target.value = ''; }}/>
          <input ref={photoInput} type="file" accept="image/jpeg,image/png,image/webp" multiple hidden onChange={event => { addFiles(Array.from(event.target.files ?? [])); event.target.value = ''; }}/>
          <input ref={cameraInput} type="file" accept="image/*" capture="environment" hidden onChange={event => { addFiles(Array.from(event.target.files ?? [])); event.target.value = ''; }}/>
          <p className="photo-note"><ImagePlus size={14}/> کاهش حجم روی دستگاه · تقسیم خودکار · حفظ ترتیب انتخاب</p>
          <label className="consent"><input type="checkbox" checked={preserveDetails} disabled={busy} onChange={event => { setPreserveDetails(event.target.checked); resetOutput(); }}/><span>حفظ جزئیات نوشته‌های ریز و دست‌نویس (حجم بیشتر)</span></label>
          {files.length > 0 && <div className="file-list"><div className="file-list-heading"><span>{files.length.toLocaleString('fa-IR')} فایل انتخاب‌شده</span><Button variant="ghost" size="sm" disabled={busy} onClick={() => { setFiles([]); resetOutput(); }}><Trash2 size={14}/> پاک‌کردن</Button></div>{files.map((file, index) => <div className="file-row" key={`${file.name}-${index}`}><span className="file-type">{file.type.startsWith('image/') ? <ImagePlus size={19}/> : <FileText size={19}/>}</span><div><strong dir="auto">{file.name}</strong><span>{(file.size / 1024 / 1024).toFixed(2)} MB</span></div><Button variant="ghost" size="icon" aria-label={`حذف ${file.name}`} disabled={busy} onClick={() => { setFiles(current => current.filter((_, i) => index !== i)); resetOutput(); }}><X/></Button></div>)}</div>}
          <div className="mt-5 space-y-2">
            <label htmlFor="document-text" className="block text-sm font-medium">متن مدارک یا یادداشت وزن و سایز</label>
            <p id="document-text-help" className="text-xs text-muted-foreground leading-6">وزن و سایز مرسوله‌هایی که در فایل نیست را اینجا بنویسید؛ مثال: ۱ ۱۳۰۰ ۲ ۱۵۰۰ (شمارهٔ مرسوله، وزن به گرم، سایز اختیاری)</p>
            <Textarea id="document-text" aria-describedby="document-text-help" dir="auto" rows={6} value={text} disabled={busy} onChange={event => { setText(event.target.value); resetOutput(); setError(''); }} />
            <p className="text-xs text-muted-foreground">{text.length.toLocaleString('fa-IR')} از {MAX_TEXT_CHARS.toLocaleString('fa-IR')} نویسه</p>
          </div>
          <label className="consent"><input type="checkbox" checked={consent} disabled={busy} onChange={event => setConsent(event.target.checked)}/><span>با ارسال فایل‌ها و متن واردشده به Google Gemini موافقم.</span></label>
          <Button className="process-button" size="lg" disabled={busy || !consent} onClick={process}>{busy ? <LoaderCircle className="spin"/> : <Sparkles/>}{busy ? 'در حال استخراج…' : 'استخراج و ساخت CSV'}{!busy && <ArrowLeft className="button-arrow"/>}</Button>
          {busy && <div className="processing-status" role="status"><span className="status-dot"/>{status}</div>}
          {error && <div className="error-message" role="alert">{error}</div>}
          <p className="privacy-note"><ShieldCheck size={15}/> فایل‌ها در این برنامه ذخیره نمی‌شوند.</p>
        </section>
        <aside className="output-section">
          <div className="section-heading"><h2><span className="section-number">02</span> خروجی شما</h2><span className="csv-badge">CSV</span></div>
          <div className="output-preview"><div className="preview-top"><span className="preview-icon"><FileText size={19}/></span><div><strong>اطلاعات مرسوله‌ها</strong><span>۷ ستون · یک ردیف برای هر مرسوله</span></div><CheckCheck size={20} className="text-primary"/></div><div className="field-list">{parcelHeaders.map((header, index) => <div key={header}><span className="field-index">{String(index + 1).padStart(2,'0')}</span><span>{header}</span><Check size={14}/></div>)}</div><div className="preview-bottom"><span>ارقام انگلیسی</span><span>وزن به گرم</span><span>UTF-8</span></div></div>
          <div className="output-status">{done ? <><span className="success-icon"><Check/></span><h3>{rows.length.toLocaleString('fa-IR')} مرسوله استخراج شد</h3><p>{rows.length ? 'فایل CSV آمادهٔ دریافت است.' : 'در این سند مرسوله‌ای پیدا نشد.'}</p></> : busy ? <><LoaderCircle className="spin output-empty-icon"/><h3>در حال بررسی مرسوله‌ها</h3><p>{status}</p></> : <><ArrowDownToLine className="output-empty-icon"/><h3>هنوز خروجی‌ای ندارید</h3><p>منتظر فایل‌های شما هستیم</p></>}</div>
          {done && missingSizes > 0 && <p role="status" className="mb-3 text-xs text-warning">{missingSizes.toLocaleString('fa-IR')} ردیف بدون سایز معتبر</p>}
          {warnings.length > 0 && <div role="status" className="mb-3 rounded-md bg-warning-soft p-3 text-xs leading-6 text-warning">{warnings.map(warning => <p key={warning}>{warning}</p>)}</div>}
          <Button variant={done ? 'default' : 'secondary'} size="lg" className="download-button" disabled={busy || !done} onClick={() => download(new Blob([buildCsv(rows)], { type: 'text/csv;charset=utf-8' }), `parcels-${new Date().toISOString().slice(0,10)}.csv`)}><ArrowDownToLine/> دریافت فایل CSV</Button>
          <p className="review-note">اطلاعات استخراج‌شده را پیش از استفاده بررسی کنید.</p>
          {prepared.length > 0 && <details className="prepared-files"><summary>PDFهای آماده‌شده <ChevronDown size={14}/></summary>{prepared.map((file, index) => <Button variant="link" key={`${index}-${file.name}`} onClick={() => download(file, file.name)}><ArrowDownToLine/>{index + 1}. {file.name}</Button>)}</details>}
        </aside>
      </div>
      {rows.length > 0 && <section className="results"><div className="section-heading"><h2>پیش‌نمایش اطلاعات</h2><span>{rows.length.toLocaleString('fa-IR')} ردیف</span></div><div className="table-scroll"><table><thead><tr>{parcelHeaders.map(header => <th key={header}>{header}</th>)}</tr></thead><tbody>{rows.map((row,index) => <tr key={index}>{parcelKeys.map(key => <td key={key} dir="auto" className={key === 'size' && !row.size ? 'bg-warning-soft text-warning' : undefined} title={key === 'size' && !row.size ? 'سایز معتبر ثبت نشده' : undefined}>{row[key] || '—'}</td>)}</tr>)}</tbody></table></div></section>}
      <footer className="app-footer"><span><Package size={14}/> مرسوله <span className="footer-dot">·</span> ساده، مرتب، آمادهٔ ارسال</span><span>با قدرت Gemini <Sparkles size={13}/></span></footer>
    </main>
  </div>;
}

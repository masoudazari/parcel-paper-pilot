import { createFileRoute } from '@tanstack/react-router';
import { useServerFn } from '@tanstack/react-start';
import { Fragment, useRef, useState } from 'react';
import { ArrowDownToLine, ArrowLeft, Check, CheckCheck, Camera, FileText, ImagePlus, LoaderCircle, Package, Plus, Share2, ShieldCheck, Sparkles, Trash2, Upload, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { extractParcels, testGroqVision } from '@/lib/extract.functions';
import { applyOrderedParcelCorrections, buildCsv, normalizeParcel, parseParcels, parcelHeaders, parcelKeys, splitParcelCorrectionNotes, type Parcel } from '@/lib/parcels';
import { checkText, selectInput, MAX_TEXT_CHARS } from '@/lib/input-contract';
import { processPdfs } from '@/lib/process-inputs';
import { useIntake } from '@/lib/use-intake';
import { compressPhoto, formatSize, isHeic } from '@/lib/compress-client';
import { pdfToJpegs } from '@/lib/pdf-to-images';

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
  const [preserveDetails, setPreserveDetails] = useState(false);
  const intake = useIntake(preserveDetails);
  const [rows, setRows] = useState<Parcel[]>([]);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [pendingShare, setPendingShare] = useState(false);
  const [groqFiles, setGroqFiles] = useState<File[]>([]);
  const [groqBusy, setGroqBusy] = useState(false);
  const [groqProgress, setGroqProgress] = useState('');
  const [groqTest, setGroqTest] = useState<{ result: string; error: string; durationMs: number; model: string } | null>(null);
  const [dragging, setDragging] = useState(false);
  const [text, setText] = useState('');
  const processing = useRef(false);
  // Prepared PDF parts and finished parts of a failed run; reused only while the inputs stay exactly the same.
  const resume = useRef<{ key: string; pdfs: File[]; done: Map<number, Parcel[]> } | null>(null);
  const pdfInput = useRef<HTMLInputElement>(null);
  const photoInput = useRef<HTMLInputElement>(null);
  const cameraInput = useRef<HTMLInputElement>(null);
  const extract = useServerFn(extractParcels);
  const testGroq = useServerFn(testGroqVision);
  const missingSizes = rows.filter(row => !row.size).length;
  async function runGroqTest() {
    if (!groqFiles.length || groqBusy) return;
    setGroqBusy(true);
    setGroqTest(null);
    setGroqProgress('در حال آماده‌سازی عکس‌ها…');
    setDone(false);
    setRows([]);
    setError('');
    const startedAt = Date.now();
    try {
      const images: File[] = [];
      for (const file of groqFiles) {
        if (file.type === 'application/pdf') {
          const pages = await pdfToJpegs(file, { preserveDetails });
          images.push(...pages);
        } else if (file.type.startsWith('image/') || isHeic(file)) {
          images.push(await compressPhoto(file, { preserveDetails }));
        } else {
          throw new Error(`فرمت «${file.name}» برای Groq پشتیبانی نمی‌شود.`);
        }
      }
      if (!images.length) throw new Error('هیچ عکس یا صفحه‌ای برای ارسال آماده نشد.');
      const extractedRows: Parcel[] = [];
      let totalDuration = 0;
      for (const [index, image] of images.entries()) {
        setGroqProgress(`در حال ارسال تصویر ${(index + 1).toLocaleString('fa-IR')} از ${images.length.toLocaleString('fa-IR')} به Groq…`);
        const imageDataUrl = await asDataUrl(image);
        const result = await testGroq({ data: { imageDataUrl } });
        totalDuration += result.durationMs;
        if (result.error) throw new Error(`تصویر ${index + 1} از ${images.length} (${image.name}): ${result.error}`);
        extractedRows.push(...parseParcels(result.result));
      }
      if (!extractedRows.length) throw new Error('Groq اطلاعات مرسوله‌ای از فایل‌های انتخاب‌شده استخراج نکرد.');
      setRows(extractedRows);
      setDone(true);
      setError('');
      setGroqTest({ result: '', error: '', durationMs: totalDuration || Date.now() - startedAt, model: 'qwen/qwen3.8-27b' });
      setGroqProgress('');
    } catch (failure) {
      setGroqTest({
        result: '',
        error: failure instanceof Error ? failure.message : 'آزمایش Groq ناموفق بود.',
        durationMs: Date.now() - startedAt,
        model: 'qwen/qwen3.8-27b',
      });
      setGroqProgress('');
    } finally {
      setGroqBusy(false);
    }
  }

  const makeCsvFile = () => {
    const stamp = new Date().toISOString().slice(0, 10);
    return new File([buildCsv(rows)], `parcels-${stamp}.csv`, { type: 'text/csv;charset=utf-8' });
  };
  const resetOutput = () => { setDone(false); setRows([]); };
  const addFiles = (incoming: File[]) => {
    const supported = incoming.filter(file => file.type === 'application/pdf' || file.type === 'image/jpeg' || file.type === 'image/png' || file.type === 'image/webp' || isHeic(file));
    setError(supported.length !== incoming.length ? 'فقط PDF و عکس‌های JPEG، PNG، WebP و HEIC پذیرفته می‌شوند.' : '');
    intake.add(supported); resetOutput();
  };
  async function process() {
    if (processing.current) return;
    let method: 'files' | 'text';
    try {
      if (intake.pending) throw new Error('هنوز کاهش حجم عکس‌ها تمام نشده است.');
      if (intake.failed) throw new Error('عکس‌های دارای خطا را حذف کنید.');
      method = selectInput(intake.items.length, text);
      if (text.trim()) checkText(text);
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'ورودی را بررسی کنید.'); return; }
    processing.current = true;
    setBusy(true); setError(''); setDone(false); setRows([]);
    try {
      if (method === 'text') {
        setStatus('در حال پردازش متن…');
        const result = await extract({ data: { text: checkText(text) } });
        if (result.error) throw new Error(result.error);
        setRows(result.rows.map(normalizeParcel));
      } else {
        const key = JSON.stringify([intake.sources.map(file => [file.name, file.size, file.lastModified]), preserveDetails, text.trim()]);
        let session = resume.current?.key === key ? resume.current : null;
        if (session) setStatus(`ادامه از بخش‌های ناتمام… (${session.done.size.toLocaleString('fa-IR')} از ${session.pdfs.length.toLocaleString('fa-IR')} بخش قبلاً کامل شده)`);
        else {
          setStatus('در حال آماده‌سازی فایل‌ها روی دستگاه شما…');
          const { preparePdfs } = await import('@/lib/prepare-inputs');
          session = { key, pdfs: await preparePdfs(intake.sources, setStatus, { preserveDetails }), done: new Map() };
          resume.current = session;
        }
        // Any text in the box goes to the end of every part's prompt, together with that part's page range.
        const { corrections, promptNotes } = splitParcelCorrectionNotes(text);
        const collected = await processPdfs(session.pdfs, data => extract({ data }), asDataUrl, setStatus, promptNotes ? checkText(promptNotes) : undefined, session.done);
        resume.current = null;
        setRows(applyOrderedParcelCorrections(collected, corrections));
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
        <div className="step current"><span>{intake.items.length ? <Check size={14}/> : '۱'}</span>انتخاب فایل</div><div className="step-line"/>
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
          <section className="mt-6 rounded-xl border p-4 space-y-3" aria-labelledby="groq-test-title">
            <div>
              <h3 id="groq-test-title" className="font-semibold">آزمایش مستقل Groq</h3>
              <p className="mt-1 text-xs leading-6 text-muted-foreground">چند عکس یا فایل PDF انتخاب کنید. صفحات PDF روی دستگاه به عکس تبدیل می‌شوند و تصاویر به‌ترتیب و جداگانه با همان دستور استخراج Gemini برای مدل بینایی Qwen در Groq فرستاده می‌شوند. این آزمایش روی مسیر اصلی استخراج اثری ندارد.</p>
            </div>
            <input
              type="file"
              accept="application/pdf,image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif"
              multiple
              aria-label="انتخاب چند عکس یا PDF برای آزمایش Groq"
              onChange={event => { setGroqFiles(Array.from(event.target.files ?? [])); setGroqTest(null); setGroqProgress(''); event.target.value = ''; }}
              disabled={groqBusy}
              className="block w-full text-sm file:ml-3 file:rounded-md file:border file:px-3 file:py-2 file:text-sm"
            />
            {groqFiles.length > 0 && <div className="space-y-1">
              <p className="text-xs text-muted-foreground">{groqFiles.length.toLocaleString('fa-IR')} فایل انتخاب شده</p>
              {groqFiles.map((file, index) => <p key={index} className="text-xs text-muted-foreground" dir="auto">{file.name} · {(file.size / 1024 / 1024).toFixed(2)} MB</p>)}
            </div>}
            <Button type="button" variant="outline" onClick={runGroqTest} disabled={!groqFiles.length || groqBusy}>
              {groqBusy ? <><LoaderCircle className="spin"/> در حال آزمایش Groq…</> : 'ارسال فایل‌ها به Groq'}
            </Button>
            {groqProgress && <p className="text-xs leading-6 text-muted-foreground" role="status">{groqProgress}</p>}
            {groqTest && <div className="rounded-lg bg-muted/50 p-3 space-y-2" aria-live="polite">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                <span dir="ltr">{groqTest.model}</span>
                <span>{(groqTest.durationMs / 1000).toFixed(1)} ثانیه</span>
              </div>
              {groqTest.error
                ? <p className="text-sm text-destructive leading-6">{groqTest.error}</p>
                : <p className="text-sm leading-6 text-green-700">{rows.length.toLocaleString('fa-IR')} مرسوله استخراج شد. فایل CSV در بخش «خروجی شما» آمادهٔ دانلود است.</p>}
            </div>}
          </section>
          <label className="consent"><input type="checkbox" checked={preserveDetails} disabled={busy} onChange={event => { setPreserveDetails(event.target.checked); resetOutput(); }}/><span>حفظ جزئیات نوشته‌های ریز و دست‌نویس (حجم بیشتر)</span></label>
          {intake.items.length > 0 && <div className="file-list"><div className="file-list-heading"><span>{intake.items.length.toLocaleString('fa-IR')} فایل انتخاب‌شده</span><Button variant="ghost" size="sm" disabled={busy} onClick={() => { intake.clear(); resetOutput(); }}><Trash2 size={14}/> پاک‌کردن</Button></div>{intake.items.map(item => <div className="file-row" key={item.id}><span className="file-type">{item.file.type.startsWith('image/') || isHeic(item.file) ? <ImagePlus size={19}/> : <FileText size={19}/>}</span><div><strong dir="auto">{item.file.name}</strong><span dir="ltr" className="text-xs">{item.status === 'ready' ? `${formatSize(item.file.size)} ← ${formatSize(item.outputs.reduce((sum, file) => sum + file.size, 0))}` : item.status === 'error' ? item.error : formatSize(item.file.size)}</span>{item.status === 'working' && <div className="mt-1 h-1 w-full overflow-hidden rounded bg-muted" role="progressbar" aria-label={`کاهش حجم ${item.file.name}`} aria-valuenow={item.progress} aria-valuemin={0} aria-valuemax={100}><div className="h-1 rounded bg-primary transition-all" style={{ width: `${item.progress}%` }}/></div>}</div><Button variant="ghost" size="icon" aria-label={`حذف ${item.file.name}`} disabled={busy} onClick={() => { intake.remove(item.id); resetOutput(); }}><X/></Button></div>)}</div>}
          <div className="mt-5 space-y-2">
            <label htmlFor="document-text" className="block text-sm font-medium">متن مدارک یا یادداشت وزن و سایز</label>
            <p id="document-text-help" className="text-xs text-muted-foreground leading-6">برای اصلاح وزن و سایز، در هر خط «سایز وزن» بنویسید؛ هر خط به‌ترتیب روی مرسولهٔ بعدی اعمال می‌شود. مثال: 4 1500 یعنی سایز کارتن ۴ و وزن ۱۵۰۰ گرم برای مرسولهٔ اول. خط‌های اصلاحی مستقیماً پس از استخراج اعمال می‌شوند و بر عکس اولویت دارند.</p>
            <Textarea id="document-text" aria-describedby="document-text-help" dir="auto" rows={6} value={text} disabled={busy} onChange={event => { setText(event.target.value); resetOutput(); setError(''); }} />
            <p className="text-xs text-muted-foreground">{text.length.toLocaleString('fa-IR')} از {MAX_TEXT_CHARS.toLocaleString('fa-IR')} نویسه</p>
          </div>
          <Button className="process-button" size="lg" disabled={busy || intake.pending || intake.failed} onClick={process}>{busy || intake.pending ? <LoaderCircle className="spin"/> : <Sparkles/>}{busy ? 'در حال استخراج…' : intake.pending ? 'در حال کاهش حجم عکس‌ها…' : 'استخراج و ساخت CSV'}{!busy && <ArrowLeft className="button-arrow"/>}</Button>
          {busy && <div className="processing-status" role="status"><span className="status-dot"/>{status}</div>}
          {error && <div className="error-message" role="alert">{error}</div>}
          <div className="mt-8 grid grid-cols-[1.5fr_0.8fr] gap-2">
            <Button type="button" variant="default" size="lg" className="download-button min-w-0 px-2" disabled={busy || !done} onClick={() => {
              setError('');
              try { const file = makeCsvFile(); download(file, file.name); }
              catch (failure) { setError(failure instanceof Error ? failure.message : 'ساخت فایل برای دانلود ناموفق بود.'); }
            }}><ArrowDownToLine/> دانلود CSV</Button>
            <Button type="button" variant="outline" size="lg" className="download-button min-w-0 px-2" disabled={busy || !done} onClick={() => {
              setError('');
              try {
                const file = makeCsvFile();
                download(file, file.name);
                setPendingShare(true);
                setError('');
              } catch (failure) { setError(failure instanceof Error ? failure.message : 'ساخت فایل برای اشتراک‌گذاری ناموفق بود.'); }
            }}><Share2/> شیر CSV</Button>
          </div>
          {pendingShare && <div className="mt-2 rounded-lg border p-3 text-sm leading-7" role="status">
            <strong>فایل دانلود شد.</strong>
            <p>برای ارسال، اعلان دانلود Chrome را پایین صفحهٔ گوشی باز کنید؛ یا در Chrome منوی ⋮ و سپس «دانلودها» را بزنید. کنار همین فایل، گزینهٔ اشتراک‌گذاری را انتخاب کنید.</p>
          </div>}
          <p className="privacy-note"><ShieldCheck size={15}/> فایل‌ها در این برنامه ذخیره نمی‌شوند.</p>
        </section>
        <aside className="output-section">
          <div className="section-heading"><h2><span className="section-number">02</span> خروجی شما</h2><span className="csv-badge">CSV</span></div>
          <div className="output-preview"><div className="preview-top"><span className="preview-icon"><FileText size={19}/></span><div><strong>اطلاعات مرسوله‌ها</strong><span>۷ ستون · یک ردیف برای هر مرسوله</span></div><CheckCheck size={20} className="text-primary"/></div><div className="field-list">{parcelHeaders.map((header, index) => <div key={header}><span className="field-index">{String(index + 1).padStart(2,'0')}</span><span>{header}</span><Check size={14}/></div>)}</div><div className="preview-bottom"><span>ارقام انگلیسی</span><span>وزن به گرم</span><span>UTF-8</span></div></div>
          <div className="output-status">{done ? <><span className="success-icon"><Check/></span><h3>{rows.length.toLocaleString('fa-IR')} مرسوله استخراج شد</h3><p>{rows.length ? 'فایل CSV آمادهٔ دریافت است.' : 'در این سند مرسوله‌ای پیدا نشد.'}</p></> : busy ? <><LoaderCircle className="spin output-empty-icon"/><h3>در حال بررسی مرسوله‌ها</h3><p>{status}</p></> : <><ArrowDownToLine className="output-empty-icon"/><h3>هنوز خروجی‌ای ندارید</h3><p>منتظر فایل‌های شما هستیم</p></>}</div>
          {done && missingSizes > 0 && <p role="status" className="mb-3 text-xs text-warning">{missingSizes.toLocaleString('fa-IR')} ردیف بدون سایز معتبر</p>}
          {error && <div className="error-message mt-3" role="alert">{error}</div>}
          <p className="review-note">در پیش‌نمایش، سایزهای خالی با رنگ زرد مشخص شده‌اند. اطلاعات استخراج‌شده را پیش از استفاده بررسی کنید.</p>
        </aside>
      </div>
      {rows.length > 0 && <section className="results"><div className="section-heading"><h2>پیش‌نمایش اطلاعات</h2><span>{rows.length.toLocaleString('fa-IR')} ردیف</span></div><div className="table-scroll"><table><thead><tr>{parcelHeaders.map(header => <th key={header}>{header}</th>)}</tr></thead><tbody>{rows.map((row,index) => <tr key={index}>{parcelKeys.map(key => <td key={key} dir="auto" className={key === 'size' && !row.size ? 'bg-warning-soft text-warning' : undefined} title={key === 'size' && !row.size ? 'سایز معتبر ثبت نشده' : undefined}>{row[key] || '—'}</td>)}</tr>)}</tbody></table></div></section>}
      <footer className="app-footer"><span><Package size={14}/> مرسوله <span className="footer-dot">·</span> ساده، مرتب، آمادهٔ ارسال</span><span>با قدرت Gemini <Sparkles size={13}/></span></footer>
    </main>
  </div>;
}

'use client';

import { useRouter } from 'next/navigation';
import { Camera, FileText, FileUp, Images, Loader2, PenLine, ScanLine } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { db, getSettings, uid, type Product } from '@/lib/db';
import { closeAddPurchase, useAddPurchase } from '@/lib/hooks';
import { scanBill, type ScanResult } from '@/lib/scan';
import { useGeminiKey } from '@/lib/gemini';
import { attachDocuments, tryCreateProductFolder } from '@/lib/documents';
import { findDuplicate } from '@/lib/warranty';
import { BILL_ACCEPT, IMAGE_ACCEPT, fileProblem, withMime } from '@/lib/files';
import { Dialog, closeDialogThen, confirm, toast, usePreview } from '@/components/ui/overlay';
import PurchaseForm, { draftErrors, draftToProduct, emptyDraft, type PurchaseDraft } from '@/components/warranties/PurchaseForm';
import { Button, cn } from '@/components/ui/primitives';

type Step = 'choose' | 'scanning' | 'review';

export default function AddPurchaseDialog() {
  const state = useAddPurchase();
  const open = !!state;
  const router = useRouter();
  const geminiKey = useGeminiKey();
  const [step, setStep] = useState<Step>('choose');
  const [draft, setDraft] = useState<PurchaseDraft>(emptyDraft());
  const [scanned, setScanned] = useState<Set<keyof PurchaseDraft>>(new Set());
  const [bill, setBill] = useState<File | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [showErrors, setShowErrors] = useState(false);
  const [dragging, setDragging] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const cameraInput = useRef<HTMLInputElement>(null);
  const galleryInput = useRef<HTMLInputElement>(null);
  const preview = usePreview(bill, bill?.name);

  useEffect(() => {
    if (!state) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset the flow each time it opens
    setDraft(emptyDraft());
    setScanned(new Set());
    setBill(null);
    setScanError(null);
    setShowErrors(false);
    setStep(state.mode === 'manual' ? 'review' : 'choose');
    if (state.mode === 'scan') setTimeout(() => fileInput.current?.click(), 250);
  }, [state]);

  const handleFile = async (picked?: File) => {
    if (!picked) return;
    const file = withMime(picked);
    const problem = fileProblem(file, 'bill');
    if (problem) return toast(problem, 'error');
    setBill(file);
    setScanError(null);
    setStep('scanning');
    try {
      const r = await scanBill(file);
      const filled = applyScan(r);
      setScanned(filled);
      if (!filled.size) setScanError('No details could be read from this bill. Fill them in below; the bill will still be attached.');
    } catch (e) {
      setScanError(`${(e as Error).message} The bill will still be attached to this purchase.`);
    }
    setStep('review');
  };

  const applyScan = (r: ScanResult) => {
    const filled = new Set<keyof PurchaseDraft>();
    const next = { ...draft };
    const put = <K extends keyof PurchaseDraft>(k: K, v: PurchaseDraft[K] | null | undefined) => {
      if (v === null || v === undefined || v === '' || (typeof v === 'number' && !(v > 0))) return;
      next[k] = v;
      filled.add(k);
    };
    put('name', r.productName ?? undefined);
    put('brand', r.brand ?? undefined);
    put('model', r.model ?? undefined);
    if (r.purchaseDate && /^\d{4}-\d{2}-\d{2}$/.test(r.purchaseDate)) put('purchaseDate', r.purchaseDate);
    put('price', r.price ? String(r.price) : undefined);
    put('sellerName', r.sellerName ?? undefined);
    put('invoiceNumber', r.invoiceNumber ?? undefined);
    put('warrantyMonths', r.warrantyMonths ? Math.round(r.warrantyMonths) : undefined);
    put('customerCareNumber', r.customerCareNumber ?? undefined);
    setDraft(next);
    return filled;
  };

  const save = async () => {
    if (Object.keys(draftErrors(draft)).length) return setShowErrors(true);
    const fields = draftToProduct(draft);
    const dup = findDuplicate(fields, await db.products.toArray());
    if (
      dup &&
      !(await confirm({
        title: 'This might be a duplicate',
        body: (
          <>
            <strong>{dup.name}</strong> was already added with the same {fields.invoiceNumber && dup.invoiceNumber ? 'invoice number' : 'name, date and price'}. Save another copy anyway?
          </>
        ),
        confirm: 'Save anyway',
      }))
    )
      return;

    setSaving(true);
    try {
      const settings = await getSettings();
      const now = new Date().toISOString();
      const product: Product = {
        ...fields,
        documents: [],
        reminders: (settings.defaultReminderDays ?? []).map((d) => ({
          id: uid(),
          daysBefore: d,
          time: settings.defaultReminderTime,
          enabled: true,
        })),
        status: 'active',
        claims: [],
        createdAt: now,
        updatedAt: now,
      };
      const id = await db.products.add(product);
      // Ask the browser not to evict local data under storage pressure.
      void navigator.storage?.persist?.().catch(() => undefined);
      if (bill) await attachDocuments(id, [bill], 'bill');
      else void tryCreateProductFolder(id);
      toast('Purchase saved');
      closeDialogThen(() => (closeAddPurchase(), router.push(`/purchases/view?id=${id}`)));
    } catch (e) {
      toast(`Could not save: ${(e as Error).message}`, 'error');
    } finally {
      setSaving(false);
    }
  };

  const setUpScanning = () => {
    closeDialogThen(() => (closeAddPurchase(), router.push('/settings#scanning')));
  };

  return (
    <Dialog
      open={open}
      onClose={closeAddPurchase}
      size={step === 'review' && bill ? 'xl' : 'lg'}
      title={step === 'review' ? (scanned.size ? 'Check the details' : 'Add purchase') : 'Add purchase'}
      description={
        step === 'review' && scanned.size
          ? 'Scanned fields are marked. Correct anything that was read wrong before saving.'
          : step === 'choose'
            ? 'Scan the bill to fill in details automatically, or type them yourself.'
            : undefined
      }
      footer={
        step === 'review' && (
          <>
            <Button variant="ghost" onClick={closeAddPurchase}>
              Cancel
            </Button>
            <Button onClick={save} loading={saving}>
              Save purchase
            </Button>
          </>
        )
      }
    >
      <input ref={fileInput} type="file" accept={BILL_ACCEPT} hidden onChange={(e) => (void handleFile(e.target.files?.[0]), (e.target.value = ''))} />
      <input ref={galleryInput} type="file" accept={IMAGE_ACCEPT} hidden onChange={(e) => (void handleFile(e.target.files?.[0]), (e.target.value = ''))} />
      <input ref={cameraInput} type="file" accept="image/*" capture="environment" hidden onChange={(e) => (void handleFile(e.target.files?.[0]), (e.target.value = ''))} />

      {step === 'choose' && (
        <div className="flex flex-col gap-3 pb-2">
          <div
            onDragOver={(e) => (e.preventDefault(), setDragging(true))}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              void handleFile(e.dataTransfer.files[0]);
            }}
            className={cn(
              'flex flex-col items-center rounded-2xl border-2 border-dashed px-6 py-10 text-center transition-colors',
              dragging ? 'border-focus bg-focus/5' : 'border-line-strong',
            )}
          >
            <div className="mb-4 flex size-14 items-center justify-center rounded-2xl bg-ink text-paper">
              <ScanLine className="size-7" />
            </div>
            <h3 className="font-display text-lg font-semibold">Scan a bill</h3>
            <p className="mt-1 max-w-sm text-sm text-muted">
              Drop it here or pick one below. Product, date, price, seller and invoice number are read for you to check.
            </p>
            <div className="mt-5 grid w-full max-w-md grid-cols-1 gap-2 sm:grid-cols-2">
              <Button variant="secondary" icon={<Camera className="size-4" />} onClick={() => cameraInput.current?.click()} className="sm:hidden">
                Take photo
              </Button>
              <Button icon={<Images className="size-4" />} onClick={() => galleryInput.current?.click()}>
                Choose from gallery
              </Button>
              <Button variant="secondary" icon={<FileUp className="size-4" />} onClick={() => fileInput.current?.click()}>
                Upload PDF or file
              </Button>
            </div>
            <p className="mt-4 text-xs text-muted">JPG, PNG, HEIC, WEBP, GIF or PDF, up to 50 MB.</p>
            {!geminiKey && (
              <p className="mt-3 text-xs text-muted">
                <button onClick={setUpScanning} className="font-medium text-ink underline underline-offset-2">Add your free Gemini key</button> to have details read automatically. Without it, the bill is still attached.
              </p>
            )}
          </div>
          <button
            onClick={() => setStep('review')}
            className="flex items-center gap-4 rounded-2xl border border-line bg-surface p-4 text-left transition-colors hover:border-line-strong"
          >
            <div className="flex size-10 items-center justify-center rounded-xl bg-surface-2 text-ink-2">
              <PenLine className="size-5" />
            </div>
            <div>
              <div className="font-medium">Enter details yourself</div>
              <div className="text-sm text-muted">Works offline. You can attach the bill afterwards.</div>
            </div>
          </button>
        </div>
      )}

      {step === 'scanning' && (
        <div className="flex flex-col items-center py-14 text-center">
          <div className="relative mb-6 h-40 w-32 overflow-hidden rounded-xl border border-line bg-surface-2">
            {preview.url && preview.kind === 'image' && <img src={preview.url} alt="" className="size-full object-cover opacity-80" />}
            <div className="absolute inset-x-0 h-0.5 animate-[scan_1.6s_ease-in-out_infinite] bg-covered shadow-[0_0_12px_var(--covered)]" />
          </div>
          <div className="flex items-center gap-2 font-medium">
            <Loader2 className="size-4 animate-spin" /> Reading your bill
          </div>
          <p className="mt-1 text-sm text-muted">This takes a few seconds.</p>
          <style>{`@keyframes scan{0%{top:0}50%{top:100%}100%{top:0}}`}</style>
        </div>
      )}

      {step === 'review' && (
        <div className={cn(bill && 'grid gap-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]')}>
          {bill && (
            <div className="lg:sticky lg:top-0 lg:self-start">
              <div className="overflow-hidden rounded-2xl border border-line bg-surface-2">
                {preview.url && preview.kind === 'image' ? (
                  <img src={preview.url} alt="Uploaded bill" className="max-h-[60dvh] w-full object-contain" />
                ) : preview.url && preview.kind === 'pdf' ? (
                  <iframe src={preview.url} title="Uploaded bill" className="h-[60dvh] w-full" />
                ) : (
                  <div className="flex h-40 flex-col items-center justify-center gap-2 px-4 text-center text-sm text-muted">
                    <FileText className="size-6" />
                    <span className="max-w-full truncate">{bill.name}</span>
                    {preview.kind === 'none' && <span className="text-xs">Preview isn&apos;t available in this browser. The original file is kept.</span>}
                  </div>
                )}
              </div>
              <p className="mt-2 text-xs text-muted">Attached to this purchase as a bill scan.</p>
            </div>
          )}
          <div>
            {scanError && <p className="mb-5 rounded-xl bg-expiring-soft px-4 py-3 text-sm text-ink-2">{scanError}</p>}
            <PurchaseForm draft={draft} onChange={setDraft} scanned={scanned} showErrors={showErrors} />
          </div>
        </div>
      )}
    </Dialog>
  );
}

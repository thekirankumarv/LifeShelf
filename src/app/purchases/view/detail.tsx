'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { addMonths, format } from 'date-fns';
import { ArrowLeft, CalendarPlus, ClipboardCheck, ExternalLink, MoreHorizontal, Pencil, Phone, Trash2 } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { db, uid, type Claim } from '@/lib/db';
import { formatMoney, useNow, useProduct, type ProductView } from '@/lib/hooks';
import { calcExpiry, describeLeft, formatDuration, parseDay, toDay } from '@/lib/warranty';
import { syncProductFolderName } from '@/lib/documents';
import Lifeline from '@/components/warranties/Lifeline';
import DocumentsPanel from '@/components/warranties/DocumentsPanel';
import RemindersPanel from '@/components/warranties/RemindersPanel';
import PurchaseForm, { Chip, draftErrors, draftFromProduct, draftToProduct, type PurchaseDraft } from '@/components/warranties/PurchaseForm';
import { Dialog, MenuBackdrop, confirm, toast } from '@/components/ui/overlay';
import { Button, EmptyState, Field, IconButton, Input, Panel, Select, StatusBadge, STATUS_TONE, Textarea, cn } from '@/components/ui/primitives';

export default function PurchaseDetail() {
  const params = useSearchParams();
  const id = params.get('id');
  const product = useProduct(Number(id));
  const now = useNow();
  const [dialog, setDialog] = useState<'edit' | 'extend' | 'claim' | null>(params.get('edit') ? 'edit' : null);
  const [menu, setMenu] = useState(false);
  const router = useRouter();

  if (product === undefined) return <div className="h-96" />;
  if (product === null)
    return (
      <EmptyState
        icon={<ArrowLeft className="size-6" />}
        title="This purchase doesn't exist"
        body="It may have been deleted, or the link is from another device."
        action={<Link href="/purchases"><Button variant="secondary">Back to purchases</Button></Link>}
      />
    );

  const tone = STATUS_TONE[product.derived];

  const remove = async () => {
    const synced = product.documents.some((d) => d.driveFileId);
    if (!(await confirm({
      title: `Delete ${product.name}?`,
      body: synced
        ? 'The purchase is removed from this device. Its Drive folder and documents stay in your Drive unless you delete them there.'
        : 'The purchase and its details are removed from this device.',
      confirm: 'Delete purchase',
      danger: true,
    }))) return;
    await db.transaction('rw', db.products, db.pendingUploads, async () => {
      await db.pendingUploads.where('productId').equals(product.id!).delete();
      await db.products.delete(product.id!);
    });
    toast('Purchase deleted');
    router.push('/purchases');
  };

  const markClaimed = async (claimed: boolean) => {
    await db.products.update(product.id!, {
      status: claimed ? 'claimed' : product.originalExpiryDate ? 'extended' : 'active',
      updatedAt: new Date().toISOString(),
    });
    toast(claimed ? 'Marked as claimed' : 'Claim status cleared');
  };

  const big = product.derived === 'claimed' ? 'Claimed' : describeLeft(product.expiryDate, now);

  return (
    <div>
      <Link href="/purchases" className="mb-6 inline-flex items-center gap-1.5 text-sm font-medium text-muted hover:text-ink">
        <ArrowLeft className="size-4" />
        Warranties
      </Link>

      <header className="mb-8 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <StatusBadge status={product.derived} />
            {product.category && <span className="rounded-full bg-surface-2 px-2.5 py-0.5 text-xs font-medium text-ink-2">{product.category}</span>}
          </div>
          <h1 className="font-display text-[32px] leading-[1.1] font-semibold tracking-[-0.02em] break-words sm:text-[40px]">{product.name}</h1>
          {(product.brand || product.model) && <p className="mt-1.5 text-[15px] text-muted">{[product.brand, product.model].filter(Boolean).join(' ')}</p>}
        </div>
        <div className="relative flex gap-2">
          <Button variant="secondary" icon={<Pencil className="size-4" />} onClick={() => setDialog('edit')}>Edit</Button>
          <IconButton label="More actions" className="size-10 rounded-xl border border-line-strong bg-surface" onClick={() => setMenu((m) => !m)} aria-expanded={menu}>
            <MoreHorizontal className="size-5" />
          </IconButton>
          {menu && (
            <>
              <MenuBackdrop onClose={() => setMenu(false)} />
              <div className="absolute top-full right-0 z-[51] mt-2 w-56 rounded-xl border border-line bg-surface p-1 shadow-float" onClick={() => setMenu(false)}>
                <Item icon={<CalendarPlus className="size-4" />} onClick={() => setDialog('extend')}>Extend warranty</Item>
                <Item icon={<ClipboardCheck className="size-4" />} onClick={() => setDialog('claim')}>Record a claim</Item>
                {product.status === 'claimed' && <Item icon={<ClipboardCheck className="size-4" />} onClick={() => markClaimed(false)}>Clear claimed status</Item>}
                <Item icon={<Trash2 className="size-4" />} onClick={remove} danger>Delete purchase</Item>
              </div>
            </>
          )}
        </div>
      </header>

      <Panel className="mb-6 p-6 sm:p-8">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
          <div>
            <div className={cn('font-display text-4xl font-semibold tracking-[-0.02em] tabular sm:text-5xl', tone.text)}>{big}</div>
            <p className="mt-1.5 text-[15px] text-muted">
              {formatDuration(product.warrantyDurationMonths)} warranty
              {product.originalExpiryDate && product.originalExpiryDate !== product.expiryDate && ', extended'}
              {product.derived === 'expired' ? `, ended ${format(parseDay(product.expiryDate), 'MMMM d, yyyy')}` : `, covered through ${format(parseDay(product.expiryDate), 'MMMM d, yyyy')}`}
            </p>
          </div>
          {product.derived !== 'claimed' && product.derived !== 'expired' && (
            <Button variant="ghost" size="sm" icon={<CalendarPlus className="size-4" />} onClick={() => setDialog('extend')}>
              Bought an extension?
            </Button>
          )}
        </div>
        <Lifeline product={product} status={product.derived} size="lg" now={now} />
      </Panel>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
        <div className="flex flex-col gap-6">
          <DocumentsPanel product={product} />
          <RemindersPanel product={product} />
          <ClaimsPanel product={product} onAdd={() => setDialog('claim')} />
        </div>
        <div className="flex flex-col gap-6">
          <Panel className="p-5 sm:p-6">
            <h2 className="mb-3 font-display text-lg font-semibold tracking-tight">Details</h2>
            <dl className="divide-y divide-line text-sm">
              <Row label="Purchased">{format(parseDay(product.purchaseDate), 'MMMM d, yyyy')}</Row>
              <Row label="Price">{product.price ? formatMoney(product.price) : null}</Row>
              <Row label="Seller">{product.sellerName}</Row>
              <Row label="Invoice number">{product.invoiceNumber}</Row>
              <Row label="Brand">{product.brand}</Row>
              <Row label="Model">{product.model}</Row>
            </dl>
          </Panel>

          <Panel className="p-5 sm:p-6">
            <h2 className="mb-3 font-display text-lg font-semibold tracking-tight">When something goes wrong</h2>
            {product.customerCareNumber || product.serviceCenterDetails || product.claimInstructions || product.warrantyTerms ? (
              <div className="flex flex-col gap-4 text-sm">
                {product.customerCareNumber && (
                  <a href={`tel:${product.customerCareNumber.replace(/[^\d+]/g, '')}`} className="flex items-center gap-3 rounded-xl bg-covered-soft px-4 py-3 font-medium text-covered transition-opacity hover:opacity-90">
                    <Phone className="size-4" />
                    Call {product.customerCareNumber}
                  </a>
                )}
                <Block label="Service centre">{product.serviceCenterDetails}</Block>
                <Block label="How to claim">{product.claimInstructions}</Block>
                <Block label="Warranty terms">{product.warrantyTerms}</Block>
              </div>
            ) : (
              <p className="text-sm text-muted">
                Add the customer care number and claim steps now, so they&apos;re here when you need them.{' '}
                <button className="font-medium text-ink underline-offset-2 hover:underline" onClick={() => setDialog('edit')}>Add claim details</button>
              </p>
            )}
          </Panel>

          {product.notes && (
            <Panel className="p-5 sm:p-6">
              <h2 className="mb-2 font-display text-lg font-semibold tracking-tight">Notes</h2>
              <p className="text-sm leading-relaxed whitespace-pre-wrap text-ink-2">{product.notes}</p>
            </Panel>
          )}

          {product.driveFolderId && (
            <a
              href={`https://drive.google.com/drive/folders/${encodeURIComponent(product.driveFolderId)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 self-start text-sm font-medium text-muted hover:text-ink"
            >
              Open this purchase&apos;s Drive folder <ExternalLink className="size-3.5" />
            </a>
          )}
        </div>
      </div>

      <EditDialog product={product} open={dialog === 'edit'} onClose={() => (setDialog(null), params.get('edit') && router.replace(`/purchases/view?id=${id}`, { scroll: false }))} />
      <ExtendDialog product={product} open={dialog === 'extend'} onClose={() => setDialog(null)} />
      <ClaimDialog product={product} open={dialog === 'claim'} onClose={() => setDialog(null)} />
    </div>
  );
}

function Item({ icon, children, onClick, danger }: { icon: ReactNode; children: ReactNode; onClick: () => void; danger?: boolean }) {
  return (
    <button onClick={onClick} className={cn('flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm hover:bg-surface-2', danger ? 'text-expired' : 'text-ink')}>
      {icon}
      {children}
    </button>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex justify-between gap-4 py-2.5">
      <dt className="text-muted">{label}</dt>
      <dd className={cn('text-right font-medium tabular', !children && 'font-normal text-muted/60')}>{children || 'Not added'}</dd>
    </div>
  );
}

function Block({ label, children }: { label: string; children?: string }) {
  if (!children) return null;
  return (
    <div>
      <div className="mb-1 text-[13px] text-muted">{label}</div>
      <p className="leading-relaxed whitespace-pre-wrap text-ink-2">{children}</p>
    </div>
  );
}

function EditDialog({ product, open, onClose }: { product: ProductView; open: boolean; onClose: () => void }) {
  const [draft, setDraft] = useState<PurchaseDraft>(() => draftFromProduct(product));
  const [showErrors, setShowErrors] = useState(false);
  const [lastOpen, setLastOpen] = useState(open);
  if (open !== lastOpen) {
    setLastOpen(open);
    if (open) {
      setDraft(draftFromProduct(product));
      setShowErrors(false);
    }
  }

  const save = async () => {
    if (Object.keys(draftErrors(draft)).length) return setShowErrors(true);
    const fields = draftToProduct(draft);
    const sameTerm = draft.purchaseDate === product.purchaseDate && draft.warrantyMonths === product.warrantyDurationMonths;
    // Keep an extension unless the base warranty itself changed.
    const keepExtension = sameTerm && product.originalExpiryDate;
    await db.products.update(product.id!, {
      ...fields,
      expiryDate: keepExtension ? product.expiryDate : fields.expiryDate,
      originalExpiryDate: keepExtension ? product.originalExpiryDate : undefined,
      status: product.status === 'claimed' ? 'claimed' : keepExtension ? 'extended' : 'active',
      updatedAt: new Date().toISOString(),
    });
    if (fields.name !== product.name) void syncProductFolderName(product.id!);
    toast('Changes saved');
    onClose();
  };

  return (
    <Dialog open={open} onClose={onClose} title={`Edit ${product.name}`} size="lg" footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button onClick={save}>Save changes</Button></>}>
      <PurchaseForm draft={draft} onChange={setDraft} showErrors={showErrors} />
    </Dialog>
  );
}

function ExtendDialog({ product, open, onClose }: { product: ProductView; open: boolean; onClose: () => void }) {
  const [months, setMonths] = useState(12);
  const [customDate, setCustomDate] = useState('');
  const base = parseDay(product.expiryDate) < new Date() ? new Date() : parseDay(product.expiryDate);
  const newExpiry = customDate || toDay(addMonths(base, months));

  const save = async () => {
    if (newExpiry <= product.expiryDate) return toast('The new end date must be after the current one.', 'error');
    await db.products.update(product.id!, {
      expiryDate: newExpiry,
      originalExpiryDate: product.originalExpiryDate ?? product.expiryDate,
      status: product.status === 'claimed' ? 'claimed' : 'extended',
      updatedAt: new Date().toISOString(),
    });
    toast(`Coverage extended to ${format(parseDay(newExpiry), 'MMM d, yyyy')}`);
    onClose();
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Extend warranty"
      description="For extended warranties or protection plans you bought later. Your reminders follow the new end date."
      size="sm"
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button onClick={save}>Extend coverage</Button></>}
    >
      <div className="flex flex-col gap-5">
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Extension length">
          {[6, 12, 24, 36].map((m) => (
            <Chip key={m} active={!customDate && months === m} onClick={() => (setCustomDate(''), setMonths(m))}>+{formatDuration(m)}</Chip>
          ))}
        </div>
        <Field label="Or pick the new end date">
          {(id) => <Input id={id} type="date" min={toDay(new Date())} value={customDate} onChange={(e) => setCustomDate(e.target.value)} />}
        </Field>
        <p className="rounded-xl bg-extended-soft px-4 py-3 text-sm text-ink-2">
          Covered until <strong className="text-extended">{format(parseDay(newExpiry), 'MMMM d, yyyy')}</strong>
          {product.originalExpiryDate && <span className="text-muted">. Original end date {format(parseDay(product.originalExpiryDate), 'MMM d, yyyy')}.</span>}
        </p>
        {product.originalExpiryDate && (
          <button
            className="self-start text-sm font-medium text-muted hover:text-ink"
            onClick={async () => {
              await db.products.update(product.id!, {
                expiryDate: calcExpiry(product.purchaseDate, product.warrantyDurationMonths),
                originalExpiryDate: undefined,
                status: product.status === 'claimed' ? 'claimed' : 'active',
              });
              toast('Extension removed');
              onClose();
            }}
          >
            Remove extension
          </button>
        )}
      </div>
    </Dialog>
  );
}

function ClaimDialog({ product, open, onClose }: { product: ProductView; open: boolean; onClose: () => void }) {
  const [claim, setClaim] = useState<Claim>({ id: '', date: toDay(new Date()), description: '', reference: '', outcome: 'open' });
  const [markClaimed, setMarkClaimed] = useState(true);

  const save = async () => {
    if (!claim.description.trim()) return toast('Describe what the claim is for.', 'error');
    await db.products.update(product.id!, {
      claims: [...(product.claims ?? []), { ...claim, id: uid(), description: claim.description.trim() }],
      status: markClaimed ? 'claimed' : product.status,
      updatedAt: new Date().toISOString(),
    });
    toast('Claim recorded');
    setClaim({ id: '', date: toDay(new Date()), description: '', reference: '', outcome: 'open' });
    onClose();
  };

  return (
    <Dialog open={open} onClose={onClose} title="Record a claim" size="sm" footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button onClick={save}>Save claim</Button></>}>
      <div className="flex flex-col gap-4">
        <Field label="What happened">{(id) => <Textarea id={id} autoFocus value={claim.description} onChange={(e) => setClaim({ ...claim, description: e.target.value })} placeholder="e.g. Screen stopped turning on, sent for repair" />}</Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Date">{(id) => <Input id={id} type="date" value={claim.date} onChange={(e) => setClaim({ ...claim, date: e.target.value })} />}</Field>
          <Field label="Claim reference">{(id) => <Input id={id} value={claim.reference} onChange={(e) => setClaim({ ...claim, reference: e.target.value })} />}</Field>
        </div>
        <Field label="Outcome">
          {(id) => (
            <Select id={id} value={claim.outcome} onChange={(e) => setClaim({ ...claim, outcome: e.target.value as Claim['outcome'] })}>
              <option value="open">In progress</option>
              <option value="resolved">Resolved</option>
              <option value="rejected">Rejected</option>
            </Select>
          )}
        </Field>
        <label className="flex items-center gap-2.5 text-sm">
          <input type="checkbox" checked={markClaimed} onChange={(e) => setMarkClaimed(e.target.checked)} className="size-4 accent-[var(--claimed)]" />
          Mark this warranty as claimed (stops reminders)
        </label>
      </div>
    </Dialog>
  );
}

const OUTCOME: Record<NonNullable<Claim['outcome']>, string> = { open: 'In progress', resolved: 'Resolved', rejected: 'Rejected' };

function ClaimsPanel({ product, onAdd }: { product: ProductView; onAdd: () => void }) {
  const claims = [...(product.claims ?? [])].sort((a, b) => b.date.localeCompare(a.date));
  if (!claims.length) return null;
  const setOutcome = (id: string, outcome: Claim['outcome']) =>
    db.products.update(product.id!, { claims: product.claims!.map((c) => (c.id === id ? { ...c, outcome } : c)) });
  const remove = async (c: Claim) => {
    if (await confirm({ title: 'Delete this claim record?', confirm: 'Delete', danger: true }))
      await db.products.update(product.id!, { claims: product.claims!.filter((x) => x.id !== c.id) });
  };
  return (
    <Panel className="p-5 sm:p-6">
      <div className="mb-4 flex items-center justify-between">
        <h2 className="font-display text-lg font-semibold tracking-tight">Claim history</h2>
        <Button variant="ghost" size="sm" onClick={onAdd}>Add claim</Button>
      </div>
      <ol className="relative ml-1.5 border-l border-line-strong">
        {claims.map((c) => (
          <li key={c.id} className="relative pb-5 pl-6 last:pb-0">
            <span className="absolute top-1.5 -left-[5px] size-2.5 rounded-full bg-claimed" />
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="text-sm font-medium">{format(parseDay(c.date), 'MMM d, yyyy')}{c.reference && <span className="font-normal text-muted">, ref {c.reference}</span>}</span>
              <div className="flex items-center gap-1">
                <Select aria-label="Claim outcome" value={c.outcome ?? 'open'} onChange={(e) => setOutcome(c.id, e.target.value as Claim['outcome'])} className="h-8 w-auto py-0 pr-8 text-xs">
                  {Object.entries(OUTCOME).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </Select>
                <IconButton label="Delete claim" onClick={() => remove(c)} className="size-8"><Trash2 className="size-3.5" /></IconButton>
              </div>
            </div>
            <p className="mt-1 text-sm whitespace-pre-wrap text-ink-2">{c.description}</p>
          </li>
        ))}
      </ol>
    </Panel>
  );
}

'use client';

import { addMonths, format, parseISO } from 'date-fns';
import { Camera, Images, ShieldCheck, X } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { db, type Item, type ItemSection } from '@/lib/db';
import { closeItemDialog, openAddPurchase, openItemDialog, useItemDialog, useItems } from '@/lib/hooks';
import { PACK_UNITS, SECTIONS, SECTION_LIST, STORAGE_PLACES, addItemImages, removeItemImage, saveItem } from '@/lib/items';
import { itemErrors } from '@/lib/item-rules';
import { syncPendingUploads } from '@/lib/documents';
import { IMAGE_ACCEPT, fileProblem, withMime } from '@/lib/files';
import { Dialog, closeDialogThen, toast, usePreview } from '@/components/ui/overlay';
import { Button, Field, IconButton, Input, Select, Textarea, cn } from '@/components/ui/primitives';
import { Chip } from '@/components/warranties/PurchaseForm';

interface ItemDraft {
  name: string;
  brand: string;
  category: string;
  purchaseDate: string;
  manufactureDate: string;
  expiryDate: string;
  quantity: string;
  unit: string;
  packSize: string;
  packUnit: string;
  strength: string;
  batchNumber: string;
  prescribedFor: string;
  dosage: string;
  storage: string;
  notes: string;
}

const today = () => format(new Date(), 'yyyy-MM-dd');

const emptyDraft = (section: ItemSection): ItemDraft => ({
  name: '',
  brand: '',
  category: '',
  purchaseDate: today(),
  manufactureDate: '',
  expiryDate: '',
  quantity: '1',
  unit: SECTIONS[section].units[0],
  packSize: '',
  packUnit: 'ml',
  strength: '',
  batchNumber: '',
  prescribedFor: '',
  dosage: '',
  storage: SECTIONS[section].fields.storage ? 'Pantry' : '',
  notes: '',
});

const fromItem = (i: Item): ItemDraft => ({
  name: i.name,
  brand: i.brand ?? '',
  category: i.category ?? '',
  purchaseDate: i.purchaseDate ?? '',
  manufactureDate: i.manufactureDate ?? '',
  expiryDate: i.expiryDate,
  quantity: String(i.quantity),
  unit: i.unit ?? '',
  packSize: i.packSize ? String(i.packSize) : '',
  packUnit: i.packUnit ?? 'ml',
  strength: i.strength ?? '',
  batchNumber: i.batchNumber ?? '',
  prescribedFor: i.prescribedFor ?? '',
  dosage: i.dosage ?? '',
  storage: i.storage ?? '',
  notes: i.notes ?? '',
});

const opt = (s: string) => s.trim() || undefined;

const BEST_BEFORE = [6, 12, 18, 24, 36];

const checkable = (d: ItemDraft) => ({
  ...d,
  quantity: Number(d.quantity),
  purchaseDate: d.purchaseDate || undefined,
  manufactureDate: d.manufactureDate || undefined,
});

// Android can kill the page while the camera app is open; the form comes back from here on reload.
const DRAFT_KEY = 'mw.itemDraft';
type SavedDraft = { section: ItemSection; editId?: number; draft: ItemDraft };
const readSaved = (): SavedDraft | null => {
  try {
    return JSON.parse(sessionStorage.getItem(DRAFT_KEY) ?? 'null');
  } catch {
    return null;
  }
};
const clearSaved = () => {
  try {
    sessionStorage.removeItem(DRAFT_KEY);
  } catch {}
};

/** Add/edit for medicines and groceries, plus the "what are you adding?" chooser. Mounted once in Providers. */
export default function ItemDialog() {
  const state = useItemDialog();
  useEffect(() => {
    const saved = readSaved();
    if (saved) openItemDialog(saved.section, saved.editId);
  }, []);
  if (!state) return null;
  if (!state.section) return <AddChooser />;
  return <ItemEditor key={`${state.section}-${state.editId ?? 'new'}`} section={state.section} editId={state.editId} />;
}

function AddChooser() {
  const choose = (target: 'warranty' | ItemSection) => {
    if (target === 'warranty') {
      closeItemDialog();
      return openAddPurchase();
    }
    openItemDialog(target);
  };
  const options: { key: 'warranty' | ItemSection; icon: ReactNode; title: string; body: string; tone: string }[] = [
    { key: 'warranty', icon: <ShieldCheck className="size-5" />, title: 'Purchase with warranty', body: 'Appliances, electronics, vehicles. Scan the bill to fill it in.', tone: 'bg-extended-soft text-extended' },
    ...SECTION_LIST.map(({ section, icon: Icon, kind, chooserBody, tone }) => ({ key: section, icon: <Icon className="size-5" />, title: kind, body: chooserBody, tone })),
  ];
  return (
    <Dialog open onClose={closeItemDialog} title="What are you adding?" size="md">
      <div className="flex flex-col gap-2 pb-2">
        {options.map((o) => (
          <button
            key={o.key}
            onClick={() => choose(o.key)}
            className="flex items-center gap-4 rounded-2xl border border-line bg-surface p-4 text-left transition-colors hover:border-line-strong hover:bg-surface-2"
          >
            <span className={cn('flex size-11 shrink-0 items-center justify-center rounded-xl', o.tone)}>{o.icon}</span>
            <span>
              <span className="block font-medium">{o.title}</span>
              <span className="block text-sm text-muted">{o.body}</span>
            </span>
          </button>
        ))}
      </div>
    </Dialog>
  );
}

function ItemEditor({ section, editId }: { section: ItemSection; editId?: number }) {
  const cfg = SECTIONS[section];
  const [restored] = useState(() => {
    const saved = readSaved();
    return saved && saved.section === section && saved.editId === editId ? saved.draft : null;
  });
  const [draft, setDraft] = useState<ItemDraft>(() => ({ ...emptyDraft(section), ...restored }));
  const [existing, setExisting] = useState<Item | null>(null);
  const [staged, setStaged] = useState<File[]>([]);
  const [showErrors, setShowErrors] = useState(false);
  const [saving, setSaving] = useState(false);
  const gallery = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  const pathname = usePathname();
  const router = useRouter();

  useEffect(() => {
    if (!editId) return;
    void db.items.get(editId).then((i) => {
      if (!i) return;
      setExisting(i);
      if (!restored) setDraft(fromItem(i));
    });
  }, [editId, restored]);

  useEffect(() => {
    if (restored) toast('Your details were kept, but the photo did not come through. Add it again.');
  }, [restored]);
  useEffect(() => {
    try {
      sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ section, editId, draft } satisfies SavedDraft));
    } catch {}
  }, [section, editId, draft]);
  // Runs on a normal close or save, not when the OS kills the page.
  useEffect(() => clearSaved, []);

  const set = <K extends keyof ItemDraft>(k: K, v: ItemDraft[K]) => setDraft((d) => ({ ...d, [k]: v }));
  const [bestBefore, setBestBefore] = useState('');
  const fillExpiry = (months: string, made: string) => {
    if (Number(months) > 0 && made) set('expiryDate', format(addMonths(parseISO(made), Number(months)), 'yyyy-MM-dd'));
  };
  const applyBestBefore = (months: string) => {
    setBestBefore(months);
    fillExpiry(months, draft.manufactureDate);
  };
  const setManufactured = (made: string) => {
    set('manufactureDate', made);
    fillExpiry(bestBefore, made);
  };
  const sectionItems = useItems(section);
  // The current value is listed too, so a just-typed or restored type stays selected.
  const categoryOptions = [...new Set([...cfg.categories, ...[...(sectionItems ?? []).map((i) => i.category), draft.category].map((c) => c?.trim()).filter((c): c is string => !!c)])];
  // Native <select> instead of a <datalist>: Android shows a datalist as a filtered popup, so after one pick only that option is left.
  const [ownCategory, setOwnCategory] = useState(false);
  const errors = showErrors
    ? itemErrors(checkable(draft))
    : {};
  const err = (k: string) => (errors[k] ? <span className="text-expired">{errors[k]}</span> : undefined);

  const addFiles = (list: FileList | null) => {
    const files = [...(list ?? [])].map(withMime);
    const bad = files.map((f) => fileProblem(f, 'bill')).find(Boolean);
    if (bad) toast(bad, 'error');
    setStaged((s) => [...s, ...files.filter((f) => !fileProblem(f, 'bill') && f.type !== 'application/pdf')].slice(0, 10));
  };

  const save = async () => {
    const quantity = Number(draft.quantity);
    const problems = itemErrors(checkable(draft));
    if (Object.keys(problems).length) return setShowErrors(true);
    setSaving(true);
    try {
      const fields = {
        section,
        name: draft.name.trim(),
        brand: opt(draft.brand),
        category: opt(draft.category),
        purchaseDate: opt(draft.purchaseDate),
        manufactureDate: opt(draft.manufactureDate),
        expiryDate: draft.expiryDate,
        quantity,
        unit: opt(draft.unit),
        packSize: Number(draft.packSize) || undefined,
        packUnit: Number(draft.packSize) ? draft.packUnit : undefined,
        strength: cfg.fields.medical ? opt(draft.strength) : undefined,
        batchNumber: cfg.fields.medical ? opt(draft.batchNumber) : undefined,
        prescribedFor: cfg.fields.medical ? opt(draft.prescribedFor) : undefined,
        dosage: cfg.fields.medical ? opt(draft.dosage) : undefined,
        storage: cfg.fields.storage ? opt(draft.storage) : undefined,
        notes: opt(draft.notes),
      };
      const id = await saveItem(fields, editId);
      if (staged.length) await addItemImages(id, staged);
      void syncPendingUploads();
      void navigator.storage?.persist?.().catch(() => undefined);
      toast(editId ? 'Changes saved' : `${draft.name.trim()} added`);
      const goToSection = !editId && !pathname.startsWith(cfg.path);
      closeDialogThen(() => (closeItemDialog(), goToSection && router.push(cfg.path)));
    } catch (e) {
      toast(`Could not save: ${(e as Error).message}`, 'error');
    } finally {
      setSaving(false);
    }
  };

  const isMed = !!cfg.fields.medical;

  return (
    <Dialog
      open
      onClose={saving ? () => undefined : closeItemDialog}
      size="lg"
      title={editId ? `Edit ${existing?.name ?? cfg.noun}` : cfg.addTitle}
      description={editId ? undefined : cfg.addHint}
      footer={
        <>
          <Button variant="ghost" onClick={closeItemDialog} disabled={saving}>Cancel</Button>
          <Button onClick={save} loading={saving}>{editId ? 'Save changes' : isMed ? 'Save medicine' : `Save ${cfg.noun}`}</Button>
        </>
      }
    >
      {/* Locks every field and photo button while saving. */}
      <fieldset disabled={saving} className="contents">
      <div className="flex flex-col gap-7">
        <Group title={cfg.kind}>
          <Field label="Name" hint={err('name')}>
            {(id) => <Input id={id} autoFocus value={draft.name} onChange={(e) => set('name', e.target.value)} placeholder={isMed ? 'e.g. Paracetamol' : cfg.section === 'care' ? 'e.g. Vitamin C face serum' : 'e.g. Basmati rice'} aria-invalid={!!errors.name} />}
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label={cfg.brandLabel}>
              {(id) => <Input id={id} value={draft.brand} onChange={(e) => set('brand', e.target.value)} />}
            </Field>
            <Field label={cfg.categoryLabel}>
              {(id) => (
                ownCategory ? (
                  <Input id={id} autoFocus value={draft.category} onChange={(e) => set('category', e.target.value)} onBlur={() => setOwnCategory(false)} placeholder="Type your own" autoComplete="off" />
                ) : (
                  <Select id={id} value={draft.category.trim()} onChange={(e) => (e.target.value === '__own' ? (set('category', ''), setOwnCategory(true)) : set('category', e.target.value))}>
                    <option value="">None</option>
                    {categoryOptions.map((c) => <option key={c}>{c}</option>)}
                    <option value="__own">Type your own…</option>
                  </Select>
                )
              )}
            </Field>
          </div>
          {isMed ? (
            <div className="grid grid-cols-2 gap-3">
              <Field label="Strength">{(id) => <Input id={id} value={draft.strength} onChange={(e) => set('strength', e.target.value)} placeholder="e.g. 500 mg" />}</Field>
              <Field label="Batch number">{(id) => <Input id={id} value={draft.batchNumber} onChange={(e) => set('batchNumber', e.target.value)} />}</Field>
            </div>
          ) : cfg.fields.storage && (
            <Field label="Kept in">
              {(id) => (
                <Select id={id} value={draft.storage} onChange={(e) => set('storage', e.target.value)}>
                  {STORAGE_PLACES.map((p) => <option key={p}>{p}</option>)}
                </Select>
              )}
            </Field>
          )}
        </Group>

        <Group title="Quantity">
          <div className="grid grid-cols-2 gap-3">
            <Field label="How many" hint={err('quantity')}>
              {(id) => <Input id={id} inputMode="decimal" value={draft.quantity} onChange={(e) => set('quantity', e.target.value.replace(/[^\d.]/g, ''))} className="tabular" aria-invalid={!!errors.quantity} />}
            </Field>
            <Field label="Unit">
              {(id) => (
                <Select id={id} value={draft.unit} onChange={(e) => set('unit', e.target.value)}>
                  {[...new Set([draft.unit, ...cfg.units])].filter(Boolean).map((u) => <option key={u}>{u}</option>)}
                </Select>
              )}
            </Field>
            <Field label="Size of each" hint="Optional">
              {(id) => <Input id={id} inputMode="decimal" value={draft.packSize} onChange={(e) => set('packSize', e.target.value.replace(/[^\d.]/g, ''))} placeholder="e.g. 500" className="tabular" />}
            </Field>
            <Field label="Size unit">
              {(id) => (
                <Select id={id} value={draft.packUnit} onChange={(e) => set('packUnit', e.target.value)}>
                  {PACK_UNITS.map((u) => <option key={u}>{u}</option>)}
                </Select>
              )}
            </Field>
          </div>
        </Group>

        <Group title="Dates">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Manufactured" hint={err('manufactureDate')}>
              {(id) => <Input id={id} type="date" value={draft.manufactureDate} max={today()} onChange={(e) => setManufactured(e.target.value)} aria-invalid={!!errors.manufactureDate} />}
            </Field>
            <Field label="Bought" hint={err('purchaseDate')}>
              {(id) => <Input id={id} type="date" value={draft.purchaseDate} max={today()} onChange={(e) => set('purchaseDate', e.target.value)} aria-invalid={!!errors.purchaseDate} />}
            </Field>
          </div>
          <Field
            label="Best before, months from manufacture"
            hint={bestBefore && !draft.manufactureDate ? <span className="text-expiring">Enter the manufactured date to work out the expiry.</span> : 'Optional. For packs that print this instead of an expiry date.'}
          >
            {(id) => (
              <div className="flex flex-col gap-2">
                <div className="no-scrollbar -mx-1 flex gap-2 overflow-x-auto px-1" role="radiogroup" aria-label="Best before">
                  {BEST_BEFORE.map((m) => (
                    <Chip key={m} active={bestBefore === String(m)} onClick={() => applyBestBefore(bestBefore === String(m) ? '' : String(m))}>
                      {m} months
                    </Chip>
                  ))}
                </div>
                <Input id={id} inputMode="numeric" value={bestBefore} onChange={(e) => applyBestBefore(e.target.value.replace(/\D/g, '').slice(0, 3))} placeholder="Or type the number of months" className="tabular" />
              </div>
            )}
          </Field>
          <Field label="Expiry date" hint={err('expiryDate') ?? (bestBefore && draft.manufactureDate ? 'Worked out from the manufactured date.' : 'Printed as EXP or Use by on the pack.')}>
            {(id) => <Input id={id} type="date" value={draft.expiryDate} onChange={(e) => (setBestBefore(''), set('expiryDate', e.target.value))} aria-invalid={!!errors.expiryDate} />}
          </Field>
        </Group>

        <Group title="Photos">
          <div className="flex flex-wrap gap-2">
            {existing?.images.map((img) => (
              <Thumb key={img.id} src={img.thumb} label={img.name} onRemove={async () => {
                await removeItemImage(existing.id!, img);
                setExisting((e) => (e ? { ...e, images: e.images.filter((x) => x.id !== img.id) } : e));
              }} />
            ))}
            {staged.map((f, i) => (
              <StagedThumb key={`${f.name}-${i}`} file={f} onRemove={() => setStaged((s) => s.filter((_, j) => j !== i))} />
            ))}
            <button onClick={() => gallery.current?.click()} className="flex size-20 flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-line-strong text-xs text-muted hover:border-ink/40 hover:text-ink">
              <Images className="size-5" /> Gallery
            </button>
            <button onClick={() => camera.current?.click()} className="flex size-20 flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-line-strong text-xs text-muted hover:border-ink/40 hover:text-ink sm:hidden">
              <Camera className="size-5" /> Camera
            </button>
          </div>
          <p className="text-xs text-muted">Optional. A photo of the pack or label helps you find it later. Photos are saved to your Google Drive.</p>
          <input ref={gallery} type="file" accept={IMAGE_ACCEPT} multiple hidden onChange={(e) => (addFiles(e.target.files), (e.target.value = ''))} />
          <input ref={camera} type="file" accept="image/*" capture="environment" hidden onChange={(e) => (addFiles(e.target.files), (e.target.value = ''))} />
        </Group>

        {isMed && (
          <Group title="Usage">
            <Field label="Prescribed for">{(id) => <Input id={id} value={draft.prescribedFor} onChange={(e) => set('prescribedFor', e.target.value)} placeholder="Who or what it is for" />}</Field>
            <Field label="Dosage">{(id) => <Input id={id} value={draft.dosage} onChange={(e) => set('dosage', e.target.value)} placeholder="e.g. 1 tablet after dinner" />}</Field>
          </Group>
        )}

        <Field label="Notes">{(id) => <Textarea id={id} value={draft.notes} onChange={(e) => set('notes', e.target.value)} className="min-h-20" />}</Field>
      </div>
      </fieldset>
    </Dialog>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset className="flex min-w-0 flex-col gap-4">
      <legend className="mb-4 font-display text-[15px] font-semibold">{title}</legend>
      {children}
    </fieldset>
  );
}

function Thumb({ src, label, onRemove }: { src?: string; label: string; onRemove: () => void }) {
  return (
    <div className="group relative size-20 overflow-hidden rounded-xl border border-line bg-surface-2">
      {src ? <img src={src} alt={label} className="size-full object-cover" /> : <div className="flex size-full items-center justify-center p-1 text-center text-[10px] text-muted">{label}</div>}
      <IconButton label={`Remove ${label}`} onClick={onRemove} className="absolute top-1 right-1 size-6 rounded-full bg-ink/70 text-paper hover:bg-ink hover:text-paper">
        <X className="size-3.5" />
      </IconButton>
    </div>
  );
}

function StagedThumb({ file, onRemove }: { file: File; onRemove: () => void }) {
  const preview = usePreview(file, file.name);
  return <Thumb src={preview.kind === 'image' ? preview.url ?? undefined : undefined} label={file.name} onRemove={onRemove} />;
}

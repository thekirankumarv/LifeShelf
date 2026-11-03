'use client';

import { format, parseISO } from 'date-fns';
import { AlertCircle, Camera, CloudOff, Images, Download, ExternalLink, Eye, FileText, Image as ImageIcon, Loader2, MoreHorizontal, Pencil, Plus, RefreshCw, Trash2, Upload } from 'lucide-react';
import { useRef, useState } from 'react';
import type { DocumentKind, ProductDocument } from '@/lib/db';
import type { ProductView } from '@/lib/hooks';
import { DOC_KIND_LABEL, attachDocuments, deleteDocument, getDocumentBlob, renameDocument, replaceDocument, syncPendingUploads } from '@/lib/documents';
import { DriveAuthError } from '@/lib/google/drive';
import { downloadBlob } from '@/lib/backup/backup';
import { googleSignIn } from '@/lib/google/auth';
import { safeDriveLink } from '@/lib/backup/sanitize';
import { DOC_ACCEPT, IMAGE_ACCEPT, fileProblem, isImage, withMime } from '@/lib/files';
import { Dialog, MenuBackdrop, confirm, toast, usePreview } from '@/components/ui/overlay';
import { Button, IconButton, Input, Panel, Select, cn } from '@/components/ui/primitives';

const KINDS: DocumentKind[] = ['invoice', 'bill', 'warranty_card', 'other'];

function sizeLabel(n?: number) {
  if (!n) return '';
  return n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`;
}

async function withDrive<T>(fn: () => Promise<T>): Promise<T | undefined> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof DriveAuthError) {
      if (await confirm({ title: 'Reconnect Google Drive', body: 'Your Drive session has ended. Sign in again to continue.', confirm: 'Reconnect' })) {
        try {
          await googleSignIn();
          return await fn();
        } catch (e2) {
          toast((e2 as Error).message, 'error');
        }
      }
      return;
    }
    toast((e as Error).message, 'error');
  }
}

export default function DocumentsPanel({ product }: { product: ProductView }) {
  const input = useRef<HTMLInputElement>(null);
  const gallery = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  const [addMenu, setAddMenu] = useState(false);
  const [kind, setKind] = useState<DocumentKind>('invoice');
  const [preview, setPreview] = useState<{ doc: ProductDocument; blob: Blob | null } | null>(null);
  const [dragging, setDragging] = useState(false);

  const add = async (files: FileList | File[] | null) => {
    const picked = [...(files ?? [])].map(withMime);
    const problems = picked.map((f) => fileProblem(f, 'doc')).filter(Boolean);
    const list = picked.filter((f) => !fileProblem(f, 'doc'));
    if (problems.length) toast(problems[0]!, 'error');
    if (!list.length) return;
    await attachDocuments(product.id!, list, kind);
    toast(`${list.length} document${list.length > 1 ? 's' : ''} added`);
  };

  const open = async (doc: ProductDocument) => {
    setPreview({ doc, blob: null });
    const blob = await withDrive(() => getDocumentBlob(doc));
    if (blob) setPreview({ doc, blob });
    else setPreview(null);
  };

  const pending = product.documents.filter((d) => d.syncState === 'pending').length;

  return (
    <Panel
      className={cn('p-5 transition-colors sm:p-6', dragging && 'border-focus bg-focus/5')}
      onDragOver={(e) => (e.preventDefault(), setDragging(true))}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        void add(e.dataTransfer.files);
      }}
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-semibold tracking-tight">Documents</h2>
          <p className="text-[13px] text-muted">
            {pending ? `${pending} waiting to upload to Drive` : 'Invoices, bill scans and warranty cards. Drop files here.'}
          </p>
        </div>
        <div className="flex gap-2">
          <Select aria-label="Document type" value={kind} onChange={(e) => setKind(e.target.value as DocumentKind)} className="h-9 w-auto pr-8 text-sm">
            {KINDS.map((k) => (
              <option key={k} value={k}>
                {DOC_KIND_LABEL[k]}
              </option>
            ))}
          </Select>
          <div className="relative">
            <Button size="md" className="h-9" icon={<Plus className="size-4" />} onClick={() => setAddMenu((m) => !m)} aria-expanded={addMenu} aria-haspopup="menu">
              Add
            </Button>
            {addMenu && (
              <>
                <MenuBackdrop onClose={() => setAddMenu(false)} />
                <div role="menu" className="absolute top-full right-0 z-[51] mt-1 w-52 rounded-xl border border-line bg-surface p-1 shadow-float" onClick={() => setAddMenu(false)}>
                  <MenuItem icon={<Images className="size-4" />} label="Choose from gallery" onClick={() => gallery.current?.click()} />
                  <MenuItem icon={<Camera className="size-4" />} label="Take photo" onClick={() => camera.current?.click()} className="sm:hidden" />
                  <MenuItem icon={<Upload className="size-4" />} label="Upload PDF or file" onClick={() => input.current?.click()} />
                </div>
              </>
            )}
          </div>
        </div>
        <input ref={input} type="file" multiple hidden accept={DOC_ACCEPT} onChange={(e) => (void add(e.target.files), (e.target.value = ''))} />
        <input ref={gallery} type="file" multiple hidden accept={IMAGE_ACCEPT} onChange={(e) => (void add(e.target.files), (e.target.value = ''))} />
        <input ref={camera} type="file" hidden accept="image/*" capture="environment" onChange={(e) => (void add(e.target.files), (e.target.value = ''))} />
      </div>

      {product.documents.length === 0 ? (
        <div className="flex flex-col items-center rounded-xl border border-dashed border-line-strong px-4 py-7 text-center">
          <Upload className="mb-2 size-5 text-muted" />
          <p className="text-sm text-muted">Attach the invoice or warranty card</p>
          <div className="mt-3 flex flex-wrap justify-center gap-2">
            <Button size="sm" variant="secondary" icon={<Images className="size-3.5" />} onClick={() => gallery.current?.click()}>Gallery</Button>
            <Button size="sm" variant="secondary" icon={<Camera className="size-3.5" />} onClick={() => camera.current?.click()} className="sm:hidden">Camera</Button>
            <Button size="sm" variant="secondary" icon={<FileText className="size-3.5" />} onClick={() => input.current?.click()}>File</Button>
          </div>
          <p className="mt-3 text-xs text-muted">Photos (JPG, PNG, HEIC, WEBP), PDF, Word, Excel or text. Up to 50 MB each.</p>
        </div>
      ) : (
        <ul className="-mx-2">
          {product.documents.map((doc) => (
            <DocRow key={doc.id} doc={doc} product={product} onOpen={() => open(doc)} />
          ))}
        </ul>
      )}

      {pending > 0 && navigator.onLine && (
        <Button variant="ghost" size="sm" className="mt-2" icon={<RefreshCw className="size-3.5" />} onClick={() => withDrive(async () => {
          const r = await syncPendingUploads();
          if (r.blocked === 'auth') throw new DriveAuthError();
          if (r.blocked === 'no-folder') toast('Set up a Drive folder in Settings first.', 'error');
        })}>
          Upload now
        </Button>
      )}

      <PreviewDialog state={preview} onClose={() => setPreview(null)} />
    </Panel>
  );
}

function DocRow({ doc, product, onOpen }: { doc: ProductDocument; product: ProductView; onOpen: () => void }) {
  const [menu, setMenu] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(doc.name);
  const [busy, setBusy] = useState(false);
  const replaceInput = useRef<HTMLInputElement>(null);
  const image = isImage({ mimeType: doc.mimeType, name: doc.name });

  const saveName = async () => {
    setRenaming(false);
    const next = name.trim();
    if (!next || next === doc.name) return setName(doc.name);
    setBusy(true);
    await withDrive(() => renameDocument(product.id!, doc, next));
    setBusy(false);
  };

  const download = async () => {
    setBusy(true);
    const blob = await withDrive(() => getDocumentBlob(doc));
    if (blob) downloadBlob(blob, doc.name);
    setBusy(false);
  };

  const remove = async () => {
    const synced = !!doc.driveFileId && doc.syncState !== 'missing';
    if (!(await confirm({
      title: `Delete ${doc.name}?`,
      body: synced ? 'The file is moved to your Google Drive trash, where you can restore it for 30 days.' : 'This file has not been uploaded yet, so it will be gone for good.',
      confirm: 'Delete',
      danger: true,
    }))) return;
    setBusy(true);
    const ok = await withDrive(async () => (await deleteDocument(product.id!, doc, synced), true));
    if (ok) toast('Document deleted');
    setBusy(false);
  };

  const state = doc.syncState;
  return (
    <li className="group relative flex items-center gap-3 rounded-xl px-2 py-2.5 hover:bg-surface-2">
      <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-surface-2 text-muted group-hover:bg-surface">
        {image ? <ImageIcon className="size-[18px]" /> : <FileText className="size-[18px]" />}
      </div>
      <div className="min-w-0 flex-1">
        {renaming ? (
          <Input
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            onBlur={saveName}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur();
              if (e.key === 'Escape') {
                e.stopPropagation();
                setName(doc.name);
                setRenaming(false);
              }
            }}
            className="h-8 text-sm"
            aria-label="Document name"
          />
        ) : (
          <button onClick={onOpen} className="block max-w-full truncate text-left text-sm font-medium hover:underline">
            {doc.name}
          </button>
        )}
        <div className="flex items-center gap-1.5 text-xs text-muted">
          <span>
            {[DOC_KIND_LABEL[doc.type], sizeLabel(doc.size)].filter(Boolean).join(', ')}
            {doc.addedAt && <span className="hidden sm:inline">, added {format(parseISO(doc.addedAt), 'MMM d, yyyy')}</span>}
          </span>
          {state === 'pending' && (
            <span className="ml-1 inline-flex items-center gap-1 text-extended">
              <CloudOff className="size-3" /> Not uploaded yet
            </span>
          )}
          {(state === 'missing' || state === 'error') && (
            <span className="ml-1 inline-flex items-center gap-1 text-expired">
              <AlertCircle className="size-3" /> {state === 'missing' ? 'Missing in Drive' : 'Upload failed'}
            </span>
          )}
        </div>
      </div>
      {busy ? (
        <Loader2 className="size-4 animate-spin text-muted" />
      ) : (
        <div className="flex items-center">
          <IconButton label="Preview" onClick={onOpen} className="hidden sm:inline-flex" disabled={state === 'missing'}>
            <Eye className="size-4" />
          </IconButton>
          <IconButton label="More actions" onClick={() => setMenu((m) => !m)} aria-expanded={menu}>
            <MoreHorizontal className="size-4" />
          </IconButton>
        </div>
      )}
      <input ref={replaceInput} type="file" hidden accept={DOC_ACCEPT} onChange={async (e) => {
        const f = e.target.files?.[0] && withMime(e.target.files[0]);
        e.target.value = '';
        const problem = f && fileProblem(f, 'doc');
        if (problem) return toast(problem, 'error');
        if (f) {
          await replaceDocument(product.id!, doc, f);
          toast('File replaced');
        }
      }} />
      {menu && (
        <>
          <MenuBackdrop onClose={() => setMenu(false)} />
          <div className="absolute top-full right-2 z-[51] mt-1 w-48 overflow-hidden rounded-xl border border-line bg-surface p-1 shadow-float" onClick={() => setMenu(false)}>
            <MenuItem icon={<Eye className="size-4" />} label="Preview" onClick={onOpen} disabled={state === 'missing'} />
            <MenuItem icon={<Download className="size-4" />} label="Download" onClick={download} disabled={state === 'missing'} />
            {safeDriveLink(doc.webViewLink) && <MenuItem icon={<ExternalLink className="size-4" />} label="Open in Drive" onClick={() => window.open(safeDriveLink(doc.webViewLink), '_blank', 'noopener,noreferrer')} />}
            <MenuItem icon={<Pencil className="size-4" />} label="Rename" onClick={() => setRenaming(true)} />
            <MenuItem icon={<RefreshCw className="size-4" />} label={state === 'missing' ? 'Upload again' : 'Replace file'} onClick={() => replaceInput.current?.click()} />
            <MenuItem icon={<Trash2 className="size-4" />} label="Delete" onClick={remove} danger />
          </div>
        </>
      )}
    </li>
  );
}

function MenuItem({ icon, label, onClick, danger, disabled, className }: { icon: React.ReactNode; label: string; onClick: () => void; danger?: boolean; disabled?: boolean; className?: string }) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className={cn('flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm hover:bg-surface-2 disabled:opacity-40', danger ? 'text-expired' : 'text-ink', className)}
    >
      {icon}
      {label}
    </button>
  );
}

function PreviewDialog({ state, onClose }: { state: { doc: ProductDocument; blob: Blob | null } | null; onClose: () => void }) {
  const preview = usePreview(state?.blob ?? null, state?.doc.name);
  return (
    <Dialog
      open={!!state}
      onClose={onClose}
      title={state?.doc.name ?? ''}
      size="xl"
      footer={
        state?.blob && (
          <>
            {safeDriveLink(state.doc.webViewLink) && (
              <Button variant="ghost" icon={<ExternalLink className="size-4" />} onClick={() => window.open(safeDriveLink(state.doc.webViewLink), '_blank', 'noopener,noreferrer')}>
                Open in Drive
              </Button>
            )}
            <Button variant="secondary" icon={<Download className="size-4" />} onClick={() => downloadBlob(state.blob!, state.doc.name)}>
              Download
            </Button>
          </>
        )
      }
    >
      {preview.kind === 'loading' ? (
        <div className="flex h-72 items-center justify-center text-muted">
          <Loader2 className="size-5 animate-spin" />
        </div>
      ) : preview.kind === 'image' ? (
        <img src={preview.url!} alt={state!.doc.name} className="mx-auto max-h-[70dvh] rounded-xl object-contain" />
      ) : preview.kind === 'pdf' || preview.kind === 'text' ? (
        <iframe
          src={preview.url!}
          title={state!.doc.name}
          // Text gets a fully sandboxed frame; Chrome's PDF viewer does not work inside one, and PDFs are forced to application/pdf.
          sandbox={preview.kind === 'text' ? '' : undefined}
          className="h-[70dvh] w-full rounded-xl border border-line bg-white"
        />
      ) : (
        <div className="flex flex-col items-center gap-2 py-14 text-center">
          <FileText className="size-8 text-muted" />
          <p className="max-w-sm text-sm text-muted">
            This browser can&apos;t show {state?.doc.name.split('.').pop()?.toUpperCase() ?? 'this'} files. Download it, or open it in Drive, which previews most formats.
          </p>
        </div>
      )}
    </Dialog>
  );
}

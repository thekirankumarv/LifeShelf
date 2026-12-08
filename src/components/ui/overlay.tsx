'use client';

import { X } from 'lucide-react';
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode, type RefObject } from 'react';
import { Button, IconButton, cn } from '@/components/ui/primitives';
import { isImage, isPdf, pdfToJpeg, toJpeg } from '@/lib/files';

// Each open dialog adds a history entry so the back gesture closes it.
const DIALOG_KEY = '__dialog';
const dialogOnTop = () => typeof history !== 'undefined' && !!history.state?.[DIALOG_KEY];
const openDialogs = new Set<string>();

/** Pops the top dialog's history entry, then runs `fn`, so navigation doesn't race the back step. */
export function closeDialogThen(fn: () => void) {
  if (!dialogOnTop()) return fn();
  window.addEventListener('popstate', () => setTimeout(fn), { once: true });
  history.back();
}

/** History entry, Escape, scroll lock and focus for a modal surface. Returns the dismiss action. */
function useOverlay(open: boolean, onClose: () => void, panel: RefObject<HTMLDivElement | null>) {
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });
  const entry = useRef<string | null>(null);
  const dismiss = () => (entry.current && history.state?.[DIALOG_KEY] === entry.current ? history.back() : onCloseRef.current());
  const dismissRef = useRef(dismiss);
  useEffect(() => {
    dismissRef.current = dismiss;
  });

  useEffect(() => {
    if (!open) return;
    const id = crypto.randomUUID();
    entry.current = id;
    const state = { ...history.state, [DIALOG_KEY]: id };
    // A dialog that replaces one closing in the same render takes over its entry.
    if (dialogOnTop() && !openDialogs.has(history.state[DIALOG_KEY])) history.replaceState(state, '');
    else history.pushState(state, '');
    openDialogs.add(id);
    const onPop = () => history.state?.[DIALOG_KEY] !== id && onCloseRef.current();
    window.addEventListener('popstate', onPop);
    return () => {
      window.removeEventListener('popstate', onPop);
      entry.current = null;
      openDialogs.delete(id);
      setTimeout(() => history.state?.[DIALOG_KEY] === id && history.back());
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && dismissRef.current();
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    requestAnimationFrame(() => panel.current?.focus());
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
      prev?.focus?.();
    };
  }, [open, panel]);

  return dismiss;
}

export function Dialog({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  size = 'md',
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  size?: 'sm' | 'md' | 'lg' | 'xl';
}) {
  const panel = useRef<HTMLDivElement>(null);
  const dismiss = useOverlay(open, onClose, panel);

  return (
    open && (
        <div className="fixed inset-0 z-[80] flex items-end justify-center sm:items-center sm:p-6">
          <div className="anim-fade absolute inset-0 bg-black/40 backdrop-blur-[6px]" onClick={dismiss} />
          <div
            ref={panel}
            role="dialog"
            aria-modal="true"
            tabIndex={-1}
            className={cn(
              'anim-sheet relative flex max-h-[92dvh] w-full flex-col rounded-t-3xl border border-line bg-surface text-ink shadow-float outline-none sm:rounded-3xl',
              size === 'sm' && 'sm:max-w-md',
              size === 'md' && 'sm:max-w-lg',
              size === 'lg' && 'sm:max-w-2xl',
              size === 'xl' && 'sm:max-w-4xl',
            )}
          >
            <div className="mx-auto mt-2 h-1 w-10 rounded-full bg-line-strong sm:hidden" />
            <div className="flex items-start justify-between gap-4 px-6 pt-5 pb-2 sm:pt-6">
              <div className="min-w-0">
                <h2 className="font-display text-xl font-semibold tracking-tight wrap-anywhere">{title}</h2>
                {description && <p className="mt-1 text-sm text-muted">{description}</p>}
              </div>
              <IconButton label="Close" onClick={dismiss} className="-mt-1 -mr-2">
                <X className="size-5" />
              </IconButton>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">{children}</div>
            {footer && (
              <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line px-6 py-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
                {footer}
              </div>
            )}
          </div>
        </div>
      )
  );
}

/* ---------- peek ---------- */

export type PeekAction = { label: string; icon: ReactNode; onSelect: () => void; danger?: boolean };

/** Press-and-hold preview: a lifted card with a context menu under it. Back, Escape or a tap outside closes it. */
export function Peek({ open, onClose, children, actions }: { open: boolean; onClose: () => void; children: ReactNode; actions: PeekAction[] }) {
  const panel = useRef<HTMLDivElement>(null);
  const dismiss = useOverlay(open, onClose, panel);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[80] flex overflow-y-auto p-5">
      <div className="anim-fade fixed inset-0 bg-black/35 backdrop-blur-xl" onClick={dismiss} />
      <div className="relative m-auto flex w-full max-w-sm flex-col gap-3">
      <div ref={panel} role="dialog" aria-modal="true" tabIndex={-1} className="anim-peek relative w-full max-w-sm overflow-hidden rounded-[28px] border border-line bg-surface text-ink shadow-float outline-none">
        {children}
      </div>
      <div role="menu" className="anim-peek relative w-full max-w-sm divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface/90 shadow-float backdrop-blur-xl" style={{ animationDelay: '50ms' }}>
        {actions.map((a) => (
          <button
            key={a.label}
            role="menuitem"
            onClick={() => closeDialogThen(a.onSelect)}
            className={cn('flex w-full items-center justify-between gap-4 px-4 py-3.5 text-left text-[15px] font-medium transition-colors hover:bg-surface-2 active:bg-surface-2', a.danger ? 'text-expired' : 'text-ink')}
          >
            {a.label}
            {a.icon}
          </button>
        ))}
      </div>
      </div>
    </div>
  );
}

/** Pointer handlers that call `onLong` after a steady press, or on right-click. The click that ends a long press is swallowed. */
export function useLongPress(onLong: () => void, delay = 420) {
  const [pressing, setPressing] = useState(false);
  const cb = useRef(onLong);
  useEffect(() => {
    cb.current = onLong;
  });
  const timer = useRef(0);
  const start = useRef<{ x: number; y: number } | null>(null);
  const fired = useRef(false);
  const fire = () => {
    fired.current = true;
    setPressing(false);
    navigator.vibrate?.(12);
    cb.current();
  };
  const cancel = () => {
    clearTimeout(timer.current);
    start.current = null;
    setPressing(false);
  };
  return {
    'data-pressing': pressing || undefined,
    onPointerDown: (e: React.PointerEvent) => {
      fired.current = false;
      if (e.button !== 0) return;
      start.current = { x: e.clientX, y: e.clientY };
      setPressing(true);
      timer.current = window.setTimeout(fire, delay);
    },
    onPointerMove: (e: React.PointerEvent) => {
      const s = start.current;
      if (s && Math.hypot(e.clientX - s.x, e.clientY - s.y) > 8) cancel();
    },
    onPointerUp: cancel,
    onPointerCancel: cancel,
    onPointerLeave: cancel,
    onContextMenu: (e: React.MouseEvent) => {
      e.preventDefault();
      if (fired.current) return;
      cancel();
      fire();
    },
    onClickCapture: (e: React.MouseEvent) => {
      if (!fired.current) return;
      fired.current = false;
      e.preventDefault();
      e.stopPropagation();
    },
  };
}

/* ---------- confirm ---------- */

type ConfirmOpts = { title: string; body?: ReactNode; confirm?: string; danger?: boolean };
let confirmState: (ConfirmOpts & { resolve: (v: boolean) => void }) | null = null;
const confirmListeners = new Set<() => void>();
const setConfirm = (s: typeof confirmState) => {
  confirmState = s;
  confirmListeners.forEach((l) => l());
};

const settling = new WeakSet<object>();
export const confirm = (opts: ConfirmOpts) => new Promise<boolean>((resolve) => setConfirm({ ...opts, resolve }));

export function ConfirmHost() {
  const s = useSyncExternalStore(
    (l) => (confirmListeners.add(l), () => confirmListeners.delete(l)),
    () => confirmState,
    () => null,
  );
  const done = (v: boolean) => {
    if (!s || settling.has(s)) return;
    settling.add(s);
    closeDialogThen(() => {
      s.resolve(v);
      if (confirmState === s) setConfirm(null);
    });
  };
  return (
    <Dialog
      open={!!s}
      onClose={() => done(false)}
      title={s?.title ?? ''}
      size="sm"
      footer={
        <>
          <Button variant="ghost" onClick={() => done(false)}>
            Cancel
          </Button>
          <Button variant={s?.danger ? 'danger' : 'primary'} onClick={() => done(true)}>
            {s?.confirm ?? 'Confirm'}
          </Button>
        </>
      }
    >
      {s?.body && <div className="text-[15px] text-ink-2">{s.body}</div>}
    </Dialog>
  );
}

/* ---------- toasts ---------- */

type Toast = { id: number; text: string; tone: 'ok' | 'error' | 'info' };
let toasts: Toast[] = [];
const toastListeners = new Set<() => void>();
let nextId = 1;

export function toast(text: string, tone: Toast['tone'] = 'ok') {
  if (!text) return;
  const id = nextId++;
  toasts = [...toasts, { id, text, tone }];
  toastListeners.forEach((l) => l());
  setTimeout(() => {
    toasts = toasts.filter((t) => t.id !== id);
    toastListeners.forEach((l) => l());
  }, tone === 'error' ? 6000 : 3500);
}

export function Toaster() {
  const list = useSyncExternalStore(
    (l) => (toastListeners.add(l), () => toastListeners.delete(l)),
    () => toasts,
    () => toasts,
  );
  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 bottom-24 z-[90] flex flex-col items-center gap-2 px-4 lg:bottom-6"
    >
      {list.map((t) => (
          <div
            key={t.id}
            className={cn(
              'anim-pop pointer-events-auto flex max-w-md items-center gap-2.5 rounded-xl px-4 py-2.5 text-sm font-medium shadow-float',
              t.tone === 'error' ? 'bg-expired text-white' : 'bg-ink text-paper',
            )}
          >
            {t.tone === 'ok' && <span className="size-1.5 rounded-full bg-covered" />}
            {t.text}
          </div>
        ))}
    </div>
  );
}

export type Preview = { url: string | null; kind: 'loading' | 'image' | 'pdf' | 'text' | 'none' };

/**
 * Displayable preview for a file. Images are re-encoded so formats the browser can decode but not
 * show in <img> still preview; formats it can't decode at all (HEIC in Chrome) report 'none'.
 */
export function usePreview(blob: Blob | null, name = ''): Preview {
  const [preview, setPreview] = useState<Preview>({ url: null, kind: 'loading' });
  useEffect(() => {
    let url: string | null = null;
    let cancelled = false;
    const done = (b: Blob | null, kind: Preview['kind']) => {
      if (cancelled) return;
      url = b ? URL.createObjectURL(b) : null;
      setPreview({ url, kind: b ? kind : 'none' });
    };
    if (!blob) done(null, 'loading');
    else if (isImage({ type: blob.type, name })) void toJpeg(blob, 2400, 0.9).then((j) => done(j, 'image'));
    // Files are re-labelled with an inert type, so a renamed HTML file can never run as a page on this origin.
    else if (isPdf({ type: blob.type, name })) {
      // No built-in PDF viewer (Android Chrome): draw the pages as an image instead of a broken iframe.
      if (navigator.pdfViewerEnabled === false) void pdfToJpeg(blob).then((j) => done(j, 'image'));
      else done(new Blob([blob], { type: 'application/pdf' }), 'pdf');
    }
    else if (blob.type === 'text/plain' || blob.type === 'text/csv') done(new Blob([blob], { type: 'text/plain;charset=utf-8' }), 'text');
    else done(null, 'none');
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [blob, name]);
  return blob ? preview : { url: null, kind: 'loading' };
}

/** Click-outside and Escape catcher for popover menus. Sits above the app chrome, below dialogs. */
export function MenuBackdrop({ onClose }: { onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);
  return <div className="fixed inset-0 z-50" onClick={onClose} />;
}

'use client';

import clsx, { type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { Loader2, X } from 'lucide-react';
import { forwardRef, useId, type ButtonHTMLAttributes, type ChangeEvent, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { STATUS_LABEL, type WarrantyStatus } from '@/lib/warranty';

export const cn = (...c: ClassValue[]) => twMerge(clsx(c));

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'quiet';
const VARIANT: Record<Variant, string> = {
  primary: 'bg-ink text-paper hover:opacity-90 shadow-soft',
  secondary: 'bg-surface text-ink border border-line hover:border-line-strong shadow-soft',
  ghost: 'text-ink-2 hover:bg-surface-2',
  quiet: 'bg-surface-2 text-ink hover:bg-line',
  danger: 'bg-expired text-white hover:opacity-90',
};

export const Button = forwardRef<
  HTMLButtonElement,
  ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: 'sm' | 'md' | 'lg'; loading?: boolean; icon?: ReactNode }
>(function Button({ variant = 'primary', size = 'md', loading, icon, className, children, disabled, ...rest }, ref) {
  return (
    <button
      ref={ref}
      disabled={disabled || loading}
      className={cn(
        'inline-flex items-center justify-center gap-2 rounded-xl font-medium whitespace-nowrap transition-[background,border,opacity,transform] active:scale-[0.98] disabled:opacity-50 disabled:pointer-events-none',
        size === 'sm' && 'h-8 px-3 text-[13px]',
        size === 'md' && 'h-10 px-4 text-sm',
        size === 'lg' && 'h-12 px-5 text-[15px]',
        VARIANT[variant],
        className,
      )}
      {...rest}
    >
      {loading ? <Loader2 className="size-4 animate-spin" /> : icon}
      {children}
    </button>
  );
});

export function IconButton({
  label,
  className,
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button
      aria-label={label}
      title={label}
      className={cn(
        'inline-flex size-9 items-center justify-center rounded-lg text-muted transition-colors hover:bg-surface-2 hover:text-ink disabled:opacity-40',
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
}

const fieldBase =
  'w-full rounded-xl border border-line bg-surface px-3.5 text-[15px] text-ink placeholder:text-muted/70 transition-[border,box-shadow] hover:border-line-strong focus:border-ink/40 focus:outline-none focus:ring-4 focus:ring-ink/[0.06] aria-[invalid=true]:border-expired';

export function Field({
  label,
  hint,
  children,
  className,
  highlight,
}: {
  label: string;
  hint?: ReactNode;
  children: (id: string) => ReactNode;
  className?: string;
  highlight?: boolean;
}) {
  const id = useId();
  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <label htmlFor={id} className="flex items-center gap-2 text-[13px] font-medium text-ink-2">
        {label}
        {highlight && (
          <span className="rounded-md bg-extended-soft px-1.5 py-px text-[11px] font-medium text-extended">From scan</span>
        )}
      </label>
      {children(id)}
      {hint && <p className="text-xs text-muted">{hint}</p>}
    </div>
  );
}

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Input(
  { className, ...rest },
  ref,
) {
  const clearable = rest.type === 'date' && !!rest.value && !rest.required && !rest.readOnly && !!rest.onChange;
  const input = <input ref={ref} className={cn(fieldBase, 'h-11', clearable && 'pr-16 pointer-coarse:pr-10', className)} {...rest} />;
  if (!clearable) return input;
  return (
    <div className="relative">
      {input}
      <button
        type="button"
        aria-label="Clear date"
        disabled={rest.disabled}
        onClick={() => rest.onChange!({ target: { value: '' }, currentTarget: { value: '' } } as ChangeEvent<HTMLInputElement>)}
        className="absolute top-1/2 right-10 flex size-7 pointer-coarse:right-2 -translate-y-1/2 items-center justify-center rounded-full text-muted hover:bg-surface-2 hover:text-ink"
      >
        <X className="size-4" />
      </button>
    </div>
  );
});

export function Select({ className, children, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select className={cn(fieldBase, 'h-11 appearance-none bg-[length:16px] bg-[right_12px_center] bg-no-repeat pr-9', className)} style={{ backgroundImage: CHEVRON }} {...rest}>
      {children}
    </select>
  );
}
const CHEVRON = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%2373737c' stroke-width='2'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E")`;

export function Textarea({ className, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={cn(fieldBase, 'min-h-24 py-3 leading-relaxed', className)} {...rest} />;
}

export function Toggle({
  checked,
  onChange,
  label,
  disabled,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        'relative h-6 w-10 shrink-0 rounded-full transition-colors disabled:opacity-40',
        checked ? 'bg-covered' : 'bg-line-strong',
      )}
    >
      <span
        className={cn(
          'absolute top-0.5 left-0 size-5 rounded-full bg-white shadow-sm transition-transform duration-200',
          checked ? 'translate-x-[18px]' : 'translate-x-0.5',
        )}
      />
    </button>
  );
}

export const STATUS_TONE: Record<WarrantyStatus, { text: string; soft: string; bar: string }> = {
  active: { text: 'text-covered', soft: 'bg-covered-soft', bar: 'bg-covered' },
  expiring: { text: 'text-expiring', soft: 'bg-expiring-soft', bar: 'bg-expiring' },
  expired: { text: 'text-expired', soft: 'bg-expired-soft', bar: 'bg-expired' },
  claimed: { text: 'text-claimed', soft: 'bg-claimed-soft', bar: 'bg-claimed' },
  extended: { text: 'text-extended', soft: 'bg-extended-soft', bar: 'bg-extended' },
};

export function StatusBadge({ status, className }: { status: WarrantyStatus; className?: string }) {
  const t = STATUS_TONE[status];
  return (
    <span className={cn('inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium', t.soft, t.text, className)}>
      <span className={cn('size-1.5 rounded-full', t.bar)} />
      {STATUS_LABEL[status]}
    </span>
  );
}

export function Panel({ className, children, ...rest }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cn('rounded-3xl border border-line bg-surface shadow-soft', className)} {...rest}>
      {children}
    </div>
  );
}

export function Chip({ active, onClick, children, className }: { active: boolean; onClick: () => void; children: ReactNode; className?: string }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={active}
      onClick={onClick}
      className={cn(
        'inline-flex h-9 shrink-0 items-center rounded-full border px-4 text-[13.5px] font-medium whitespace-nowrap transition-[background,border,color,transform] active:scale-95',
        active ? 'border-ink bg-ink text-paper shadow-soft' : 'border-line bg-surface text-ink-2 hover:border-line-strong',
        className,
      )}
    >
      {children}
    </button>
  );
}

export function SectionTitle({ children, action, className }: { children: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={cn('mb-3 flex items-end justify-between gap-4', className)}>
      <h2 className="font-display text-lg font-semibold tracking-tight">{children}</h2>
      {action}
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  body,
  action,
  className,
}: {
  icon: ReactNode;
  title: string;
  body?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('flex flex-col items-center rounded-3xl border border-dashed border-line-strong px-6 py-12 text-center', className)}>
      <div className="mb-4 flex size-12 items-center justify-center rounded-2xl bg-surface-2 text-muted">{icon}</div>
      <h3 className="font-display text-base font-semibold">{title}</h3>
      {body && <p className="mt-1 max-w-sm text-sm text-muted">{body}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="mb-8 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        <h1 className="font-display text-[32px] leading-[1.1] font-semibold tracking-[-0.02em] sm:text-[40px]">{title}</h1>
        {subtitle && <p className="mt-2 text-[15px] text-muted">{subtitle}</p>}
      </div>
      {actions && <div className="hidden items-center gap-2 sm:flex">{actions}</div>}
    </header>
  );
}

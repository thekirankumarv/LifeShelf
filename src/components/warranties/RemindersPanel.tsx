'use client';

import { format } from 'date-fns';
import { BellPlus, Repeat, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { db, uid, type Reminder } from '@/lib/db';
import type { ProductView } from '@/lib/hooks';
import { describeReminder, nextOccurrence } from '@/lib/warranty';
import { Dialog } from '@/components/ui/overlay';
import { Chip } from '@/components/warranties/PurchaseForm';
import { Button, Field, IconButton, Input, Panel, Toggle, cn } from '@/components/ui/primitives';

export const saveReminders = (productId: number, reminders: Reminder[]) =>
  db.products.update(productId, { reminders, updatedAt: new Date().toISOString() });

export default function RemindersPanel({ product }: { product: ProductView }) {
  const [editing, setEditing] = useState<Reminder | null>(null);
  const ended = product.derived === 'expired' || product.derived === 'claimed';
  const sorted = [...product.reminders].sort(
    (a, b) => (nextOccurrence(a, product.expiryDate)?.getTime() ?? Infinity) - (nextOccurrence(b, product.expiryDate)?.getTime() ?? Infinity),
  );

  const save = (r: Reminder) => {
    const exists = product.reminders.some((x) => x.id === r.id);
    // Editing timing resets delivery so the new schedule fires.
    const fresh = { ...r, lastFiredAt: undefined };
    void saveReminders(product.id!, exists ? product.reminders.map((x) => (x.id === r.id ? fresh : x)) : [...product.reminders, fresh]);
    setEditing(null);
  };

  return (
    <Panel className="p-5 sm:p-6">
      <div className="mb-4 flex items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-semibold tracking-tight">Reminders</h2>
          <p className="text-[13px] text-muted">{product.derived === 'claimed' ? 'This warranty was claimed, so reminders are stopped.' : ended ? 'This warranty has ended, so no more reminders are sent.' : 'Sent as notifications on this device.'}</p>
        </div>
        <Button
          variant="secondary"
          className="h-9"
          icon={<BellPlus className="size-4" />}
          onClick={() => setEditing({ id: uid(), daysBefore: 14, time: '09:00', enabled: true })}
        >
          Add
        </Button>
      </div>

      {sorted.length === 0 ? (
        <p className="rounded-xl bg-surface-2 px-4 py-3 text-sm text-muted">No reminders. Add one so this warranty doesn&apos;t end unnoticed.</p>
      ) : (
        <ul className="-mx-2">
          {sorted.map((r) => {
            const next = nextOccurrence(r, product.expiryDate);
            return (
              <li key={r.id} className={cn('flex items-center gap-3 rounded-xl px-2 py-2 hover:bg-surface-2', ended && 'opacity-60')}>
                <button className="min-w-0 flex-1 text-left" onClick={() => setEditing(r)}>
                  <div className={cn('flex items-center gap-1.5 text-sm font-medium', !r.enabled && 'text-muted')}>
                    {r.repeatEveryDays ? <Repeat className="size-3.5 text-muted" /> : null}
                    {describeReminder(r)}
                  </div>
                  <div className="text-xs text-muted tabular">
                    {product.derived === 'claimed'
                      ? 'Stopped, warranty claimed'
                      : !r.enabled
                      ? 'Paused'
                      : next
                        ? `Next: ${format(next, "EEE, MMM d 'at' h:mm a")}`
                        : r.lastFiredAt
                          ? `Sent ${format(new Date(r.lastFiredAt), 'MMM d')}`
                          : 'Date has passed'}
                  </div>
                </button>
                <Toggle
                  label={`${r.enabled ? 'Pause' : 'Resume'} reminder`}
                  checked={r.enabled}
                  onChange={(v) => void saveReminders(product.id!, product.reminders.map((x) => (x.id === r.id ? { ...x, enabled: v } : x)))}
                />
                <IconButton label="Delete reminder" onClick={() => void saveReminders(product.id!, product.reminders.filter((x) => x.id !== r.id))}>
                  <Trash2 className="size-4" />
                </IconButton>
              </li>
            );
          })}
        </ul>
      )}

      <ReminderDialog reminder={editing} onClose={() => setEditing(null)} onSave={save} isNew={!!editing && !product.reminders.some((r) => r.id === editing.id)} />
    </Panel>
  );
}

const PRESET_DAYS = [1, 7, 15, 30, 60];

function ReminderDialog({
  reminder,
  onClose,
  onSave,
  isNew,
}: {
  reminder: Reminder | null;
  onClose: () => void;
  onSave: (r: Reminder) => void;
  isNew: boolean;
}) {
  return (
    <Dialog open={!!reminder} onClose={onClose} title={isNew ? 'New reminder' : 'Edit reminder'} size="sm">
      {reminder && <ReminderForm key={reminder.id} initial={reminder} onSave={onSave} onCancel={onClose} />}
    </Dialog>
  );
}

function ReminderForm({ initial, onSave, onCancel }: { initial: Reminder; onSave: (r: Reminder) => void; onCancel: () => void }) {
  const [r, setR] = useState(initial);
  const [mode, setMode] = useState<'before' | 'date'>(initial.date ? 'date' : 'before');
  const [repeat, setRepeat] = useState(!!initial.repeatEveryDays);
  const [daysText, setDaysText] = useState(String(initial.daysBefore));
  const [everyText, setEveryText] = useState(String(initial.repeatEveryDays ?? 7));
  const digits = (v: string) => v.replace(/\D/g, '').slice(0, 4);

  return (
    <form
      className="flex flex-col gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        onSave({
          ...r,
          daysBefore: Math.min(3650, parseInt(daysText) || 0),
          date: mode === 'date' ? r.date : undefined,
          repeatEveryDays: repeat ? Math.min(365, Math.max(1, parseInt(everyText) || 7)) : undefined,
        });
      }}
    >
      <div role="radiogroup" aria-label="Reminder type" className="flex gap-2">
        <Chip active={mode === 'before'} onClick={() => setMode('before')}>Before expiry</Chip>
        <Chip active={mode === 'date'} onClick={() => setMode('date')}>On a date</Chip>
      </div>

      {mode === 'before' ? (
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap gap-2">
            {PRESET_DAYS.map((d) => (
              <Chip key={d} active={daysText === String(d)} onClick={() => setDaysText(String(d))}>
                {d} day{d > 1 ? 's' : ''}
              </Chip>
            ))}
          </div>
          <Field label="Days before expiry">
            {(id) => (
              <Input id={id} inputMode="numeric" required value={daysText} onChange={(e) => setDaysText(digits(e.target.value))} className="max-w-32 tabular" />
            )}
          </Field>
        </div>
      ) : (
        <Field label="Date">{(id) => <Input id={id} type="date" required value={r.date ?? ''} onChange={(e) => setR({ ...r, date: e.target.value })} />}</Field>
      )}

      <Field label="Time">{(id) => <Input id={id} type="time" value={r.time ?? '09:00'} onChange={(e) => setR({ ...r, time: e.target.value })} className="max-w-40" />}</Field>

      <div className="rounded-xl bg-surface-2 p-4">
        <label className="flex items-center justify-between gap-3">
          <span>
            <span className="block text-sm font-medium">Repeat until it expires</span>
            <span className="text-xs text-muted">Keeps nudging you after the first reminder.</span>
          </span>
          <Toggle label="Repeat" checked={repeat} onChange={setRepeat} />
        </label>
        {repeat && (
          <div className="mt-3 flex items-center gap-2 text-sm">
            Every
            <Input inputMode="numeric" required aria-label="Repeat every N days" value={everyText} onChange={(e) => setEveryText(digits(e.target.value))} className="h-9 w-20 tabular" />
            days
          </div>
        )}
      </div>

      <div className="flex justify-end gap-2 pt-1">
        <Button type="button" variant="ghost" onClick={onCancel}>Cancel</Button>
        <Button type="submit">Save reminder</Button>
      </div>
    </form>
  );
}

'use client';

import { Check, Download, MonitorSmartphone, Moon, PlusSquare, Share, Smartphone, Sun, SunMoon, X } from 'lucide-react';
import { useState, useSyncExternalStore } from 'react';
import { promptInstall, useInstall } from '@/lib/install';
import { updateSettings } from '@/lib/db';
import { useSettings } from '@/lib/hooks';
import { Dialog, toast } from '@/components/ui/overlay';
import { Button, IconButton, cn } from '@/components/ui/primitives';

const DISMISS_KEY = 'mw.installDismissed';

function IosSteps() {
  const steps = [
    { icon: <Share className="size-4" />, text: <>Tap the <strong>Share</strong> button in Safari&apos;s toolbar.</> },
    { icon: <PlusSquare className="size-4" />, text: <>Scroll down and tap <strong>Add to Home Screen</strong>.</> },
    { icon: <Check className="size-4" />, text: <>Tap <strong>Add</strong>. LifeShelf opens from your home screen, full screen, like any app.</> },
  ];
  return (
    <ol className="flex flex-col gap-3">
      {steps.map((s, i) => (
        <li key={i} className="flex items-start gap-3 text-[15px] text-ink-2">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-surface-2 text-ink">{s.icon}</span>
          <span className="pt-1">{s.text}</span>
        </li>
      ))}
    </ol>
  );
}

function InstallButton({ size = 'md', variant = 'primary' }: { size?: 'sm' | 'md'; variant?: 'primary' | 'secondary' }) {
  const { installed, canPrompt, ios } = useInstall();
  const [iosOpen, setIosOpen] = useState(false);
  if (installed)
    return (
      <span className="inline-flex items-center gap-1.5 text-sm font-medium text-covered">
        <Check className="size-4" /> Installed
      </span>
    );
  const onClick = async () => {
    if (canPrompt) {
      if (await promptInstall()) toast('LifeShelf installed');
    } else setIosOpen(true);
  };
  return (
    <>
      <Button size={size} variant={variant} icon={<Download className="size-4" />} onClick={onClick}>
        Install app
      </Button>
      <Dialog
        open={iosOpen}
        onClose={() => setIosOpen(false)}
        size="sm"
        title={ios ? 'Add to your home screen' : 'Install LifeShelf'}
        description={ios ? 'Safari installs apps from the Share menu.' : undefined}
      >
        {ios ? (
          <IosSteps />
        ) : (
          <div className="flex flex-col gap-3 text-[15px] text-ink-2">
            <p>This browser doesn&apos;t offer one-click install. You can still install LifeShelf:</p>
            <ul className="flex list-disc flex-col gap-1.5 pl-5">
              <li><strong>Chrome or Edge:</strong> the install icon at the right of the address bar, or menu → Install LifeShelf.</li>
              <li><strong>Safari on Mac:</strong> File → Add to Dock.</li>
              <li><strong>Android:</strong> browser menu → Add to Home screen.</li>
            </ul>
          </div>
        )}
      </Dialog>
    </>
  );
}

export function InstallBanner() {
  const { installed, canPrompt, ios } = useInstall();
  const dismissed = useSyncExternalStore(
    (l) => (window.addEventListener('storage', l), () => window.removeEventListener('storage', l)),
    () => {
      try {
        return localStorage.getItem(DISMISS_KEY) === '1';
      } catch {
        return true;
      }
    },
    () => true,
  );
  const [hidden, setHidden] = useState(false);
  if (installed || dismissed || hidden || !(canPrompt || ios)) return null;
  const dismiss = () => {
    try {
      localStorage.setItem(DISMISS_KEY, '1');
    } catch {}
    setHidden(true);
  };
  return (
    <div className="relative mb-6 flex flex-wrap items-center gap-4 overflow-hidden rounded-2xl bg-ink p-5 pr-12 text-paper shadow-float sm:flex-nowrap">
      <div className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-paper/10">
        <Smartphone className="size-6" />
      </div>
      <div className="min-w-0 flex-1 basis-48">
        <div className="font-display text-[17px] font-semibold">Install LifeShelf</div>
        <p className="text-sm text-paper/70">Open it from your home screen, full screen and offline. Installed apps also keep their data safe from browser clean-ups.</p>
      </div>
      <InstallButton variant="secondary" size="md" />
      <IconButton label="Not now" onClick={dismiss} className="absolute top-3 right-3 text-paper/60 hover:bg-paper/10 hover:text-paper">
        <X className="size-4" />
      </IconButton>
    </div>
  );
}

export function InstallSettingsRow() {
  const { installed, ios } = useInstall();
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 px-5 py-4">
      <div className="flex min-w-0 flex-1 basis-60 items-start gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-surface-2 text-ink-2">
          <MonitorSmartphone className="size-5" />
        </span>
        <div>
          <div className="text-[15px] font-medium">Install as an app</div>
          <div className="mt-0.5 text-sm text-muted">
            {installed
              ? 'You are using the installed app.'
              : ios
                ? 'Add LifeShelf to your home screen from Safari’s Share menu.'
                : 'Opens in its own window or from your home screen, works offline, and keeps reminders close.'}
          </div>
        </div>
      </div>
      <InstallButton size="sm" variant="secondary" />
    </div>
  );
}

/* ---------- theme ---------- */

const THEMES = [
  { value: 'system', label: 'Auto', icon: SunMoon },
  { value: 'light', label: 'Light', icon: Sun },
  { value: 'dark', label: 'Dark', icon: Moon },
] as const;

export function ThemeSwitch({ className }: { className?: string }) {
  const theme = useSettings().theme ?? 'system';
  return (
    <div role="radiogroup" aria-label="Theme" className={cn('grid grid-cols-3 rounded-xl border border-line bg-surface p-1', className)}>
      {THEMES.map(({ value, label, icon: Icon }) => (
        <button
          key={value}
          role="radio"
          aria-checked={theme === value}
          aria-label={label}
          title={label}
          onClick={() => updateSettings({ theme: value })}
          className={cn(
            'flex h-7 items-center justify-center rounded-lg transition-colors',
            theme === value ? 'bg-surface-2 text-ink shadow-soft' : 'text-muted hover:text-ink',
          )}
        >
          <Icon className="size-4" />
        </button>
      ))}
    </div>
  );
}

/** Single button that cycles Auto → Light → Dark, for the compact mobile header. */
export function ThemeCycleButton() {
  const theme = useSettings().theme ?? 'system';
  const i = THEMES.findIndex((t) => t.value === theme);
  const { icon: Icon, label } = THEMES[i];
  const next = THEMES[(i + 1) % THEMES.length];
  return (
    <IconButton label={`Theme: ${label}. Switch to ${next.label}`} onClick={() => updateSettings({ theme: next.value })}>
      <Icon className="size-[18px]" />
    </IconButton>
  );
}

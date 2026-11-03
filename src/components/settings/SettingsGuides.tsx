'use client';

import { ChevronDown } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { cn } from '@/components/ui/primitives';

const GUIDES: { title: string; steps: ReactNode[] }[] = [
  {
    title: 'Connect Google Drive',
    steps: [
      'Under Google Drive, select Sign in with Google and allow access to files LifeShelf creates.',
      'Choose Use a LifeShelf folder. It finds the folder from your other devices, or creates a green LifeShelf folder at the top of your Drive. The folder is checked to make sure it exists, is a folder, is not in the trash, and that you can add files to it.',
      'Inside are Warranties (one folder per purchase, named like "Dishwasher - Bosch (bought 2025-11-18)"), Medicines and Groceries & Household for photos, and Backups. A READ ME file explains the folder, so it is never mistaken for clutter.',
      'LifeShelf can only see files it created or folders you picked. The rest of your Drive stays private.'
    ],
  },
  {
    title: 'Turn on bill scanning',
    steps: [
      'Open Google AI Studio (aistudio.google.com/apikey) and sign in with any Google account. It is free.',
      'Select Create API key and copy the key. It starts with “AQ.”.',
      'In Settings, Bill scanning, paste the key and select Check and save. LifeShelf checks it with Google before saving.',
      'Now Scan a bill reads the product, date, price, seller and warranty for you to check. The free tier covers far more scans than a household needs, and the key stays on this device only.',
    ],
  },
  {
    title: 'Track medicines and groceries',
    steps: [
      'Open Medicines or Groceries & Household and select Add. Enter the name, expiry date and quantity. Manufacturing and purchase dates, and a photo of the pack, are optional.',
      'Items turn amber when they are about to expire and red once they have. Choose how early under Settings, Notifications.',
      'When something expires, dispose of it and select Mark disposed. It moves to Disposed, so your list shows only what is still usable.',
      'To clear several at once, select Select (or Select expired), then Disposed or Delete. Deleting shows a checklist so nothing is removed by accident.',
    ],
  },
  {
    title: 'Turn on notifications',
    steps: [
      'Open Reminders and select Turn on under Browser notifications, then allow notifications when your browser asks.',
      'You are alerted before medicines and groceries expire and when they do. New purchases get the default warranty reminder schedule from Settings, Notifications.',
      'Notifications are checked while LifeShelf is open, and any you missed appear the next time you open it. Installing it as an app keeps it one tap away.',
    ],
  },
  {
    title: 'Back up and restore',
    steps: [
      'Automatic backups are on by default. Every change is saved to the Backups folder in your Drive within a minute, while Google Drive is connected.',
      'History is kept for you: the latest 10 backups, one a day for a month and one a month for two years. Back up now makes a manual backup that is kept until you delete it.',
      'Restoring replaces what is on this device. Your current data is backed up first, so you can always switch back. Documents reconnect automatically when you use the same Google account.',
      'Download saves the same backup file to this device, for an extra copy outside Drive.',
    ],
  },
  {
    title: 'Manage documents',
    steps: [
      'On a purchase’s page, drop files into Documents or select Add. Pick a type first: invoice, bill scan, warranty card or other.',
      'Files are saved on this device right away and upload to Drive when you are online and connected.',
      'Use the menu on a document to preview, download, rename, replace or delete it. Deleted files go to your Drive trash for 30 days.',
      'If a file is deleted or moved out of reach in Drive, it is marked Missing in Drive. Your purchase details are never lost. Use Upload again to replace it.',
    ],
  },
  {
    title: 'Install the app on your phone or computer',
    steps: [
      'Android, Chrome or Edge: select Install app on Home or under Settings, Preferences, then confirm. LifeShelf appears with your other apps.',
      'iPhone or iPad: open LifeShelf in Safari, tap Share, then Add to Home Screen.',
      'Mac Safari: File, Add to Dock.',
      'The installed app opens full screen, works offline and keeps your data. Long-press its icon for Scan a bill, Add purchase and Reminders.',
    ],
  },
  {
    title: 'Move to another device',
    steps: [
      'Nothing to do on the old device: it backs up automatically.',
      'On the new device, open LifeShelf and select Restore from Drive on Home, then sign in with the same Google account. Your latest backup is found and restored.',
    ],
  },
];

export default function SettingsGuides() {
  const [open, setOpen] = useState<number | null>(0);
  return (
    <div className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface">
      {GUIDES.map((g, i) => (
        <div key={g.title}>
          <button
            onClick={() => setOpen(open === i ? null : i)}
            aria-expanded={open === i}
            className="flex w-full items-center justify-between px-5 py-4 text-left font-medium transition-colors hover:bg-surface-2"
          >
            {g.title}
            <ChevronDown className={cn('size-4 text-muted transition-transform', open === i && 'rotate-180')} />
          </button>
          {open === i && (
            <ol className="flex flex-col gap-3 px-5 pb-5">
              {g.steps.map((s, j) => (
                <li key={j} className="flex gap-3 text-sm leading-relaxed text-ink-2">
                  <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-surface-2 text-[11px] font-semibold text-muted tabular">{j + 1}</span>
                  <span>{s}</span>
                </li>
              ))}
            </ol>
          )}
        </div>
      ))}
    </div>
  );
}

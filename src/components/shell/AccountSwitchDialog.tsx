'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { cancelAccountSwitch, switchAccountAndErase, useAuth } from '@/lib/google/auth';
import { describeLoss, describeRisk } from '@/lib/backup/autobackup';
import { Dialog, closeDialogThen, toast } from '@/components/ui/overlay';
import { Button } from '@/components/ui/primitives';

export default function AccountSwitchDialog() {
  const router = useRouter();
  const { mismatch } = useAuth();
  const [busy, setBusy] = useState(false);
  const [loss, setLoss] = useState<string | null>(null);

  useEffect(() => {
    if (mismatch) void describeRisk().then((r) => setLoss(describeLoss(r)));
  }, [mismatch]);

  const erase = async () => {
    setBusy(true);
    await switchAccountAndErase();
    setBusy(false);
    toast(`Signed in as ${mismatch?.newEmail}`);
    closeDialogThen(() => router.push('/'));
  };

  return (
    <Dialog
      open={!!mismatch}
      onClose={cancelAccountSwitch}
      size="sm"
      title="This device has someone else’s data"
      footer={
        <>
          <Button variant="ghost" className="text-expired" onClick={erase} loading={busy}>
            Erase and continue
          </Button>
          <Button onClick={cancelAccountSwitch}>Keep it</Button>
        </>
      }
    >
      <div className="flex flex-col gap-3 text-[15px] text-ink-2">
        <p>
          The purchases saved in this browser belong to <strong>{mismatch?.ownerEmail}</strong>. To keep each account private,
          they can’t be used with <strong>{mismatch?.newEmail}</strong>.
        </p>
        {loss ? (
          <p className="rounded-xl bg-expired-soft px-4 py-3 text-ink">
            Erasing would permanently delete <strong>{loss}</strong>. Keep it, then sign in as {mismatch?.ownerEmail} so it can back
            up first.
          </p>
        ) : (
          <p>Everything here is already backed up to {mismatch?.ownerEmail}’s Google Drive, so erasing it from this browser is safe.</p>
        )}
      </div>
    </Dialog>
  );
}

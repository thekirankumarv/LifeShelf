'use client';

import { ensureAccessToken } from '@/lib/google/auth';
import { DriveAuthError } from '@/lib/google/drive';

type PickerNS = {
  PickerBuilder: new () => {
    addView(v: unknown): PickerBuilder;
    setOAuthToken(t: string): PickerBuilder;
    setDeveloperKey(k: string): PickerBuilder;
    setAppId(id: string): PickerBuilder;
    setTitle(t: string): PickerBuilder;
    setCallback(cb: (d: { action: string; docs?: { id: string; name: string }[] }) => void): PickerBuilder;
    build(): { setVisible(v: boolean): void };
  };
  DocsView: new (viewId: unknown) => {
    setIncludeFolders(v: boolean): unknown;
    setSelectFolderEnabled(v: boolean): unknown;
    setMimeTypes(m: string): unknown;
  };
  ViewId: { FOLDERS: unknown };
  Action: { PICKED: string; CANCEL: string };
};
type PickerBuilder = InstanceType<PickerNS['PickerBuilder']>;
type GapiWindow = Window & { gapi?: { load(n: string, cb: () => void): void }; google?: { picker: PickerNS } };

let loading: Promise<PickerNS> | null = null;

function loadPicker(): Promise<PickerNS> {
  loading ??= new Promise((resolve, reject) => {
    const w = window as GapiWindow;
    const done = () => w.gapi!.load('picker', () => resolve(w.google!.picker));
    if (w.gapi) return done();
    const s = Object.assign(document.createElement('script'), { src: 'https://apis.google.com/js/api.js', async: true });
    s.onload = done;
    s.onerror = () => {
      loading = null;
      reject(new Error('Could not load Google Picker. Check your connection.'));
    };
    document.head.appendChild(s);
  });
  return loading;
}

/** Opens Google's folder picker. Picking grants the app access under the drive.file scope. */
export async function pickDriveFolder(): Promise<{ id: string; name: string } | null> {
  const token = await ensureAccessToken();
  if (!token) throw new DriveAuthError();
  const picker = await loadPicker();
  const view = new picker.DocsView(picker.ViewId.FOLDERS);
  view.setIncludeFolders(true);
  view.setSelectFolderEnabled(true);
  view.setMimeTypes('application/vnd.google-apps.folder');
  return new Promise((resolve) => {
    new picker.PickerBuilder()
      .addView(view)
      .setOAuthToken(token)
      .setDeveloperKey(process.env.NEXT_PUBLIC_GOOGLE_API_KEY ?? '')
      .setAppId(process.env.NEXT_PUBLIC_GOOGLE_PICKER_APP_ID ?? '')
      .setTitle('Choose a folder for LifeShelf')
      .setCallback((d) => {
        if (d.action === picker.Action.PICKED) resolve(d.docs?.[0] ?? null);
        else if (d.action === picker.Action.CANCEL) resolve(null);
      })
      .build()
      .setVisible(true);
  });
}

export const pickerAvailable = () => !!process.env.NEXT_PUBLIC_GOOGLE_API_KEY && !!process.env.NEXT_PUBLIC_GOOGLE_PICKER_APP_ID;

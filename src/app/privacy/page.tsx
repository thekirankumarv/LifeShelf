import Link from 'next/link';
import { PageHeader } from '@/components/ui/primitives';

export const metadata = { title: 'Privacy policy' };

const CONTACT = 'dev.buildmode@gmail.com';

export default function PrivacyPage() {
  return (
    <article className="mx-auto max-w-2xl pb-16 text-[15px] leading-relaxed text-ink-2 [&_h2]:mt-10 [&_h2]:mb-3 [&_h2]:font-display [&_h2]:text-xl [&_h2]:font-semibold [&_h2]:text-ink [&_li]:mt-1.5 [&_p]:mt-3 [&_ul]:mt-3 [&_ul]:list-disc [&_ul]:pl-5 [&_a]:font-medium [&_a]:text-ink [&_a]:underline [&_a]:underline-offset-2">
      <PageHeader title="Privacy policy" subtitle="Last updated 3 November 2026" />

      <p>
        LifeShelf helps you keep track of warranties, medicines and groceries. It is built so that your information stays with you: there is no
        LifeShelf account, no LifeShelf database and no server that stores what you enter.
      </p>

      <h2>Where your information is kept</h2>
      <ul>
        <li><strong>On your device.</strong> Purchases, medicines, groceries, reminders and settings are stored in your browser’s own storage (IndexedDB) on the device you use.</li>
        <li><strong>In your Google Drive.</strong> If you connect Google Drive, LifeShelf saves your documents, photos and backups in a hidden folder in your own Drive. The files don’t show up when you browse Drive, though they use its storage.</li>
        <li>LifeShelf’s developer cannot see, access or recover any of this information.</li>
      </ul>

      <h2>Google account data</h2>
      <p>When you sign in with Google, LifeShelf asks for:</p>
      <ul>
        <li><strong>Your name, email address and profile picture</strong> (openid, email, profile), to show who is signed in and to keep one Google account’s data from being saved to another account’s Drive on a shared device.</li>
        <li><strong>Its own hidden folder in your Drive</strong> (drive.appdata), to save and read your documents, photos and backups.</li>
        <li><strong>Files LifeShelf made in your Drive</strong> (drive.file), to copy files from the visible folder that earlier versions used. LifeShelf cannot see any other files in your Drive.</li>
      </ul>
      <p>
        This data is used only to provide these features to you. It is never sold, shared with anyone else, used for advertising, or used to
        train AI models. The sign-in token is kept in your browser and sent only to Google.
      </p>
      <p>
        LifeShelf’s use and transfer of information received from Google APIs adheres to the{' '}
        <a href="https://developers.google.com/terms/api-services-user-data-policy" target="_blank" rel="noopener noreferrer">Google API Services User Data Policy</a>, including the Limited Use requirements.
      </p>

      <h2>Bill scanning</h2>
      <p>
        Bill scanning is optional and uses a Google Gemini API key that you create and add yourself. The key is stored only in your browser.
        When you scan a bill, the image or PDF is sent directly from your device to Google’s Gemini API under your key, and is subject to{' '}
        <a href="https://ai.google.dev/gemini-api/terms" target="_blank" rel="noopener noreferrer">Google’s Gemini API terms</a>. On Gemini’s free tier, Google may use
        what you send to improve its products. LifeShelf does not receive or keep your bills.
      </p>

      <h2>Hosting</h2>
      <p>
        The LifeShelf website is served by Vercel. Like any website host, Vercel may keep standard request logs, such as IP addresses and
        pages requested, for security and reliability. LifeShelf has no analytics, advertising or tracking cookies.
      </p>

      <h2>Your choices</h2>
      <ul>
        <li><strong>Remove data from a device:</strong> Settings, Account, Sign out and remove data.</li>
        <li><strong>Remove data from Drive:</strong> in Google Drive on a computer, open Settings, Manage apps, and delete LifeShelf’s hidden app data. If you used an earlier version, also delete the LifeShelf folder.</li>
        <li>
          <strong>Revoke Google access:</strong> remove LifeShelf at{' '}
          <a href="https://myaccount.google.com/permissions" target="_blank" rel="noopener noreferrer">myaccount.google.com/permissions</a>.
        </li>
      </ul>

      <h2>Children</h2>
      <p>LifeShelf is not directed at children under 13.</p>

      <h2>Changes and contact</h2>
      <p>
        If this policy changes, the new version will be posted here with a new date. Questions: <a href={`mailto:${CONTACT}`}>{CONTACT}</a>. See also the{' '}
        <Link href="/terms">terms of service</Link>.
      </p>
    </article>
  );
}

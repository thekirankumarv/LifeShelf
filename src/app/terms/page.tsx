import Link from 'next/link';
import { PageHeader } from '@/components/ui/primitives';

export const metadata = { title: 'Terms of service' };

const CONTACT = 'dev.buildmode@gmail.com';

export default function TermsPage() {
  return (
    <article className="mx-auto max-w-2xl pb-16 text-[15px] leading-relaxed text-ink-2 [&_h2]:mt-10 [&_h2]:mb-3 [&_h2]:font-display [&_h2]:text-xl [&_h2]:font-semibold [&_h2]:text-ink [&_li]:mt-1.5 [&_p]:mt-3 [&_ul]:mt-3 [&_ul]:list-disc [&_ul]:pl-5 [&_a]:font-medium [&_a]:text-ink [&_a]:underline [&_a]:underline-offset-2">
      <PageHeader title="Terms of service" subtitle="Last updated 3 November 2026" />

      <p>By using LifeShelf you agree to these terms. If you don’t agree, please don’t use it.</p>

      <h2>The service</h2>
      <p>
        LifeShelf is a free tool for keeping track of warranties, medicines and groceries. Your information is stored on your device and, if you
        choose, in your own Google Drive. How it is handled is described in the <Link href="/privacy">privacy policy</Link>.
      </p>

      <h2>Your responsibilities</h2>
      <ul>
        <li>You are responsible for the information you enter and for keeping backups. Clearing your browser’s data removes what is stored on that device.</li>
        <li>Your use of Google Drive and the Gemini API is also governed by Google’s terms, and any Gemini usage counts against your own key’s limits.</li>
        <li>Don’t use LifeShelf to break the law or to interfere with the service.</li>
      </ul>

      <h2>Not medical or legal advice</h2>
      <p>
        Expiry dates, reminders and scanned details are aids, not guarantees. Always check the label before using a medicine or food, follow
        your doctor’s and pharmacist’s advice, and check the seller’s or manufacturer’s actual warranty terms before relying on them.
      </p>

      <h2>No warranty</h2>
      <p>
        LifeShelf is provided “as is”, without warranties of any kind. Reminders and notifications may be delayed or missed, for example when the
        app is closed or notifications are blocked. To the extent the law allows, LifeShelf’s developer is not liable for any loss arising from
        its use, including missed expiries, lost data or warranty claims.
      </p>

      <h2>Changes</h2>
      <p>These terms may change. The new version will be posted here with a new date, and continuing to use LifeShelf means you accept it.</p>

      <h2>Contact</h2>
      <p>
        Questions: <a href={`mailto:${CONTACT}`}>{CONTACT}</a>
      </p>
    </article>
  );
}

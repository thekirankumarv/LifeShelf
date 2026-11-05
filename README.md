# LifeShelf

Keep track of what you own and when it runs out. LifeShelf brings warranties, medicines, groceries and personal care into one place, tells you before anything expires, and keeps your data in your own browser and Google Drive.

**Live demo:** [lifeshelf-app.vercel.app](https://lifeshelf-app.vercel.app)

![LifeShelf home](docs/screenshots/01-home.png)

## Features

**Warranties**
- Add purchases by scanning a bill (photo or PDF) or by hand. Scanned details are shown for review before saving. Scanning uses each person's own free Gemini API key, added in **Settings → Bill scanning**.
- Expiry dates are worked out from the purchase date and warranty length. Each warranty shows a timeline of coverage used and left.
- Invoices, bill photos and warranty cards are stored in a Google Drive folder per purchase. You can preview, download, rename, replace or delete them.
- Customer care numbers, service centres, warranty terms, claim history and extended warranties.
- Reminders before coverage ends: several per purchase, at custom times, with optional repeats.

**Medicines**, **Groceries & Household** and **Personal care**
- Independent sections, each with its own fields:
  - Medicines: strength, form, batch number, dosage, prescribed for.
  - Groceries: category and where the item is kept.
  - Personal care: when it was opened and how many months it lasts after opening (the open-jar "12M" symbol). It expires on whichever comes first.
- Each section is one entry in `SECTIONS` (`src/lib/items.ts`); adding another is mostly config.
- Lists filter by category with chips.
- All record manufacturing, purchase and expiry dates, quantity and unit, and optional photos from the camera or gallery.
- Items turn amber as they near expiry and red once they expire. Each section shows an expired banner, and Home and the navigation show counts.
- Notifications when an item enters its warning window and again when it expires.
- Mark items as disposed, one at a time or all expired at once. Disposed items move to their own list and can be brought back.
- Bulk selection, with a delete checklist: untick anything to keep, and confirm before anything is removed.

**Everywhere**
- Prices in rupees with Indian digit grouping (₹1,49,999).
- Search, filters and sorting in every section.
- Installable as an app on phones and computers (PWA). It works offline and has home-screen shortcuts.
- Light, dark and automatic themes.
- Automatic backups to Google Drive, with restore on any device.

## Screenshots

| Medicines | Expired medicine | Delete checklist |
| --- | --- | --- |
| ![Medicines](docs/screenshots/03-medicines.png) | ![Expired medicine](docs/screenshots/04-medicine-expired-detail.png) | ![Delete checklist](docs/screenshots/10-delete-checklist.png) |

| Groceries & Household | Add medicine | Warranty detail |
| --- | --- | --- |
| ![Groceries](docs/screenshots/12-groceries.png) | ![Add medicine](docs/screenshots/07-add-medicine.png) | ![Warranty detail](docs/screenshots/17-warranty-detail.png) |

| Warranties | Reminders | Settings |
| --- | --- | --- |
| ![Warranties](docs/screenshots/15-warranties.png) | ![Reminders](docs/screenshots/22-reminders.png) | ![Settings](docs/screenshots/23-settings.png) |

| Dark mode | Mobile | Mobile bulk selection |
| --- | --- | --- |
| ![Dark mode](docs/screenshots/27-dark-medicines.png) | ![Mobile](docs/screenshots/33-mobile-medicines.png) | ![Mobile bulk selection](docs/screenshots/41-mobile-bulk-select.png) |

All 43 screens (desktop, tablet, mobile, dark mode and dialogs) are in [`docs/screenshots`](docs/screenshots).

## Tech stack

- [Next.js](https://nextjs.org) 16 (App Router), React 19, TypeScript
- Tailwind CSS 4, [Motion](https://motion.dev), [Lucide](https://lucide.dev) icons
- [Dexie](https://dexie.org) over IndexedDB for local data
- Google Identity Services, Google Drive API and Google Picker
- Gemini API (free tier, each user's own key) for bill scanning

There is no database server, paid storage or backend: the app is static pages talking straight to Google.

## Getting started

```bash
git clone https://github.com/thekirankumarv/LifeShelf.git
cd LifeShelf
cp .env.example .env.local    # fill in the values below
npm install
npm run dev                   # http://localhost:3000
```

| Script | What it does |
| --- | --- |
| `npm run dev` | Development server |
| `npm run build` / `npm start` | Production build and server |
| `npm run lint` | ESLint |
| `npm run check` | Checks for date maths, reminders, expiry rules, backups and input validation |

### Configuration

| Variable | Where it is used | Purpose |
| --- | --- | --- |
| `NEXT_PUBLIC_GOOGLE_CLIENT_ID` | Browser | Google sign-in and Drive access |
| `NEXT_PUBLIC_GOOGLE_API_KEY` | Browser | Optional. Enables "Choose a folder" (Google Picker) |
| `NEXT_PUBLIC_GOOGLE_PICKER_APP_ID` | Browser | Optional. Google Cloud project number, for the Picker |

### Google setup (free)

1. In [Google Cloud Console](https://console.cloud.google.com/apis/credentials), create an OAuth client ID of type **Web application**. Add `http://localhost:3000` and your production address under **Authorized JavaScript origins**.
2. Enable the **Google Drive API**. To let people pick an existing folder, also enable the **Google Picker API** and create an API key restricted to your site and the Picker API.
3. Publish the OAuth consent screen. The app only uses the `drive.file` scope, which is non-sensitive and needs no Google review.
4. Bill scanning needs no setup here. Each person creates a free key at [Google AI Studio](https://aistudio.google.com/apikey) and adds it in **Settings → Bill scanning**.

## Project structure

```
src/
  app/                    Pages
    medicines/            Medicines section
    groceries/            Groceries & Household section
    personal-care/        Personal care section
    purchases/            Warranties list and purchase detail
    reminders/  settings/
  components/
    shell/                App layout, navigation, providers, install and backup prompts
    ui/                   Buttons, fields, dialogs, toasts
    warranties/           Purchase form, cards, documents, reminders
    items/                Medicines and groceries: list, detail, add/edit, bulk actions
    settings/             Setup guides
  lib/
    google/               Sign-in, Drive, Picker, Drive folder layout
    backup/               Backup files, automatic backups, retention rules, input validation
    db.ts                 IndexedDB schema and migrations
    items.ts, item-rules.ts   Medicines and groceries
    warranty.ts           Warranty dates and reminder scheduling
    notify.ts             Notifications
    gemini.ts, scan.ts    Bill scanning with the user's Gemini key
    documents.ts          Uploads and Drive sync
tests/                    Runnable checks (npm run check)
public/                   Icons, manifest images, service worker
docs/screenshots/         Screenshots
```

## How your data is kept

- **On the device:** warranties, medicines, groceries, reminders and settings are stored in the browser's IndexedDB. The app works offline.
- **In your Google Drive:** documents, photos and backups.

  ```
  LifeShelf/                      green folder, with a description in Drive
    READ ME - LifeShelf.txt       explains the folder
    Warranties/                   a folder per purchase
    Medicines/                    photos
    Groceries & Household/        photos
    Backups/
  ```

- **Backups:**
  - Every change is backed up to Drive automatically within a minute while Drive is connected.
  - History is kept: the latest 10, one per day for a month and one per month for two years. Manual backups are kept until you delete them.
  - Restoring first saves what is currently on the device, so it can be undone.
  - A new device offers to restore, and doesn't back up until you choose.
- **Storage limits:** a record takes a few KB. Browsers allow far more than that ([MDN](https://developer.mozilla.org/en/docs/Web/API/IndexedDB_API/Browser_storage_limits_and_eviction_criteria)). Safari clears data for websites not opened for 7 days, but installed home-screen apps are exempt, and automatic backups cover the rest.

## Security

- **No shared data store.** Each person's records live in their own browser and their own Drive, and the server keeps nothing.
- **Bill scanning.** Each person uses their own Gemini API key. It is checked with Google before it is saved, kept only in that browser, and never included in backups. Bills go straight from the device to Google. On Gemini's free tier, Google may use them to improve its products.
- **One account per device.** Local data belongs to the first Google account that signs in. Another account on the same browser can't send that data to its own Drive. "Sign out and remove data" backs up first, then clears the device.
- **Restored data is validated.** Backups and Drive metadata are checked field by field. Links may only point to Google Drive.
- **Strict headers.** A Content-Security-Policy that only allows Google's sign-in, Drive and Picker hosts, plus HSTS, frame blocking, `nosniff` and a limited permissions policy.

### Before going live

- [ ] Only your production address under the OAuth client's authorized origins
- [ ] API key restricted to your site and the Google Picker API
- [ ] OAuth consent screen published
- [ ] Served over HTTPS (Vercel and Netlify do this by default)

## Known limits

- Browser notifications only appear while LifeShelf is open. Missed alerts show the next time it opens.
- The Google Drive sign-in lasts about an hour. When it lapses, the app shows that changes are waiting and asks you to reconnect.
- Chrome can't display HEIC photos, so they show a download option instead. Safari and Google Drive preview them.

## License

[MIT](LICENSE)

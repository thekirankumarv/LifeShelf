import Dexie, { type Table } from 'dexie';

export type DocumentKind = 'invoice' | 'bill' | 'warranty_card' | 'other';
export type SyncState = 'synced' | 'pending' | 'missing' | 'error';

export interface ProductDocument {
  id: string;
  name: string;
  type: DocumentKind;
  driveFileId: string;
  mimeType?: string;
  size?: number;
  addedAt?: string;
  syncState?: SyncState;
  /** In Drive's hidden folder. Files from earlier versions stay in the visible one until they are copied. */
  hidden?: boolean;
}

export interface Reminder {
  id: string;
  /** Days before expiry. Ignored when `date` is set. */
  daysBefore: number;
  /** Explicit yyyy-MM-dd date, overrides `daysBefore`. */
  date?: string;
  time?: string;
  enabled: boolean;
  /** Repeat every N days after the first trigger, until expiry. */
  repeatEveryDays?: number;
  lastFiredAt?: string;
}

export interface Claim {
  id: string;
  date: string;
  reference?: string;
  description: string;
  outcome?: 'open' | 'resolved' | 'rejected';
}

/** Only `claimed` and `extended` are stored intent; time-based states are derived. */
export type StoredStatus = 'active' | 'expiring' | 'expired' | 'claimed' | 'extended';

export interface Product {
  id?: number;
  name: string;
  brand: string;
  model: string;
  purchaseDate: string;
  warrantyDurationMonths: number;
  expiryDate: string;
  price: number;
  currency: string;
  notes: string;
  category: string;
  sellerName?: string;
  invoiceNumber?: string;
  documents: ProductDocument[];
  customerCareNumber?: string;
  serviceCenterDetails?: string;
  claimInstructions?: string;
  warrantyTerms?: string;
  reminders: Reminder[];
  status: StoredStatus;
  originalExpiryDate?: string;
  claims?: Claim[];
  createdAt?: string;
  updatedAt?: string;
}

export type ItemSection = 'medicine' | 'grocery' | 'care';
/** Only `disposed` is stored intent; fresh, expiring and expired are derived from the expiry date. */
type ItemStoredStatus = 'active' | 'disposed';

export interface ItemImage {
  id: string;
  name: string;
  mimeType?: string;
  driveFileId: string;
  syncState: SyncState;
  /** Small JPEG data URL, so lists show photos offline and backups stay small. */
  thumb?: string;
  hidden?: boolean;
}

/** A medicine or a grocery/household item. Both sections share storage; each has its own fields and screens. */
export interface Item {
  id?: number;
  section: ItemSection;
  name: string;
  brand?: string;
  /** Medicines: tablet, syrup… Groceries: dairy, cleaning… */
  category?: string;
  purchaseDate?: string;
  manufactureDate?: string;
  expiryDate: string;
  quantity: number;
  unit?: string;
  packSize?: number;
  packUnit?: string;
  /** Medicines only. */
  strength?: string;
  batchNumber?: string;
  prescribedFor?: string;
  dosage?: string;
  /** Groceries only: pantry, fridge, freezer… */
  storage?: string;
  notes?: string;
  images: ItemImage[];
  status: ItemStoredStatus;
  disposedAt?: string;
  notifiedSoonAt?: string;
  notifiedExpiredAt?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface Category {
  id?: number;
  name: string;
  isDefault: boolean;
}

export interface AppSettings {
  id: number;
  /** Whether files and backups go to Drive. Stays with the device. */
  driveOn?: boolean;
  /** Visible folder used by earlier versions. */
  googleDriveFolderId?: string;
  browserNotificationsEnabled?: boolean;
  defaultReminderDays?: number[];
  defaultReminderTime?: string;
  expiringSoonDays?: number;
  /** Days before expiry when a medicine counts as expiring soon. */
  medicineSoonDays?: number;
  groceriesSoonDays?: number;
  careSoonDays?: number;
  expiryAlerts?: boolean;
  theme?: 'system' | 'light' | 'dark';
  lastBackupAt?: string;
  lastSyncAt?: string;
  autoBackup?: boolean;
  /** Google account this device's data belongs to. Never included in backups. */
  ownerUid?: string;
  ownerEmail?: string;
}

/** Local copy of a file waiting to be uploaded to Drive. */
interface PendingUpload {
  docId: string;
  /** Warranty document… */
  productId?: number;
  /** …or a medicine/grocery photo. */
  itemId?: number;
  blob: Blob;
  /** The file takes the place of one already in Drive. */
  replaces?: boolean;
}

const DEFAULT_CATEGORIES = [
  'Electronics',
  'Home Appliances',
  'Vehicles',
  'Furniture',
  'Personal Gadgets',
  'Accessories',
];

class MyWarrantyDB extends Dexie {
  products!: Table<Product, number>;
  categories!: Table<Category, number>;
  settings!: Table<AppSettings, number>;
  pendingUploads!: Table<PendingUpload, string>;
  items!: Table<Item, number>;

  constructor() {
    super('MyWarrantyDB');
    this.version(1).stores({
      products: '++id, name, brand, category, expiryDate, status',
      categories: '++id, name, isDefault',
      settings: 'id',
    });
    this.version(2)
      .stores({
        products: '++id, name, brand, category, expiryDate, purchaseDate, status, invoiceNumber',
        categories: '++id, name, isDefault',
        settings: 'id',
        pendingUploads: 'docId, productId',
      })
      .upgrade((tx) =>
        tx
          .table('products')
          .toCollection()
          .modify((p: Product) => normalizeProduct(p)),
      );
    this.version(3)
      .stores({
        products: '++id, name, brand, category, expiryDate, purchaseDate, status, invoiceNumber',
        categories: '++id, name, isDefault',
        settings: 'id',
        pendingUploads: 'docId, productId, itemId',
        items: '++id, section, name, expiryDate, status, createdAt',
      })
      // Prices are shown in rupees throughout.
      .upgrade((tx) => tx.table('products').toCollection().modify((p: Product) => void (p.currency = 'INR')));
    // Personal care became its own section; items filed under the old grocery category move there.
    this.version(4).stores({}).upgrade((tx) =>
      tx
        .table('items')
        .where('section')
        .equals('grocery')
        .modify((i: Item) => {
          if (i.category !== 'Personal care') return;
          i.section = 'care';
          i.category = undefined;
          i.storage = undefined;
        }),
    );
  }
}

export const db = new MyWarrantyDB();

export const uid = () => crypto.randomUUID();

/** Fills fields added after v1 so older records and backups stay usable. */
function normalizeProduct(p: Product): Product {
  p.documents = (p.documents ?? []).map((d) => ({
    ...d,
    id: d.id ?? uid(),
    type: d.type ?? 'other',
    syncState: d.syncState ?? (d.driveFileId ? 'synced' : 'pending'),
  }));
  p.reminders = (p.reminders ?? []).map((r) => ({ ...r, id: r.id ?? uid(), time: r.time ?? '09:00' }));
  p.claims = p.claims ?? [];
  p.notes = p.notes ?? '';
  p.brand = p.brand ?? '';
  p.model = p.model ?? '';
  p.currency = 'INR';
  if (!['claimed', 'extended'].includes(p.status)) p.status = 'active';
  return p;
}

/** Adds default categories and settings when missing. Safe inside an open transaction on those tables. */
export async function seedDefaults() {
  if ((await db.categories.count()) === 0) {
    await db.categories.bulkAdd(DEFAULT_CATEGORIES.map((name) => ({ name, isDefault: true })));
  }
  if (!(await db.settings.get(1))) await db.settings.add(DEFAULT_SETTINGS);
}

let initPromise: Promise<void> | null = null;

export function initDB() {
  initPromise ??= db.transaction('rw', db.categories, db.settings, seedDefaults);
  return initPromise;
}

export const DEFAULT_SETTINGS: AppSettings = {
  id: 1,
  browserNotificationsEnabled: true,
  defaultReminderDays: [30, 15, 7, 1],
  defaultReminderTime: '09:00',
  expiringSoonDays: 30,
  medicineSoonDays: 30,
  groceriesSoonDays: 3,
  careSoonDays: 30,
  expiryAlerts: true,
  theme: 'system',
  autoBackup: true,
};

export async function getSettings(): Promise<AppSettings> {
  return { ...DEFAULT_SETTINGS, ...(await db.settings.get(1)) };
}

/** Devices connected before `driveOn` existed have a folder instead. */
export const usesDrive = (s: AppSettings) => s.driveOn ?? !!s.googleDriveFolderId;

export const updateSettings = (changes: Partial<AppSettings>) => db.settings.update(1, changes);

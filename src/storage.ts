import { DEFAULT_SETTINGS, DailyReview, FluidEvent, Settings, VoidEvent } from './types';

const DB_NAME = 'fluid-void-diary-db';
const DB_VERSION = 1;
const SETTINGS_KEY = 'fluid-void-diary-settings-v1';

type StoreName = 'fluidEvents' | 'voidEvents' | 'dailyReviews';

let dbPromise: Promise<IDBDatabase> | undefined;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;

  const promise = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('fluidEvents')) {
        const store = db.createObjectStore('fluidEvents', { keyPath: 'id' });
        store.createIndex('timestamp', 'timestamp', { unique: false });
      }
      if (!db.objectStoreNames.contains('voidEvents')) {
        const store = db.createObjectStore('voidEvents', { keyPath: 'id' });
        store.createIndex('timestamp', 'timestamp', { unique: false });
      }
      if (!db.objectStoreNames.contains('dailyReviews')) {
        db.createObjectStore('dailyReviews', { keyPath: 'date' });
      }
    };

    request.onblocked = () => reject(new Error('Database upgrade is blocked'));
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      request.result.onversionchange = () => request.result.close();
      resolve(request.result);
    };
  });

  dbPromise = promise.catch((error) => {
    dbPromise = undefined;
    throw error;
  });

  return dbPromise;
}

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  });
}

function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
}

async function getAll<T>(storeName: StoreName): Promise<T[]> {
  const db = await openDb();
  const transaction = db.transaction(storeName, 'readonly');
  return requestToPromise<T[]>(transaction.objectStore(storeName).getAll());
}

async function put<T>(storeName: StoreName, value: T): Promise<void> {
  const db = await openDb();
  const transaction = db.transaction(storeName, 'readwrite');
  transaction.objectStore(storeName).put(value);
  await transactionDone(transaction);
}

async function remove(storeName: StoreName, id: string): Promise<void> {
  const db = await openDb();
  const transaction = db.transaction(storeName, 'readwrite');
  transaction.objectStore(storeName).delete(id);
  await transactionDone(transaction);
}

export async function loadFluidEvents(): Promise<FluidEvent[]> {
  return getAll<FluidEvent>('fluidEvents');
}

export async function saveFluidEvent(event: FluidEvent): Promise<void> {
  return put('fluidEvents', event);
}

export async function deleteFluidEvent(id: string): Promise<void> {
  return remove('fluidEvents', id);
}

export async function loadVoidEvents(): Promise<VoidEvent[]> {
  return getAll<VoidEvent>('voidEvents');
}

export async function saveVoidEvent(event: VoidEvent): Promise<void> {
  return put('voidEvents', event);
}

export async function deleteVoidEvent(id: string): Promise<void> {
  return remove('voidEvents', id);
}

export async function loadDailyReviews(): Promise<DailyReview[]> {
  return getAll<DailyReview>('dailyReviews');
}

export async function saveDailyReview(review: DailyReview): Promise<void> {
  return put('dailyReviews', review);
}

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<Settings>;
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      fluidQuickVolumesMl:
        Array.isArray(parsed.fluidQuickVolumesMl) && parsed.fluidQuickVolumesMl.length > 0
          ? parsed.fluidQuickVolumesMl.filter((value) => Number.isFinite(value) && value > 0)
          : DEFAULT_SETTINGS.fluidQuickVolumesMl,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(settings: Settings): void {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
}

export async function clearAllDiaryData(): Promise<void> {
  const db = await openDb();
  const transaction = db.transaction(['fluidEvents', 'voidEvents', 'dailyReviews'], 'readwrite');
  transaction.objectStore('fluidEvents').clear();
  transaction.objectStore('voidEvents').clear();
  transaction.objectStore('dailyReviews').clear();
  await transactionDone(transaction);
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(DEFAULT_SETTINGS));
  } catch {
    // Diary data has been cleared; settings will fall back to defaults on the next load if storage is unavailable.
  }
}

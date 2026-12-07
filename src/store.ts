// Everything stays on this device: sheets in IndexedDB, small settings in localStorage.
// Both are wrapped so the app still works (for this visit) when storage is blocked.

export type SheetOrigin = 'paste' | 'md' | 'pdf' | 'sample';

export interface Sheet {
  id: string;
  title: string;
  source: string; // Markdown
  origin: SheetOrigin;
  created: number;
  opened: number;
}

export interface ReaderSettings {
  size: number;
  focus: boolean;
  anchor?: { index: number; offset: number };
  scrollY?: number;
}

const DB_NAME = 'zen-mode';
const STORE = 'sheets';
const memory = new Map<string, Sheet>();
let dbPromise: Promise<IDBDatabase | null> | null = null;

function openDb(): Promise<IDBDatabase | null> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' });
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T | undefined> {
  return openDb().then(
    (db) =>
      new Promise<T | undefined>((resolve) => {
        if (!db) return resolve(undefined);
        try {
          const req = fn(db.transaction(STORE, mode).objectStore(STORE));
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => resolve(undefined);
        } catch {
          resolve(undefined);
        }
      }),
  );
}

export async function storageAvailable(): Promise<boolean> {
  return (await openDb()) !== null;
}

export async function listSheets(): Promise<Sheet[]> {
  const fromDb = (await run<Sheet[]>('readonly', (s) => s.getAll())) ?? [];
  const all = new Map<string, Sheet>();
  for (const s of fromDb) all.set(s.id, s);
  for (const s of memory.values()) all.set(s.id, s);
  return [...all.values()].sort((a, b) => b.opened - a.opened);
}

export async function getSheet(id: string): Promise<Sheet | undefined> {
  return memory.get(id) ?? (await run<Sheet>('readonly', (s) => s.get(id)));
}

export async function saveSheet(sheet: Sheet): Promise<void> {
  const ok = await run('readwrite', (s) => s.put(sheet));
  if (ok === undefined) memory.set(sheet.id, sheet);
  else memory.delete(sheet.id);
}

export async function deleteSheet(id: string): Promise<void> {
  memory.delete(id);
  await run('readwrite', (s) => s.delete(id));
  try { localStorage.removeItem(settingsKey(id)); } catch { /* storage blocked */ }
}

export function newId(): string {
  try {
    return crypto.randomUUID();
  } catch {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
  }
}

const settingsKey = (id: string) => `zen:v1:sheet:${id}`;
const PREFS_KEY = 'zen:v1:prefs';

export const DEFAULT_SIZE = 19;
export const MIN_SIZE = 15;
export const MAX_SIZE = 26;

function readJson<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch { /* storage blocked or full: settings just won't persist */ }
}

/** Per-sheet settings, falling back to the last size/focus the reader used anywhere. */
export function loadSettings(id: string): ReaderSettings {
  const prefs = readJson<Partial<ReaderSettings>>(PREFS_KEY) ?? {};
  const own = readJson<Partial<ReaderSettings>>(settingsKey(id)) ?? {};
  const size = Number(own.size ?? prefs.size ?? DEFAULT_SIZE);
  return {
    size: Math.min(MAX_SIZE, Math.max(MIN_SIZE, Number.isFinite(size) ? size : DEFAULT_SIZE)),
    focus: own.focus ?? prefs.focus ?? true,
    anchor: own.anchor,
    scrollY: own.scrollY,
  };
}

export function storeSettings(id: string, s: ReaderSettings): void {
  writeJson(settingsKey(id), s);
  writeJson(PREFS_KEY, { size: s.size, focus: s.focus });
}

// Local project storage in IndexedDB. Nothing leaves the device.
import type { Arrangement } from '../music/arrangement';

export interface ProjectRecord {
  id: string;
  name: string;
  updated: number;
  demo: boolean;
  file: ArrayBuffer | null; // original encoded audio as the user loaded it
  fileType: string;
  arr: Arrangement;
  favorites: Arrangement[];
  bpm: number;
  key: { root: number; minor: boolean };
  voice: { sr: number; data: Float32Array[] } | null; // custom pad 16 audio
  groupGains: number[];
}

const DB = 'resample';
const STORE = 'projects';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const req = fn(t.objectStore(STORE));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export const saveProject = (p: ProjectRecord) => tx('readwrite', (s) => s.put(p));
export const loadProject = (id: string) => tx<ProjectRecord | undefined>('readonly', (s) => s.get(id));
export const deleteProject = (id: string) => tx('readwrite', (s) => s.delete(id));

export async function listProjects(): Promise<{ id: string; name: string; updated: number }[]> {
  const all = await tx<ProjectRecord[]>('readonly', (s) => s.getAll());
  return all.map((p) => ({ id: p.id, name: p.name, updated: p.updated })).sort((a, b) => b.updated - a.updated);
}

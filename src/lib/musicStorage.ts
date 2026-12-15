import type { Track } from '../types';

const DATABASE_NAME = 'music-library';
const DATABASE_VERSION = 1;
const STORE_NAME = 'tracks';

export type StoredTrack = Omit<Track, 'src'> & {
  file: Blob;
  position: number;
};

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);

    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(STORE_NAME)) {
        database.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('No se pudo abrir la biblioteca local.'));
    request.onblocked = () => reject(new Error('La biblioteca local está bloqueada por otra pestaña.'));
  });
}

export async function readStoredTracks(): Promise<StoredTrack[]> {
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, 'readonly');
    const request = transaction.objectStore(STORE_NAME).getAll() as IDBRequest<StoredTrack[]>;
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('No se pudo leer la biblioteca local.'));
    transaction.oncomplete = () => database.close();
    transaction.onerror = () => database.close();
    transaction.onabort = () => database.close();
  });
}

export async function saveStoredTracks(tracks: StoredTrack[]): Promise<void> {
  if (tracks.length === 0) return;
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, 'readwrite');
    const store = transaction.objectStore(STORE_NAME);
    tracks.forEach((track) => store.put(track));
    transaction.oncomplete = () => {
      database.close();
      resolve();
    };
    transaction.onerror = () => {
      database.close();
      reject(transaction.error ?? new Error('No se pudo guardar la música.'));
    };
    transaction.onabort = () => {
      database.close();
      reject(transaction.error ?? new Error('Se canceló el guardado de música.'));
    };
  });
}

export async function deleteStoredTrack(id: string): Promise<void> {
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, 'readwrite');
    transaction.objectStore(STORE_NAME).delete(id);
    transaction.oncomplete = () => {
      database.close();
      resolve();
    };
    transaction.onerror = () => {
      database.close();
      reject(transaction.error ?? new Error('No se pudo quitar la canción guardada.'));
    };
    transaction.onabort = () => {
      database.close();
      reject(transaction.error ?? new Error('Se canceló la eliminación de la canción.'));
    };
  });
}

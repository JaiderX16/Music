import type { Playlist, Track } from '../types';
import type { TrackAnalysis } from './dj/types';

const DATABASE_NAME = 'music-library';
const DATABASE_VERSION = 3;
const STORE_NAME = 'tracks';
const PLAYLIST_STORE_NAME = 'playlists';
const ANALYSIS_STORE_NAME = 'analysis';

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
      if (!database.objectStoreNames.contains(PLAYLIST_STORE_NAME)) {
        database.createObjectStore(PLAYLIST_STORE_NAME, { keyPath: 'id' });
      }
      if (!database.objectStoreNames.contains(ANALYSIS_STORE_NAME)) {
        database.createObjectStore(ANALYSIS_STORE_NAME, { keyPath: 'trackId' });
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
    const transaction = database.transaction([STORE_NAME, PLAYLIST_STORE_NAME, ANALYSIS_STORE_NAME], 'readwrite');
    transaction.objectStore(STORE_NAME).delete(id);
    transaction.objectStore(ANALYSIS_STORE_NAME).delete(id);
    const playlists = transaction.objectStore(PLAYLIST_STORE_NAME);
    const request = playlists.getAll() as IDBRequest<Playlist[]>;
    request.onsuccess = () => {
      request.result.forEach((playlist) => {
        if (playlist.trackIds.includes(id)) {
          playlists.put({ ...playlist, trackIds: playlist.trackIds.filter((trackId) => trackId !== id) });
        }
      });
    };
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

export async function setStoredTrackFavorite(id: string, isFavorite: boolean): Promise<void> {
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, 'readwrite');
    const store = transaction.objectStore(STORE_NAME);
    const request = store.get(id) as IDBRequest<StoredTrack | undefined>;
    request.onsuccess = () => {
      if (request.result) store.put({ ...request.result, isFavorite });
    };
    transaction.oncomplete = () => {
      database.close();
      resolve();
    };
    transaction.onerror = () => {
      database.close();
      reject(transaction.error ?? new Error('No se pudo actualizar el favorito.'));
    };
    transaction.onabort = () => {
      database.close();
      reject(transaction.error ?? new Error('Se canceló la actualización del favorito.'));
    };
  });
}

export async function readStoredPlaylists(): Promise<Playlist[]> {
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(PLAYLIST_STORE_NAME, 'readonly');
    const request = transaction.objectStore(PLAYLIST_STORE_NAME).getAll() as IDBRequest<Playlist[]>;
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('No se pudieron leer las playlists.'));
    transaction.oncomplete = () => database.close();
    transaction.onerror = () => database.close();
    transaction.onabort = () => database.close();
  });
}

export async function saveStoredPlaylist(playlist: Playlist): Promise<void> {
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(PLAYLIST_STORE_NAME, 'readwrite');
    transaction.objectStore(PLAYLIST_STORE_NAME).put(playlist);
    transaction.oncomplete = () => {
      database.close();
      resolve();
    };
    transaction.onerror = () => {
      database.close();
      reject(transaction.error ?? new Error('No se pudo guardar la playlist.'));
    };
    transaction.onabort = () => {
      database.close();
      reject(transaction.error ?? new Error('Se canceló el guardado de la playlist.'));
    };
  });
}

export async function deleteStoredPlaylist(id: string): Promise<void> {
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(PLAYLIST_STORE_NAME, 'readwrite');
    transaction.objectStore(PLAYLIST_STORE_NAME).delete(id);
    transaction.oncomplete = () => {
      database.close();
      resolve();
    };
    transaction.onerror = () => {
      database.close();
      reject(transaction.error ?? new Error('No se pudo eliminar la playlist.'));
    };
    transaction.onabort = () => {
      database.close();
      reject(transaction.error ?? new Error('Se canceló la eliminación de la playlist.'));
    };
  });
}

export async function readStoredAnalyses(): Promise<Record<string, TrackAnalysis>> {
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(ANALYSIS_STORE_NAME, 'readonly');
    const request = transaction.objectStore(ANALYSIS_STORE_NAME).getAll() as IDBRequest<TrackAnalysis[]>;
    request.onsuccess = () => {
      const result: Record<string, TrackAnalysis> = {};
      for (const analysis of request.result) result[analysis.trackId] = analysis;
      resolve(result);
    };
    request.onerror = () => reject(request.error ?? new Error('No se pudieron leer los análisis de audio.'));
    transaction.oncomplete = () => database.close();
    transaction.onerror = () => database.close();
    transaction.onabort = () => database.close();
  });
}

export async function saveStoredAnalysis(analysis: TrackAnalysis): Promise<void> {
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(ANALYSIS_STORE_NAME, 'readwrite');
    transaction.objectStore(ANALYSIS_STORE_NAME).put(analysis);
    transaction.oncomplete = () => {
      database.close();
      resolve();
    };
    transaction.onerror = () => {
      database.close();
      reject(transaction.error ?? new Error('No se pudo guardar el análisis de audio.'));
    };
    transaction.onabort = () => {
      database.close();
      reject(transaction.error ?? new Error('No se pudo guardar el análisis de audio.'));
    };
  });
}

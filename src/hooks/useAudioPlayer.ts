import { useCallback, useEffect, useRef, useState } from 'react';
import type { Playlist, Track } from '../types';
import {
  deleteStoredPlaylist,
  deleteStoredTrack,
  readStoredPlaylists,
  readStoredTracks,
  saveStoredPlaylist,
  saveStoredTracks,
  setStoredTrackFavorite,
} from '../lib/musicStorage';
import type { StoredTrack } from '../lib/musicStorage';

export type RepeatMode = 0 | 1 | 2;

export function formatTime(seconds: number): string {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds)) return '0:00';
  const totalSeconds = Math.floor(seconds);
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
}

interface PlayerState {
  tracks: Track[];
  currentIndex: number;
  isPlaying: boolean;
  isShuffle: boolean;
  repeatMode: RepeatMode;
  queueTrackIds: string[] | null;
}

function nextQueueIndex(state: PlayerState): number | null {
  const queue = state.queueTrackIds ?? state.tracks.map((track) => track.id);
  const currentTrackId = state.tracks[state.currentIndex]?.id;
  const currentQueueIndex = currentTrackId ? queue.indexOf(currentTrackId) : -1;
  if (queue.length === 0 || currentQueueIndex < 0) return null;
  if (state.repeatMode === 0 && !state.isShuffle && currentQueueIndex === queue.length - 1) return null;

  const nextId = state.isShuffle
    ? queue[Math.floor(Math.random() * queue.length)]
    : queue[(currentQueueIndex + 1) % queue.length];
  const index = state.tracks.findIndex((track) => track.id === nextId);
  return index < 0 ? null : index;
}

export function useAudioPlayer() {
  // Un solo <audio> para toda la vida del componente (sin crear uno nuevo en cada render)
  const audioRef = useRef<HTMLAudioElement | null>(null);
  if (audioRef.current === null) audioRef.current = new Audio();
  const audioElement = audioRef.current;
  const objectUrlsRef = useRef<Set<string>>(new Set());
  const loadRequestRef = useRef(0);
  const nextStoragePositionRef = useRef(0);
  const persistenceQueueRef = useRef<Promise<void>>(Promise.resolve());

  const [tracks, setTracks] = useState<Track[]>([]);
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [currentIndex, setCurrentIndex] = useState(-1);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isShuffle, setIsShuffle] = useState(false);
  const [repeatMode, setRepeatMode] = useState<RepeatMode>(0);
  const [volume, setVolumeState] = useState(1);
  const [muted, setMuted] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [libraryReady, setLibraryReady] = useState(false);
  const [storageError, setStorageError] = useState<string | null>(null);
  const [playbackError, setPlaybackError] = useState<string | null>(null);
  const playlistsRef = useRef<Playlist[]>([]);
  const [queueTrackIds, setQueueTrackIds] = useState<string[] | null>(null);
  playlistsRef.current = playlists;

  const stateRef = useRef<PlayerState>({
    tracks: [],
    currentIndex: -1,
    isPlaying: false,
    isShuffle: false,
    repeatMode: 0,
    queueTrackIds: null,
  });
  stateRef.current = { tracks, currentIndex, isPlaying, isShuffle, repeatMode, queueTrackIds };

  useEffect(() => {
    let cancelled = false;
    const audio = audioElement;

    void Promise.all([readStoredTracks(), readStoredPlaylists()])
      .then(([storedTracks, storedPlaylists]) => {
        if (cancelled) return;
        const orderedTracks = [...storedTracks].sort((a, b) => a.position - b.position);
        nextStoragePositionRef.current = orderedTracks.reduce(
          (nextPosition, track) => Math.max(nextPosition, track.position + 1),
          0,
        );
        const restoredTracks = orderedTracks.map(({ file, position: _position, ...track }) => {
          const src = URL.createObjectURL(file);
          objectUrlsRef.current.add(src);
          return { ...track, src, isFavorite: Boolean(track.isFavorite) };
        });
        setTracks(restoredTracks);
        playlistsRef.current = storedPlaylists;
        setPlaylists(storedPlaylists);
        const firstTrack = restoredTracks[0];
        setCurrentIndex(firstTrack ? 0 : -1);
        if (firstTrack) {
          audio.src = firstTrack.src;
          audio.load();
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setStorageError(error instanceof Error ? error.message : 'No se pudo cargar la biblioteca local.');
        }
      })
      .finally(() => {
        if (!cancelled) setLibraryReady(true);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const loadTrack = useCallback((index: number, autoplay: boolean, source: Track[] = stateRef.current.tracks) => {
    if (source.length === 0) return;
    const track = source[index];
    if (!track) return;
    const requestId = ++loadRequestRef.current;
    const audio = audioElement;
    setCurrentIndex(index);
    setPlaybackError(null);
    audio.src = track.src;
    audio.load();
    setCurrentTime(0);
    if (autoplay) {
      audio.play().then(() => {
        if (requestId === loadRequestRef.current) setIsPlaying(true);
      }).catch(() => {
        if (requestId === loadRequestRef.current) {
          setPlaybackError('No se pudo reproducir este archivo. Prueba con otro formato de audio.');
        }
      });
    } else {
      setIsPlaying(false);
    }
  }, [audioElement]);

  const playTrack = useCallback(
    (index: number) => {
      setQueueTrackIds(null);
      void loadTrack(index, true);
    },
    [loadTrack],
  );

  const playPlaylist = useCallback((trackIds: string[], startTrackId?: string) => {
    const state = stateRef.current;
    const queue = trackIds.filter((id) => state.tracks.some((track) => track.id === id));
    const trackId = startTrackId && queue.includes(startTrackId) ? startTrackId : queue[0];
    if (!trackId) return;
    const index = state.tracks.findIndex((track) => track.id === trackId);
    setQueueTrackIds(queue);
    void loadTrack(index, true, state.tracks);
  }, [loadTrack]);

  const togglePlay = useCallback(() => {
    const s = stateRef.current;
    if (s.tracks.length === 0) return;
    const audio = audioElement;
    if (s.isPlaying) {
      loadRequestRef.current += 1;
      audio.pause();
      setIsPlaying(false);
      return;
    }
    const play = () => {
      const track = s.tracks[s.currentIndex];
      if (!track) return;
      const requestId = ++loadRequestRef.current;
      setPlaybackError(null);
      if (audio.src !== new URL(track.src, window.location.href).href) {
        audio.src = track.src;
        audio.load();
      }
      audio.play().then(() => {
        if (requestId === loadRequestRef.current) setIsPlaying(true);
      }).catch(() => {
        if (requestId === loadRequestRef.current) {
          setPlaybackError('No se pudo reproducir este archivo. Prueba con otro formato de audio.');
        }
      });
    };
    void play();
  }, [audioElement]);

  const next = useCallback(() => {
    const s = stateRef.current;
    const audio = audioElement;
    const nextIndex = nextQueueIndex(s);
    if (nextIndex === null) {
      loadRequestRef.current += 1;
      audio.pause();
      setIsPlaying(false);
      return;
    }
    void loadTrack(nextIndex, true, s.tracks);
  }, [loadTrack]);

  const prev = useCallback(() => {
    const s = stateRef.current;
    if (s.tracks.length === 0) return;
    const queue = s.queueTrackIds ?? s.tracks.map((track) => track.id);
    if (queue.length === 0) return;
    const currentTrackId = s.tracks[s.currentIndex]?.id;
    const currentQueueIndex = currentTrackId ? queue.indexOf(currentTrackId) : -1;
    const previousQueueIndex = currentQueueIndex <= 0 ? queue.length - 1 : currentQueueIndex - 1;
    const index = s.tracks.findIndex((track) => track.id === queue[previousQueueIndex]);
    if (index < 0) return;
    void loadTrack(index, true);
  }, [loadTrack]);

  const seek = useCallback((percent: number) => {
    const audio = audioElement;
    if (!Number.isFinite(audio.duration) || !Number.isFinite(percent)) return;
    const position = (Math.min(100, Math.max(0, percent)) / 100) * audio.duration;
    audio.currentTime = position;
    setCurrentTime(audio.currentTime);
  }, []);

  const setVolume = useCallback((v: number) => {
    const value = Math.min(1, Math.max(0, v));
    setVolumeState(value);
    const audio = audioElement;
    audio.volume = value;
    if (value > 0) {
      audio.muted = false;
      setMuted(false);
    }
  }, []);

  const toggleMute = useCallback(() => {
    const audio = audioElement;
    const nextMuted = !audio.muted;
    setMuted(nextMuted);
    audio.muted = nextMuted;
  }, []);

  const toggleShuffle = useCallback(() => {
    setIsShuffle((prev) => !prev);
  }, []);

  const cycleRepeat = useCallback(() => {
    setRepeatMode((m) => ((m + 1) % 3) as RepeatMode);
  }, []);

  const addFiles = useCallback(
    (files: File[]) => {
      if (!libraryReady) return;
      const accepted = files.filter((f) => f.type.includes('audio') || f.name.toLowerCase().endsWith('.mp3'));
      const newTracks: Track[] = accepted.map((file) => {
        const objectUrl = URL.createObjectURL(file);
        objectUrlsRef.current.add(objectUrl);
        let title = file.name.replace(/\.[^/.]+$/, '');
        let artist = 'Artista desconocido';
        let album = 'Álbum local';
        if (title.includes(' - ')) {
          const parts = title.split(' - ');
          artist = parts[0].trim();
          title = parts[1].trim();
        }
        return { id: crypto.randomUUID(), title, artist, album, src: objectUrl, isFavorite: false };
      });
      if (newTracks.length === 0) return;
      const wasEmpty = stateRef.current.tracks.length === 0;
      setTracks((prev) => [...prev, ...newTracks]);
      const storedTracks: StoredTrack[] = accepted.map((file, index) => {
        const { src: _src, ...track } = newTracks[index];
        return { ...track, file, position: nextStoragePositionRef.current + index };
      });
      nextStoragePositionRef.current += storedTracks.length;
      const saveOperation = persistenceQueueRef.current.then(() => saveStoredTracks(storedTracks));
      persistenceQueueRef.current = saveOperation.catch((error: unknown) => {
        setStorageError(error instanceof Error ? error.message : 'No se pudo guardar la música en este dispositivo.');
      });
      if (wasEmpty) {
        const first = newTracks[0];
        setCurrentIndex(0);
        setIsPlaying(false);
        const audio = audioElement;
        audio.src = first.src;
        audio.load();
      }
    },
    [libraryReady],
  );

  const removeTrack = useCallback(
    (index: number) => {
      const track = stateRef.current.tracks[index];
      if (!track) return;

      const deleteOperation = persistenceQueueRef.current.then(() => deleteStoredTrack(track.id));
      persistenceQueueRef.current = deleteOperation.catch((error: unknown) => {
        setStorageError(error instanceof Error ? error.message : 'No se pudo quitar la canción guardada.');
      });
      void deleteOperation.then(
        () => {
          const audio = audioElement;
          const current = stateRef.current;
          const currentIndexInLatest = current.tracks.findIndex((item) => item.id === track.id);
          if (currentIndexInLatest < 0) return;

          objectUrlsRef.current.delete(track.src);
          URL.revokeObjectURL(track.src);
          const nextTracks = current.tracks.filter((item) => item.id !== track.id);
          setTracks(nextTracks);
          const nextPlaylists = playlistsRef.current.map((playlist) => ({
            ...playlist,
            trackIds: playlist.trackIds.filter((trackId) => trackId !== track.id),
          }));
          playlistsRef.current = nextPlaylists;
          setPlaylists(nextPlaylists);
          setQueueTrackIds((currentQueue) => currentQueue?.filter((trackId) => trackId !== track.id) ?? null);
          if (nextTracks.length === 0) {
            loadRequestRef.current += 1;
            audio.pause();
            audio.src = '';
            setCurrentIndex(-1);
            setIsPlaying(false);
            setCurrentTime(0);
            setDuration(0);
            setPlaybackError(null);
            return;
          }

          const currentTrackId = current.tracks[current.currentIndex]?.id;
          if (currentTrackId !== track.id) {
            const nextCurrentIndex = nextTracks.findIndex((item) => item.id === currentTrackId);
            setCurrentIndex(nextCurrentIndex);
            return;
          }
          const nextIndex = Math.min(currentIndexInLatest, nextTracks.length - 1);
          setCurrentIndex(nextIndex);
          void loadTrack(nextIndex, current.isPlaying, nextTracks);
        },
        () => undefined,
      );
    },
    [loadTrack],
  );

  const toggleFavorite = useCallback((trackId: string) => {
    const track = stateRef.current.tracks.find((item) => item.id === trackId);
    if (!track) return;
    const isFavorite = !track.isFavorite;
    setTracks((currentTracks) => currentTracks.map((item) => item.id === trackId ? { ...item, isFavorite } : item));

    const saveOperation = persistenceQueueRef.current.then(() => setStoredTrackFavorite(trackId, isFavorite));
    persistenceQueueRef.current = saveOperation.catch((error: unknown) => {
      setStorageError(error instanceof Error ? error.message : 'No se pudo actualizar el favorito.');
      setTracks((currentTracks) => currentTracks.map((item) => item.id === trackId ? { ...item, isFavorite: track.isFavorite } : item));
    });
  }, []);

  const createPlaylist = useCallback(async (name: string): Promise<Playlist | null> => {
    const cleanedName = name.trim();
    if (!cleanedName) return null;
    const playlist: Playlist = {
      id: crypto.randomUUID(),
      name: cleanedName,
      trackIds: [],
      createdAt: Date.now(),
    };
    const saveOperation = persistenceQueueRef.current.then(() => saveStoredPlaylist(playlist));
    persistenceQueueRef.current = saveOperation.catch((error: unknown) => {
      setStorageError(error instanceof Error ? error.message : 'No se pudo guardar la playlist.');
    });
    try {
      await saveOperation;
    } catch {
      return null;
    }
    const nextPlaylists = [...playlistsRef.current, playlist];
    playlistsRef.current = nextPlaylists;
    setPlaylists(nextPlaylists);
    return playlist;
  }, []);

  const updatePlaylist = useCallback(async (playlist: Playlist) => {
    const saveOperation = persistenceQueueRef.current.then(() => saveStoredPlaylist(playlist));
    persistenceQueueRef.current = saveOperation.catch((error: unknown) => {
      setStorageError(error instanceof Error ? error.message : 'No se pudo actualizar la playlist.');
    });
    try {
      await saveOperation;
    } catch {
      return false;
    }
    const nextPlaylists = playlistsRef.current.map((item) => item.id === playlist.id ? playlist : item);
    playlistsRef.current = nextPlaylists;
    setPlaylists(nextPlaylists);
    return true;
  }, []);

  const addTrackToPlaylist = useCallback(async (playlistId: string, trackId: string) => {
    const playlist = playlistsRef.current.find((item) => item.id === playlistId);
    if (!playlist || playlist.trackIds.includes(trackId) || !stateRef.current.tracks.some((track) => track.id === trackId)) return;
    await updatePlaylist({ ...playlist, trackIds: [...playlist.trackIds, trackId] });
  }, [updatePlaylist]);

  const removeTrackFromPlaylist = useCallback(async (playlistId: string, trackId: string) => {
    const playlist = playlistsRef.current.find((item) => item.id === playlistId);
    if (!playlist || !playlist.trackIds.includes(trackId)) return;
    await updatePlaylist({ ...playlist, trackIds: playlist.trackIds.filter((id) => id !== trackId) });
  }, [updatePlaylist]);

  const removePlaylist = useCallback(async (playlistId: string) => {
    const deleteOperation = persistenceQueueRef.current.then(() => deleteStoredPlaylist(playlistId));
    persistenceQueueRef.current = deleteOperation.catch((error: unknown) => {
      setStorageError(error instanceof Error ? error.message : 'No se pudo eliminar la playlist.');
    });
    try {
      await deleteOperation;
    } catch {
      return false;
    }
    const nextPlaylists = playlistsRef.current.filter((playlist) => playlist.id !== playlistId);
    playlistsRef.current = nextPlaylists;
    setPlaylists(nextPlaylists);
    return true;
  }, []);

  useEffect(() => {
    const audio = audioElement;
    const onTimeUpdate = () => {
      setCurrentTime(audio.currentTime);
      if (Number.isFinite(audio.duration)) setDuration(audio.duration);
    };
    const onLoadedMetadata = () => {
      setDuration(audio.duration);
    };
    const onEnded = () => {
      const s = stateRef.current;
      const audio = audioElement;
      if (s.repeatMode === 2) {
        audio.currentTime = 0;
        audio.play().then(() => {
          setIsPlaying(true);
        }).catch(() => {
          setPlaybackError('No se pudo repetir este archivo de audio.');
        });
        return;
      }
      const nextIndex = nextQueueIndex(s);
      if (nextIndex === null) {
        audio.pause();
        setIsPlaying(false);
        return;
      }
      void loadTrack(nextIndex, true, s.tracks);
    };
    const onPlay = () => {
      setIsPlaying(true);
      setPlaybackError(null);
    };
    const onPause = () => setIsPlaying(false);
    const onError = () => {
      if (!audio.src || !stateRef.current.tracks[stateRef.current.currentIndex]) return;
      const code = audio.error?.code;
      setPlaybackError(
        code === 3
          ? 'El archivo de audio no se pudo decodificar.'
          : code === 4
            ? 'Este formato de audio no es compatible.'
            : 'No se pudo cargar el archivo de audio.',
      );
      setIsPlaying(false);
    };

    audio.addEventListener('timeupdate', onTimeUpdate);
    audio.addEventListener('seeking', onTimeUpdate);
    audio.addEventListener('seeked', onTimeUpdate);
    audio.addEventListener('loadedmetadata', onLoadedMetadata);
    audio.addEventListener('ended', onEnded);
    audio.addEventListener('play', onPlay);
    audio.addEventListener('pause', onPause);
    audio.addEventListener('error', onError);

    return () => {
      audio.removeEventListener('timeupdate', onTimeUpdate);
      audio.removeEventListener('seeking', onTimeUpdate);
      audio.removeEventListener('seeked', onTimeUpdate);
      audio.removeEventListener('loadedmetadata', onLoadedMetadata);
      audio.removeEventListener('ended', onEnded);
      audio.removeEventListener('play', onPlay);
      audio.removeEventListener('pause', onPause);
      audio.removeEventListener('error', onError);
    };
  }, [loadTrack]);

  useEffect(() => {
    const audio = audioElement;
    return () => {
      audio.pause();
      audio.src = '';
      for (const url of objectUrlsRef.current) {
        URL.revokeObjectURL(url);
      }
      objectUrlsRef.current.clear();
    };
  }, []);

  return {
    tracks,
    playlists,
    currentIndex,
    isPlaying,
    isShuffle,
    repeatMode,
    volume,
    muted,
    currentTime,
    duration,
    libraryReady,
    storageError,
    playbackError,
    addFiles,
    playTrack,
    playPlaylist,
    toggleFavorite,
    createPlaylist,
    removePlaylist,
    addTrackToPlaylist,
    removeTrackFromPlaylist,
    togglePlay,
    next,
    prev,
    seek,
    setVolume,
    toggleMute,
    toggleShuffle,
    cycleRepeat,
    removeTrack,
    formatTime,
  };
}

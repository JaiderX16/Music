import { useCallback, useEffect, useRef, useState } from 'react';
import type { Track } from '../types';
import { deleteStoredTrack, readStoredTracks, saveStoredTracks } from '../lib/musicStorage';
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
}

export function useAudioPlayer() {
  // Un solo <audio> para toda la vida del componente (sin crear uno nuevo en cada render)
  const audioRef = useRef<HTMLAudioElement | null>(null);
  if (audioRef.current === null) audioRef.current = new Audio();
  const audioElement = audioRef.current;
  const objectUrlsRef = useRef<Set<string>>(new Set());
  const resolvedOfflineUrlsRef = useRef<Map<string, string>>(new Map());
  const loadRequestRef = useRef(0);
  const nextStoragePositionRef = useRef(0);
  const persistenceQueueRef = useRef<Promise<void>>(Promise.resolve());

  const [tracks, setTracks] = useState<Track[]>([]);
  const [currentIndex, setCurrentIndex] = useState(-1);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isShuffle, setIsShuffle] = useState(false);
  const [repeatMode, setRepeatMode] = useState<RepeatMode>(0);
  const [volume, setVolumeState] = useState(1);
  const [muted, setMuted] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [isOffline, setIsOffline] = useState(true);
  const [libraryReady, setLibraryReady] = useState(false);
  const [storageError, setStorageError] = useState<string | null>(null);
  const isOfflineRef = useRef(true);

  const stateRef = useRef<PlayerState>({
    tracks: [],
    currentIndex: -1,
    isPlaying: false,
    isShuffle: false,
    repeatMode: 0,
  });
  stateRef.current = { tracks, currentIndex, isPlaying, isShuffle, repeatMode };
  isOfflineRef.current = isOffline;

  useEffect(() => {
    let cancelled = false;
    const audio = audioElement;

    void readStoredTracks()
      .then((storedTracks) => {
        if (cancelled) return;
        const orderedTracks = [...storedTracks].sort((a, b) => a.position - b.position);
        nextStoragePositionRef.current = orderedTracks.reduce(
          (nextPosition, track) => Math.max(nextPosition, track.position + 1),
          0,
        );
        const restoredTracks = orderedTracks.map(({ file, position: _position, ...track }) => {
          const src = URL.createObjectURL(file);
          objectUrlsRef.current.add(src);
          return { ...track, src };
        });
        setTracks(restoredTracks);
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

  const resolveOfflineSrc = useCallback(async (src: string): Promise<string> => {
    const isRemote = src.startsWith('http://') || src.startsWith('https://');
    if (!isOfflineRef.current || !isRemote) return src;
    const existingObjectUrl = resolvedOfflineUrlsRef.current.get(src);
    if (existingObjectUrl) return existingObjectUrl;
    try {
      const cache = await caches.open('music-offline-v1');
      const url = new URL(src, window.location.href);
      const cached = await cache.match(url);
      const response = cached
        ? cached
        : await (async () => {
            const res = await fetch(src);
            const blob = await res.blob();
            await cache.put(url, new Response(blob));
            return new Response(blob);
          })();
      const blob = await response.blob();
      const objectUrl = URL.createObjectURL(blob);
      objectUrlsRef.current.add(objectUrl);
      resolvedOfflineUrlsRef.current.set(src, objectUrl);
      return objectUrl;
    } catch {
      return src;
    }
  }, []);

  const loadTrack = useCallback(async (index: number, autoplay: boolean, source: Track[] = stateRef.current.tracks) => {
    if (source.length === 0) return;
    const track = source[index];
    if (!track) return;
    const requestId = ++loadRequestRef.current;
    const audio = audioElement;
    setCurrentIndex(index);
    const src = await resolveOfflineSrc(track.src);
    if (requestId !== loadRequestRef.current) return;
    audio.src = src;
    audio.load();
    setCurrentTime(0);
    if (autoplay) {
      audio.play().then(() => {
        if (requestId === loadRequestRef.current) setIsPlaying(true);
      }).catch(() => {});
    } else {
      setIsPlaying(false);
    }
  }, [resolveOfflineSrc]);

  const playTrack = useCallback(
    (index: number) => {
      void loadTrack(index, true);
    },
    [loadTrack],
  );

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
    const play = async () => {
      const track = s.tracks[s.currentIndex];
      if (!track) return;
      const requestId = ++loadRequestRef.current;
      const src = await resolveOfflineSrc(track.src);
      if (requestId !== loadRequestRef.current) return;
      if (audio.src !== new URL(src, window.location.href).href) {
        audio.src = src;
        audio.load();
      }
      audio.play().then(() => {
        if (requestId === loadRequestRef.current) setIsPlaying(true);
      }).catch(() => {});
    };
    void play();
  }, [resolveOfflineSrc]);

  const next = useCallback(() => {
    const s = stateRef.current;
    const audio = audioElement;
    if (s.tracks.length === 0) return;
    const lastIndex = s.tracks.length - 1;
    if (s.repeatMode === 0 && !s.isShuffle && s.currentIndex >= lastIndex) {
      loadRequestRef.current += 1;
      audio.pause();
      setIsPlaying(false);
      return;
    }
    const nextIndex = s.isShuffle
      ? Math.floor(Math.random() * s.tracks.length)
      : (s.currentIndex + 1) % s.tracks.length;
    void loadTrack(nextIndex, true, s.tracks);
  }, [loadTrack]);

  const prev = useCallback(() => {
    const s = stateRef.current;
    if (s.tracks.length === 0) return;
    const index = s.currentIndex - 1 < 0 ? s.tracks.length - 1 : s.currentIndex - 1;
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
        return { id: crypto.randomUUID(), title, artist, album, src: objectUrl };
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
          const resolvedOfflineUrl = resolvedOfflineUrlsRef.current.get(track.src);
          if (resolvedOfflineUrl) {
            resolvedOfflineUrlsRef.current.delete(track.src);
            objectUrlsRef.current.delete(resolvedOfflineUrl);
            URL.revokeObjectURL(resolvedOfflineUrl);
          }
          const nextTracks = current.tracks.filter((item) => item.id !== track.id);
          setTracks(nextTracks);
          if (nextTracks.length === 0) {
            loadRequestRef.current += 1;
            audio.pause();
            audio.src = '';
            setCurrentIndex(-1);
            setIsPlaying(false);
            setCurrentTime(0);
            setDuration(0);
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
        }).catch(() => {});
        return;
      }
      const lastIndex = s.tracks.length - 1;
      if (s.repeatMode === 0 && !s.isShuffle && s.currentIndex >= lastIndex) {
        audio.pause();
        setIsPlaying(false);
        return;
      }
      const nextIndex = s.isShuffle
        ? Math.floor(Math.random() * s.tracks.length)
        : (s.currentIndex + 1) % s.tracks.length;
      void loadTrack(nextIndex, true, s.tracks);
    };
    const onPlay = () => setIsPlaying(true);
    const onPause = () => setIsPlaying(false);

    audio.addEventListener('timeupdate', onTimeUpdate);
    audio.addEventListener('seeking', onTimeUpdate);
    audio.addEventListener('seeked', onTimeUpdate);
    audio.addEventListener('loadedmetadata', onLoadedMetadata);
    audio.addEventListener('ended', onEnded);
    audio.addEventListener('play', onPlay);
    audio.addEventListener('pause', onPause);

    return () => {
      audio.removeEventListener('timeupdate', onTimeUpdate);
      audio.removeEventListener('seeking', onTimeUpdate);
      audio.removeEventListener('seeked', onTimeUpdate);
      audio.removeEventListener('loadedmetadata', onLoadedMetadata);
      audio.removeEventListener('ended', onEnded);
      audio.removeEventListener('play', onPlay);
      audio.removeEventListener('pause', onPause);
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
      resolvedOfflineUrlsRef.current.clear();
    };
  }, []);

  const toggleOffline = useCallback(() => {
    setIsOffline((prev) => !prev);
  }, []);

  return {
    tracks,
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
    isOffline,
    addFiles,
    playTrack,
    togglePlay,
    next,
    prev,
    seek,
    setVolume,
    toggleMute,
    toggleShuffle,
    cycleRepeat,
    removeTrack,
    toggleOffline,
    formatTime,
  };
}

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
import { DjAudioEngine } from '../lib/dj/engine';
import type { DeckId, MixCompleteInfo } from '../lib/dj/engine';
import { analysisService } from '../lib/dj/analysisService';
import { planTransition, describeTransition } from '../lib/dj/planner';
import { DEFAULT_DJ_SETTINGS } from '../lib/dj/types';
import type {
  BeatSyncSpec,
  DjSettings,
  TrackAnalysis,
  TransitionKind,
  TransitionPlan,
} from '../lib/dj/types';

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

export interface DjStatus {
  transitionActive: boolean;
  phase: 'arming' | 'mixing' | null;
  progress: number;
  technique: TransitionKind | null;
  description: string | null;
  incomingReady: boolean;
  incomingTrackId: string | null;
  incomingTitle: string | null;
  outgoingBpm: number | null;
  incomingBpm: number | null;
  incomingRate: number | null;
  analyzing: boolean;
}

const EMPTY_DJ_STATUS: DjStatus = {
  transitionActive: false,
  phase: null,
  progress: 0,
  technique: null,
  description: null,
  incomingReady: false,
  incomingTrackId: null,
  incomingTitle: null,
  outgoingBpm: null,
  incomingBpm: null,
  incomingRate: null,
  analyzing: false,
};

interface StoredPlan {
  plan: TransitionPlan;
  outgoingTrackId: string;
  incomingTrackId: string;
  incomingIndex: number;
  outgoingDeck: DeckId;
  incomingDeck: DeckId;
  beatSync: BeatSyncSpec | null;
}

interface PreloadState {
  deck: DeckId;
  trackId: string;
  index: number;
  ready: boolean;
  duration: number;
  promise: Promise<number> | null;
}

const DJ_SETTINGS_KEY = 'music-dj-settings';
const MIX_TRIGGER_LEAD = 2.0;
const TIME_TICK_MS = 110;

function clampNumber(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function loadDjSettings(): DjSettings {
  try {
    const raw = localStorage.getItem(DJ_SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_DJ_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<DjSettings>;
    const duration = Number(parsed.duration);
    const intensity = Number(parsed.intensity);
    return {
      enabled: Boolean(parsed.enabled),
      duration: Number.isFinite(duration) ? clampNumber(duration, 2, 30) : DEFAULT_DJ_SETTINGS.duration,
      mode: parsed.mode === 'auto' ? 'auto' : 'adaptive',
      intensity: Number.isFinite(intensity) ? clampNumber(intensity, 0, 1) : DEFAULT_DJ_SETTINGS.intensity,
      bpmSync: parsed.bpmSync === undefined ? true : Boolean(parsed.bpmSync),
    };
  } catch {
    return { ...DEFAULT_DJ_SETTINGS };
  }
}

export function useAudioPlayer() {
  const engineRef = useRef<DjAudioEngine | null>(null);
  const volumeRef = useRef(1);
  const mutedRef = useRef(false);
  const handlersRef = useRef<{
    onDeckEnded: (deck: DeckId) => void;
    onDeckError: (deck: DeckId, message: string) => void;
    onMixUpdate: (progress: number | null, phase: 'arming' | 'mixing' | null) => void;
    onMixComplete: (info: MixCompleteInfo) => void;
  }>({
    onDeckEnded: () => undefined,
    onDeckError: () => undefined,
    onMixUpdate: () => undefined,
    onMixComplete: () => undefined,
  });

  const getEngine = useCallback((): DjAudioEngine => {
    if (!engineRef.current) {
      const engine = new DjAudioEngine({
        onDeckEnded: (deck) => handlersRef.current.onDeckEnded(deck),
        onDeckError: (deck, message) => handlersRef.current.onDeckError(deck, message),
        onMixUpdate: (progress, phase) => handlersRef.current.onMixUpdate(progress, phase),
        onMixComplete: (info) => handlersRef.current.onMixComplete(info),
      });
      engine.setVolume(volumeRef.current);
      engine.setMuted(mutedRef.current);
      engineRef.current = engine;
    }
    return engineRef.current;
  }, []);

  const objectUrlsRef = useRef<Set<string>>(new Set());
  const loadRequestRef = useRef(0);
  const nextStoragePositionRef = useRef(0);
  const persistenceQueueRef = useRef<Promise<void>>(Promise.resolve());
  const currentTimeRef = useRef(0);
  const durationRef = useRef(0);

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
  const [queueTrackIds, setQueueTrackIds] = useState<string[] | null>(null);
  const playlistsRef = useRef<Playlist[]>([]);
  playlistsRef.current = playlists;

  const [djSettings, setDjSettings] = useState<DjSettings>(loadDjSettings);
  const djSettingsRef = useRef(djSettings);
  djSettingsRef.current = djSettings;
  const [analyses, setAnalyses] = useState<Record<string, TrackAnalysis>>({});
  const analysesRef = useRef<Record<string, TrackAnalysis>>({});
  const [djStatus, setDjStatus] = useState<DjStatus>(EMPTY_DJ_STATUS);
  const djStatusRef = useRef(djStatus);
  djStatusRef.current = djStatus;

  const stateRef = useRef<PlayerState>({
    tracks: [],
    currentIndex: -1,
    isPlaying: false,
    isShuffle: false,
    repeatMode: 0,
    queueTrackIds: null,
  });
  stateRef.current = { tracks, currentIndex, isPlaying, isShuffle, repeatMode, queueTrackIds };

  // Refs del flujo Automix
  const prepTokenRef = useRef(0);
  const preloadRef = useRef<PreloadState | null>(null);
  const planRef = useRef<StoredPlan | null>(null);
  const mixInfoRef = useRef<{ incomingDeck: DeckId; incomingTrackId: string } | null>(null);
  const intentionalCancelRef = useRef(false);
  const failedPreloadRef = useRef<Set<string>>(new Set());
  const failedAnalysisRef = useRef<Set<string>>(new Set());
  const shufflePickRef = useRef<{ key: string; trackId: string } | null>(null);
  const prepareNextRef = useRef<(indexOverride?: number) => void>(() => undefined);
  const tickRef = useRef<() => void>(() => undefined);

  const patchDjStatus = useCallback((patch: Partial<DjStatus>) => {
    setDjStatus((prev) => ({ ...prev, ...patch }));
  }, []);

  const storeAnalysis = useCallback((trackId: string, analysis: TrackAnalysis | null) => {
    if (analysis) {
      failedAnalysisRef.current.delete(trackId);
      analysesRef.current = { ...analysesRef.current, [trackId]: analysis };
      setAnalyses(analysesRef.current);
    } else {
      failedAnalysisRef.current.add(trackId);
    }
  }, []);

  const ensureAnalysis = useCallback(
    (track: Track, priority: number) => {
      const cached = analysesRef.current[track.id];
      if (cached) return Promise.resolve<TrackAnalysis | null>(cached);
      return analysisService.request({ id: track.id, src: track.src }, priority).then((analysis) => {
        if (analysis) storeAnalysis(track.id, analysis);
        else failedAnalysisRef.current.add(track.id);
        return analysis;
      });
    },
    [storeAnalysis],
  );

  // Listener de análisis (caché IndexedDB + worker)
  useEffect(() => {
    analysisService.setListener(storeAnalysis);
    void analysisService.hydrate();
    return () => {
      analysisService.setListener(null);
    };
  }, [storeAnalysis]);

  // Restaurar biblioteca
  useEffect(() => {
    let cancelled = false;
    const engine = getEngine();

    void Promise.all([readStoredTracks(), readStoredPlaylists(), analysisService.hydrate()])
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
        stateRef.current = {
          ...stateRef.current,
          tracks: restoredTracks,
          currentIndex: firstTrack ? 0 : -1,
        };
        if (firstTrack) {
          const activeDeck = engine.getActiveDeck();
          void engine
            .load(activeDeck, firstTrack.id, firstTrack.src)
            .then((loadedDuration) => {
              if (cancelled || !(loadedDuration > 0)) return;
              setDuration(loadedDuration);
              durationRef.current = loadedDuration;
              prepareNextRef.current(0);
            })
            .catch(() => undefined);
        }
        analysisService.prefetchAll(restoredTracks);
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
  }, [getEngine]);

  const cancelMixIntentionally = useCallback(() => {
    const engine = getEngine();
    intentionalCancelRef.current = true;
    try {
      engine.cancelMix();
    } finally {
      intentionalCancelRef.current = false;
    }
    mixInfoRef.current = null;
  }, [getEngine]);

  const resolveNextIndex = useCallback((state: PlayerState, currentIndexParam?: number): number | null => {
    const currentIdx = currentIndexParam ?? state.currentIndex;
    const curTrack = state.tracks[currentIdx];
    if (!curTrack) return null;
    const queue = state.queueTrackIds ?? state.tracks.map((track) => track.id);
    if (queue.length === 0) return null;
    const curPos = queue.indexOf(curTrack.id);
    if (curPos < 0) return null;
    const skip = failedPreloadRef.current;

    if (state.isShuffle) {
      const key = `${curTrack.id}|${queue.join(',')}`;
      const stored = shufflePickRef.current;
      if (stored && stored.key === key && !skip.has(stored.trackId)) {
        const idx = state.tracks.findIndex((track) => track.id === stored.trackId);
        if (idx >= 0) return idx;
      }
      const withoutCurrent = queue.filter((id) => id !== curTrack.id && !skip.has(id));
      const nonSkipped = queue.filter((id) => !skip.has(id));
      const pool = withoutCurrent.length > 0 ? withoutCurrent : nonSkipped.length > 0 ? nonSkipped : queue;
      const chosen = pool[Math.floor(Math.random() * pool.length)];
      const index = state.tracks.findIndex((track) => track.id === chosen);
      if (index < 0) return null;
      shufflePickRef.current = { key, trackId: chosen };
      return index;
    }

    for (let step = 1; step <= queue.length; step += 1) {
      if (state.repeatMode === 0 && curPos + step >= queue.length) return null;
      const nextId = queue[(curPos + step) % queue.length];
      if (skip.has(nextId)) continue;
      const index = state.tracks.findIndex((track) => track.id === nextId);
      if (index >= 0) return index;
    }
    return null;
  }, []);

  const buildStoredPlan = useCallback((
    curTrack: Track,
    nextTrack: Track,
    nextIndex: number,
    activeDeck: DeckId,
    idleDeck: DeckId,
    incomingDuration: number,
    token: number,
  ): StoredPlan | null => {
    if (token !== prepTokenRef.current) return null;
    const engine = getEngine();
    if (engine.isMixing() || mixInfoRef.current) return null;
    if (engine.getActiveDeck() !== activeDeck) return null;
    const outA = analysesRef.current[curTrack.id] ?? null;
    const inA = analysesRef.current[nextTrack.id] ?? null;
    const pos = engine.getTime(activeDeck);
    const outDur = engine.getDuration(activeDeck) || outA?.duration || 0;
    if (!(outDur > 0) || !(incomingDuration > 0)) return null;
    const plan = planTransition({
      outgoing: outA ?? null,
      incoming: inA ?? null,
      outgoingDuration: outDur,
      incomingDuration,
      currentPosition: pos,
      settings: djSettingsRef.current,
    });
    const beatSync: BeatSyncSpec | null =
      plan.beatSync && outA && inA && outA.beatPeriod && inA.beatPeriod
        ? {
            outgoingPhase: outA.beatPhase,
            outgoingPeriod: outA.beatPeriod,
            incomingPhase: inA.beatPhase,
            incomingPeriod: inA.beatPeriod,
          }
        : null;
    const stored: StoredPlan = {
      plan,
      outgoingTrackId: curTrack.id,
      incomingTrackId: nextTrack.id,
      incomingIndex: nextIndex,
      outgoingDeck: activeDeck,
      incomingDeck: idleDeck,
      beatSync,
    };
    planRef.current = stored;
    patchDjStatus({
      incomingReady: true,
      incomingTrackId: nextTrack.id,
      incomingTitle: nextTrack.title,
      technique: plan.kind,
      description: describeTransition(plan),
      outgoingBpm: outA?.bpm ?? null,
      incomingBpm: inA?.bpm ?? null,
      incomingRate: plan.beatSync ? plan.incomingRate : null,
      analyzing: !outA || !inA,
    });
    return stored;
  }, [getEngine, patchDjStatus]);

  const prepareNext = useCallback(
    (indexOverride?: number) => {
      const engine = getEngine();
      const s = stateRef.current;
      const settings = djSettingsRef.current;
      const currentIdx = indexOverride ?? s.currentIndex;
      const curTrack = s.tracks[currentIdx];
      const activeDeck = engine.getActiveDeck();
      const idleDeck = engine.getIdleDeck();
      const token = ++prepTokenRef.current;

      if (!settings.enabled || s.repeatMode === 2 || !curTrack) {
        if (!engine.isMixing() && !mixInfoRef.current) {
          const idle = engine.getIdleDeck();
          if (preloadRef.current && preloadRef.current.deck === idle && engine.getDeckTrackId(idle)) {
            engine.unload(idle);
          }
          preloadRef.current = null;
          planRef.current = null;
          patchDjStatus({
            incomingReady: false,
            incomingTrackId: null,
            incomingTitle: null,
            technique: null,
            description: null,
            incomingBpm: null,
            incomingRate: null,
            analyzing: false,
            transitionActive: false,
            phase: null,
            progress: 0,
            outgoingBpm: analysesRef.current[curTrack?.id ?? '']?.bpm ?? null,
          });
        }
        return;
      }

      const nextIndex = resolveNextIndex(s, currentIdx);
      const nextTrack = nextIndex !== null ? s.tracks[nextIndex] : undefined;
      if (!nextTrack || nextIndex === null) {
        planRef.current = null;
        patchDjStatus({
          incomingReady: false,
          incomingTrackId: null,
          incomingTitle: null,
          technique: null,
          description: null,
          incomingBpm: null,
          incomingRate: null,
          analyzing: false,
        });
        return;
      }

      const outA = analysesRef.current[curTrack.id] ?? null;
      const inA = analysesRef.current[nextTrack.id] ?? null;
      const existing = preloadRef.current;
      const deckHasTrack = engine.getDeckTrackId(idleDeck) === nextTrack.id;
      const reuse = Boolean(existing && existing.deck === idleDeck && existing.trackId === nextTrack.id && deckHasTrack && (existing.ready || existing.promise));

      const armWhenReady = (incomingDuration: number, pre: PreloadState) => {
        if (token !== prepTokenRef.current) return;
        if (!pre.ready) return;
        if (!planRef.current || planRef.current.incomingTrackId !== nextTrack.id || planRef.current.outgoingTrackId !== curTrack.id) {
          buildStoredPlan(curTrack, nextTrack, nextIndex, activeDeck, idleDeck, incomingDuration, token);
        } else {
          // refrescar estado de análisis sin mover el plan si ya estaba armado
          const currentPlan = planRef.current;
          if (!engine.isMixing() && !mixInfoRef.current) {
            buildStoredPlan(curTrack, nextTrack, nextIndex, activeDeck, idleDeck, incomingDuration, token);
          } else {
            patchDjStatus({ analyzing: !outA || !inA });
            void currentPlan;
          }
        }
      };

      const startLoad = (): Promise<number> => {
        planRef.current = null;
        const pre: PreloadState = {
          deck: idleDeck,
          trackId: nextTrack.id,
          index: nextIndex,
          ready: false,
          duration: 0,
          promise: null,
        };
        preloadRef.current = pre;
        patchDjStatus({
          incomingReady: false,
          incomingTrackId: nextTrack.id,
          incomingTitle: nextTrack.title,
          technique: null,
          description: null,
          incomingBpm: inA?.bpm ?? null,
          outgoingBpm: outA?.bpm ?? null,
          incomingRate: null,
          analyzing: true,
        });
        const promise = engine.load(idleDeck, nextTrack.id, nextTrack.src);
        pre.promise = promise;
        promise.then(
          (loadedDuration) => {
            const currentPre = preloadRef.current;
            if (currentPre && currentPre.trackId === nextTrack.id && currentPre.promise === promise && loadedDuration > 0) {
              currentPre.ready = true;
              currentPre.duration = loadedDuration;
              currentPre.promise = null;
              if (token === prepTokenRef.current) patchDjStatus({ incomingReady: true });
            }
            if (token !== prepTokenRef.current) return;
            if (!(loadedDuration > 0)) return;
            if (engine.getDeckTrackId(idleDeck) !== nextTrack.id) return;
            armWhenReady(loadedDuration, currentPre ?? pre);
            if (!analysesRef.current[curTrack.id]) {
              void ensureAnalysis(curTrack, 0).then(() => {
                if (token === prepTokenRef.current && preloadRef.current?.ready) armWhenReady(loadedDuration, preloadRef.current);
              });
            }
            if (!analysesRef.current[nextTrack.id]) {
              void ensureAnalysis(nextTrack, 0).then(() => {
                if (token === prepTokenRef.current && preloadRef.current?.ready) armWhenReady(loadedDuration, preloadRef.current);
              });
            }
          },
          () => {
            if (token !== prepTokenRef.current) return;
            failedPreloadRef.current.add(nextTrack.id);
            if (preloadRef.current?.trackId === nextTrack.id) preloadRef.current = null;
            planRef.current = null;
            if (engine.getDeckTrackId(idleDeck) === nextTrack.id) engine.unload(idleDeck);
            window.setTimeout(() => {
              if (token === prepTokenRef.current) prepareNextRef.current(currentIdx);
            }, 30);
          },
        );
        return promise;
      };

      if (!reuse) {
        startLoad();
        return;
      }

      const pre = existing as PreloadState;
      if (pre.ready) {
        armWhenReady(pre.duration, pre);
      } else if (pre.promise) {
        const pending = pre.promise;
        pending.then(
          (loadedDuration) => {
            if (token !== prepTokenRef.current) return;
            if (loadedDuration > 0 && preloadRef.current?.ready) armWhenReady(loadedDuration, preloadRef.current);
          },
          () => undefined,
        );
      }

      if (!analysesRef.current[curTrack.id]) {
        void ensureAnalysis(curTrack, 0).then((analysis) => {
          if (token !== prepTokenRef.current || !analysis || !preloadRef.current?.ready || !preloadRef.current.duration) return;
          armWhenReady(preloadRef.current.duration, preloadRef.current);
        });
      }
      if (!analysesRef.current[nextTrack.id]) {
        void ensureAnalysis(nextTrack, 0).then((analysis) => {
          if (token !== prepTokenRef.current || !analysis || !preloadRef.current?.ready || !preloadRef.current.duration) return;
          armWhenReady(preloadRef.current.duration, preloadRef.current);
        });
      }
    },
    [
      ensureAnalysis,
      buildStoredPlan,
      getEngine,
      patchDjStatus,
      resolveNextIndex,
    ],
  );
  prepareNextRef.current = prepareNext;

  const triggerMix = useCallback(() => {
    const planState = planRef.current;
    if (!planState) return;
    const engine = getEngine();
    if (engine.isMixing() || mixInfoRef.current) return;
    if (!engine.isDeckReady(planState.incomingDeck)) return;
    if (engine.getDeckTrackId(planState.incomingDeck) !== planState.incomingTrackId) return;
    mixInfoRef.current = { incomingDeck: planState.incomingDeck, incomingTrackId: planState.incomingTrackId };
    const accepted = engine.beginMix(planState.plan, planState.beatSync);
    if (!accepted) {
      mixInfoRef.current = null;
      return;
    }
    patchDjStatus({
      transitionActive: true,
      phase: 'arming',
      progress: 0,
      technique: planState.plan.kind,
      description: describeTransition(planState.plan),
      incomingReady: true,
      incomingTrackId: planState.incomingTrackId,
      incomingTitle: stateRef.current.tracks.find((t) => t.id === planState.incomingTrackId)?.title ?? null,
      incomingBpm: planState.plan.incomingBpm,
      outgoingBpm: planState.plan.outgoingBpm,
      incomingRate: planState.plan.beatSync ? planState.plan.incomingRate : null,
    });
  }, [getEngine, patchDjStatus]);

  const finalizeAdvanceToDeck = useCallback(
    (incomingDeck: DeckId) => {
      const engine = getEngine();
      const incomingTrackId = engine.getDeckTrackId(incomingDeck);
      mixInfoRef.current = null;
      planRef.current = null;
      preloadRef.current = null;
      if (!incomingTrackId) return;
      const tracksNow = stateRef.current.tracks;
      const idx = tracksNow.findIndex((track) => track.id === incomingTrackId);
      if (idx < 0) {
        engine.pauseAll();
        setIsPlaying(false);
        return;
      }
      const newTime = engine.getTime(incomingDeck);
      const newDuration = engine.getDuration(incomingDeck);
      stateRef.current = { ...stateRef.current, currentIndex: idx, isPlaying: true };
      shufflePickRef.current = null;
      setCurrentIndex(idx);
      setCurrentTime(newTime);
      currentTimeRef.current = newTime;
      if (newDuration > 0) {
        setDuration(newDuration);
        durationRef.current = newDuration;
      }
      setIsPlaying(true);
      setPlaybackError(null);
      const oldDeck: DeckId = incomingDeck === 'A' ? 'B' : 'A';
      engine.unload(oldDeck);
      patchDjStatus({
        transitionActive: false,
        phase: null,
        progress: 0,
        incomingReady: false,
        incomingTrackId: null,
        incomingTitle: null,
        technique: null,
        description: null,
        incomingBpm: null,
        incomingRate: null,
        analyzing: false,
        outgoingBpm: analysesRef.current[incomingTrackId]?.bpm ?? null,
      });
      prepareNextRef.current(idx);
    },
    [getEngine, patchDjStatus],
  );

  const loadTrack = useCallback(
    (index: number, autoplay: boolean, source: Track[] = stateRef.current.tracks) => {
      const engine = getEngine();
      const track = source[index];
      if (!track) return;
      const requestId = ++loadRequestRef.current;
      prepTokenRef.current += 1;
      cancelMixIntentionally();
      mixInfoRef.current = null;
      planRef.current = null;
      preloadRef.current = null;
      failedPreloadRef.current.delete(track.id);
      shufflePickRef.current = null;
      const activeDeck = engine.getActiveDeck();
      const idleDeck = engine.getIdleDeck();
      engine.unload(idleDeck);
      stateRef.current = { ...stateRef.current, tracks: source, currentIndex: index };
      setCurrentIndex(index);
      setPlaybackError(null);
      setCurrentTime(0);
      currentTimeRef.current = 0;
      setDuration(0);
      durationRef.current = 0;
      setDjStatus({
        ...EMPTY_DJ_STATUS,
        outgoingBpm: analysesRef.current[track.id]?.bpm ?? null,
      });
      const loadPromise = engine.load(activeDeck, track.id, track.src);
      if (!analysesRef.current[track.id]) void ensureAnalysis(track, 0);
      if (autoplay) {
        setIsPlaying(true);
        engine.unlock();
        engine.playDeck(activeDeck).then(
          () => {
            if (requestId === loadRequestRef.current) setIsPlaying(true);
          },
          () => {
            if (requestId === loadRequestRef.current) {
              setIsPlaying(false);
              setPlaybackError('No se pudo reproducir este archivo. Prueba con otro formato de audio.');
            }
          },
        );
      } else {
        setIsPlaying(false);
      }
      loadPromise.then(
        (loadedDuration) => {
          if (requestId !== loadRequestRef.current) return;
          if (loadedDuration > 0) {
            setDuration(loadedDuration);
            durationRef.current = loadedDuration;
          }
          prepareNextRef.current(index);
        },
        (error: unknown) => {
          if (requestId !== loadRequestRef.current) return;
          setIsPlaying(false);
          const message = error instanceof Error ? error.message : '';
          if (/decodificar|compatible|cargar/.test(message)) setPlaybackError(message);
          else setPlaybackError('No se pudo cargar el archivo de audio.');
        },
      );
    },
    [cancelMixIntentionally, ensureAnalysis, getEngine],
  );

  const playTrack = useCallback(
    (index: number) => {
      stateRef.current = { ...stateRef.current, queueTrackIds: null };
      setQueueTrackIds(null);
      failedPreloadRef.current.delete(stateRef.current.tracks[index]?.id ?? '');
      loadTrack(index, true);
    },
    [loadTrack],
  );

  const playPlaylist = useCallback(
    (trackIds: string[], startTrackId?: string) => {
      const state = stateRef.current;
      const queue = trackIds.filter((id) => state.tracks.some((track) => track.id === id));
      const trackId = startTrackId && queue.includes(startTrackId) ? startTrackId : queue[0];
      if (!trackId) return;
      const index = state.tracks.findIndex((track) => track.id === trackId);
      stateRef.current = { ...stateRef.current, queueTrackIds: queue };
      setQueueTrackIds(queue);
      loadTrack(index, true, state.tracks);
    },
    [loadTrack],
  );

  const togglePlay = useCallback(() => {
    const s = stateRef.current;
    if (s.tracks.length === 0) return;
    const engine = getEngine();
    if (s.isPlaying) {
      engine.pauseAll();
      setIsPlaying(false);
      return;
    }
    const track = s.tracks[s.currentIndex];
    if (!track) return;
    const activeDeck = engine.getActiveDeck();
    if (engine.getDeckTrackId(activeDeck) !== track.id) {
      loadTrack(s.currentIndex, true, s.tracks);
      return;
    }
    const requestId = ++loadRequestRef.current;
    setPlaybackError(null);
    engine.unlock();
    const wasMixing = engine.isMixing() || mixInfoRef.current !== null;
    const playPromise = wasMixing ? engine.resumePlayback() : engine.playDeck(activeDeck);
    playPromise.then(
      () => {
        if (requestId === loadRequestRef.current) setIsPlaying(true);
      },
      () => {
        if (requestId === loadRequestRef.current) {
          setIsPlaying(false);
          setPlaybackError('No se pudo reproducir este archivo. Prueba con otro formato de audio.');
        }
      },
    );
  }, [getEngine, loadTrack]);

  const next = useCallback(() => {
    const s = stateRef.current;
    const engine = getEngine();
    const nextIndex = resolveNextIndex(s);
    if (nextIndex === null) {
      prepTokenRef.current += 1;
      cancelMixIntentionally();
      planRef.current = null;
      preloadRef.current = null;
      engine.pauseAll();
      setIsPlaying(false);
      return;
    }
    shufflePickRef.current = null;
    const target = s.tracks[nextIndex];
    if (target) failedPreloadRef.current.delete(target.id);
    loadTrack(nextIndex, true, s.tracks);
  }, [cancelMixIntentionally, getEngine, loadTrack, resolveNextIndex]);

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
    shufflePickRef.current = null;
    failedPreloadRef.current.delete(s.tracks[index]?.id ?? '');
    loadTrack(index, true, s.tracks);
  }, [loadTrack]);

  const seek = useCallback(
    (percent: number) => {
      const engine = getEngine();
      const activeDeck = engine.getActiveDeck();
      const activeDuration = engine.getDuration(activeDeck);
      if (!(activeDuration > 0) || !Number.isFinite(percent)) return;
      const target = (clampNumber(percent, 0, 100) / 100) * activeDuration;
      const wasMixing = engine.isMixing() || mixInfoRef.current !== null;
      if (wasMixing) cancelMixIntentionally();
      engine.seekActive(target);
      setCurrentTime(target);
      currentTimeRef.current = target;
      if (djSettingsRef.current.enabled && !engine.isMixing()) {
        prepareNextRef.current(stateRef.current.currentIndex);
      }
    },
    [cancelMixIntentionally, getEngine],
  );

  const setVolume = useCallback(
    (v: number) => {
      const value = clampNumber(v, 0, 1);
      volumeRef.current = value;
      setVolumeState(value);
      const engine = getEngine();
      engine.setVolume(value);
      if (value > 0 && mutedRef.current) {
        mutedRef.current = false;
        setMuted(false);
        engine.setMuted(false);
      }
    },
    [getEngine],
  );

  const toggleMute = useCallback(() => {
    const nextMuted = !mutedRef.current;
    mutedRef.current = nextMuted;
    setMuted(nextMuted);
    getEngine().setMuted(nextMuted);
  }, [getEngine]);

  const toggleShuffle = useCallback(() => {
    shufflePickRef.current = null;
    setIsShuffle((prev) => !prev);
  }, []);

  const cycleRepeat = useCallback(() => {
    setRepeatMode((m) => ((m + 1) % 3) as RepeatMode);
  }, []);

  const updateDjSettings = useCallback(
    (patch: Partial<DjSettings>) => {
      const prev = djSettingsRef.current;
      const duration = Number.isFinite(patch.duration) ? clampNumber(patch.duration as number, 2, 30) : prev.duration;
      const intensity = Number.isFinite(patch.intensity) ? clampNumber(patch.intensity as number, 0, 1) : prev.intensity;
      const nextSettings: DjSettings = {
        enabled: patch.enabled ?? prev.enabled,
        duration,
        mode: patch.mode ?? prev.mode,
        intensity,
        bpmSync: patch.bpmSync ?? prev.bpmSync,
      };
      djSettingsRef.current = nextSettings;
      setDjSettings(nextSettings);
      try {
        localStorage.setItem(DJ_SETTINGS_KEY, JSON.stringify(nextSettings));
      } catch {
        // sin persistencia disponible
      }
      const engine = getEngine();
      if (!nextSettings.enabled) {
        if (engine.isMixing() || mixInfoRef.current) cancelMixIntentionally();
        prepTokenRef.current += 1;
        planRef.current = null;
        mixInfoRef.current = null;
        const idleDeck = engine.getIdleDeck();
        if (!engine.isMixing() && preloadRef.current && preloadRef.current.deck === idleDeck) {
          if (engine.getDeckTrackId(idleDeck)) engine.unload(idleDeck);
          preloadRef.current = null;
        }
        setDjStatus({
          ...EMPTY_DJ_STATUS,
          outgoingBpm: analysesRef.current[stateRef.current.tracks[stateRef.current.currentIndex]?.id ?? '']?.bpm ?? null,
        });
        return;
      }
      if (!engine.isMixing() && !mixInfoRef.current) {
        prepareNextRef.current(stateRef.current.currentIndex);
      }
    },
    [cancelMixIntentionally, getEngine],
  );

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
      const nextTracksAll = [...stateRef.current.tracks, ...newTracks];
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
        const engine = getEngine();
        stateRef.current = { ...stateRef.current, tracks: nextTracksAll, currentIndex: 0 };
        setCurrentIndex(0);
        setIsPlaying(false);
        const activeDeck = engine.getActiveDeck();
        void engine.load(activeDeck, first.id, first.src).then(
          (loadedDuration) => {
            if (loadedDuration > 0) {
              setDuration(loadedDuration);
              durationRef.current = loadedDuration;
            }
            prepareNextRef.current(0);
          },
          () => undefined,
        );
      }
      analysisService.prefetchAll(newTracks);
    },
    [getEngine, libraryReady],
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
          const engine = getEngine();
          const current = stateRef.current;
          const currentIndexInLatest = current.tracks.findIndex((item) => item.id === track.id);
          if (currentIndexInLatest < 0) return;

          const isMixingWithRemoved = mixInfoRef.current !== null || engine.isMixing();
          if (isMixingWithRemoved) cancelMixIntentionally();

          objectUrlsRef.current.delete(track.src);
          URL.revokeObjectURL(track.src);
          analysisService.forget(track.id);
          failedPreloadRef.current.delete(track.id);
          const nextAnalyses = { ...analysesRef.current };
          delete nextAnalyses[track.id];
          analysesRef.current = nextAnalyses;
          setAnalyses(nextAnalyses);
          const nextTracks = current.tracks.filter((item) => item.id !== track.id);
          const nextPlaylists = playlistsRef.current.map((playlist) => ({
            ...playlist,
            trackIds: playlist.trackIds.filter((trackId) => trackId !== track.id),
          }));
          playlistsRef.current = nextPlaylists;
          setPlaylists(nextPlaylists);
          setQueueTrackIds((currentQueue) => currentQueue?.filter((trackId) => trackId !== track.id) ?? null);
          const nextQueue = current.queueTrackIds?.filter((trackId) => trackId !== track.id) ?? null;
          setTracks(nextTracks);
          if (nextTracks.length === 0) {
            prepTokenRef.current += 1;
            planRef.current = null;
            preloadRef.current = null;
            engine.cancelMix();
            engine.pauseAll();
            engine.unload(engine.getActiveDeck());
            engine.unload(engine.getIdleDeck());
            stateRef.current = { ...current, tracks: [], currentIndex: -1, queueTrackIds: nextQueue };
            setCurrentIndex(-1);
            setIsPlaying(false);
            setCurrentTime(0);
            setDuration(0);
            setPlaybackError(null);
            setDjStatus({ ...EMPTY_DJ_STATUS });
            return;
          }
          if (preloadRef.current?.trackId === track.id) {
            preloadRef.current = null;
          }

          const currentTrackId = current.tracks[current.currentIndex]?.id;
          if (currentTrackId !== track.id) {
            const nextCurrentIndex = nextTracks.findIndex((item) => item.id === currentTrackId);
            stateRef.current = { ...current, tracks: nextTracks, currentIndex: nextCurrentIndex, queueTrackIds: nextQueue };
            setCurrentIndex(nextCurrentIndex);
            if (djSettingsRef.current.enabled && !engine.isMixing()) {
              prepareNextRef.current(nextCurrentIndex);
            }
            return;
          }
          const nextIndex = Math.min(currentIndexInLatest, nextTracks.length - 1);
          loadTrack(nextIndex, current.isPlaying, nextTracks);
        },
        () => undefined,
      );
    },
    [cancelMixIntentionally, getEngine, loadTrack],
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

  // Replanificar cuando cambia la cola, shuffle o repetición
  useEffect(() => {
    shufflePickRef.current = null;
  }, [isShuffle]);

  useEffect(() => {
    if (!djSettingsRef.current.enabled) return;
    const engine = getEngine();
    if (engine.isMixing() || mixInfoRef.current) return;
    prepareNextRef.current(stateRef.current.currentIndex);
  }, [getEngine, isShuffle, repeatMode, queueTrackIds]);

  const handleMixUpdate = useCallback(
    (progress: number | null, phase: 'arming' | 'mixing' | null) => {
      if (progress === null || phase === null) {
        setDjStatus((prev) => ({ ...prev, transitionActive: false, phase: null, progress: 0 }));
        if (mixInfoRef.current && !intentionalCancelRef.current) {
          const info = mixInfoRef.current;
          mixInfoRef.current = null;
          failedPreloadRef.current.add(info.incomingTrackId);
          planRef.current = null;
          const engine = getEngine();
          if (engine.getDeckTrackId(info.incomingDeck) === info.incomingTrackId) engine.unload(info.incomingDeck);
          if (preloadRef.current?.trackId === info.incomingTrackId) preloadRef.current = null;
          patchDjStatus({ incomingReady: false, incomingBpm: null, incomingRate: null, technique: null, description: null });
          window.setTimeout(() => {
            if (stateRef.current.isPlaying) prepareNextRef.current(stateRef.current.currentIndex);
          }, 120);
        }
        return;
      }
      setDjStatus((prev) => ({ ...prev, transitionActive: true, phase, progress }));
    },
    [getEngine, patchDjStatus],
  );

  const handleMixComplete = useCallback(
    (info: MixCompleteInfo) => {
      finalizeAdvanceToDeck(info.incoming);
    },
    [finalizeAdvanceToDeck],
  );

  const handleDeckEnded = useCallback(
    (deck: DeckId) => {
      const engine = getEngine();
      const s = stateRef.current;
      if (deck !== engine.getActiveDeck()) return;
      if (!s.isPlaying && engine.isUserPaused()) return;
      if (s.repeatMode === 2) {
        engine.seekActive(0);
        void engine.playDeck(deck).catch(() => {
          setPlaybackError('No se pudo repetir este archivo de audio.');
        });
        return;
      }
      const preload = preloadRef.current;
      const idleDeck = engine.getIdleDeck();
      if (
        preload &&
        preload.ready &&
        preload.deck === idleDeck &&
        engine.getDeckTrackId(idleDeck) === preload.trackId &&
        s.tracks.some((track) => track.id === preload.trackId)
      ) {
        intentionalCancelRef.current = true;
        let promoted = false;
        try {
          promoted = engine.promoteIdleDeck();
        } finally {
          intentionalCancelRef.current = false;
        }
        if (promoted) {
          mixInfoRef.current = null;
          planRef.current = null;
          preloadRef.current = null;
          const durationIn = engine.getDuration(idleDeck);
          stateRef.current = { ...stateRef.current, isPlaying: true };
          setDuration(durationIn > 0 ? durationIn : 0);
          durationRef.current = durationIn > 0 ? durationIn : 0;
          setCurrentTime(0);
          currentTimeRef.current = 0;
          setIsPlaying(true);
          setPlaybackError(null);
          void engine.playDeck(idleDeck).then(
            () => undefined,
            () => {
              setIsPlaying(false);
              setPlaybackError('No se pudo reproducir este archivo. Prueba con otro formato de audio.');
            },
          );
          finalizeAdvanceToDeck(idleDeck);
          return;
        }
      }
      const nextIndex = resolveNextIndex(s);
      if (nextIndex === null) {
        engine.pauseAll();
        setIsPlaying(false);
        return;
      }
      loadTrack(nextIndex, true, s.tracks);
    },
    [finalizeAdvanceToDeck, getEngine, loadTrack, resolveNextIndex],
  );

  const handleDeckError = useCallback(
    (deck: DeckId, message: string) => {
      const engine = getEngine();
      if (deck === engine.getActiveDeck() || engine.isMixing()) {
        setPlaybackError(message);
        if (deck === engine.getActiveDeck() && !engine.isMixing()) {
          setIsPlaying(false);
        }
      }
    },
    [getEngine],
  );

  handlersRef.current = {
    onDeckEnded: handleDeckEnded,
    onDeckError: handleDeckError,
    onMixUpdate: handleMixUpdate,
    onMixComplete: handleMixComplete,
  };

  tickRef.current = () => {
    const engine = getEngine();
    const s = stateRef.current;
    if (!s.isPlaying) return;
    const activeDeck = engine.getActiveDeck();
    const t = engine.getTime(activeDeck);
    const dur = engine.getDuration(activeDeck);
    currentTimeRef.current = t;
    durationRef.current = dur;
    setCurrentTime((prev) => (Math.abs(prev - t) > 0.03 ? t : prev));
    if (dur > 0) setDuration((prev) => (Math.abs(prev - dur) > 0.15 ? dur : prev));

    const settings = djSettingsRef.current;
    if (!settings.enabled) return;
    if (mixInfoRef.current || engine.isMixing()) return;
    const planState = planRef.current;
    if (
      planState &&
      planState.outgoingTrackId === engine.getDeckTrackId(activeDeck) &&
      planState.outgoingDeck === activeDeck &&
      engine.isDeckReady(planState.incomingDeck) &&
      engine.getDeckTrackId(planState.incomingDeck) === planState.incomingTrackId
    ) {
      if (t >= planState.plan.startAt - MIX_TRIGGER_LEAD) triggerMix();
      return;
    }

    // Fallback: el plan no se armó (análisis lento) y la pista está por terminar.
    const preload = preloadRef.current;
    if (!preload || !preload.ready || !(preload.duration > 0) || planRef.current) return;
    const idleDeck = engine.getIdleDeck();
    if (preload.deck !== idleDeck || engine.getDeckTrackId(idleDeck) !== preload.trackId) return;
    const nextTrack = s.tracks[preload.index];
    const curTrack = s.tracks[s.currentIndex];
    if (!nextTrack || !curTrack || nextTrack.id !== preload.trackId) return;
    const remaining = dur - t;
    if (remaining > dur * 0.35 + MIX_TRIGGER_LEAD) return;
    const outA = analysesRef.current[curTrack.id] ?? null;
    const inA = analysesRef.current[nextTrack.id] ?? null;
    const plan = planTransition({
      outgoing: outA,
      incoming: inA,
      outgoingDuration: dur,
      incomingDuration: preload.duration,
      currentPosition: t,
      settings,
    });
    const beatSync: BeatSyncSpec | null =
      plan.beatSync && outA && inA && outA.beatPeriod && inA.beatPeriod
        ? {
            outgoingPhase: outA.beatPhase,
            outgoingPeriod: outA.beatPeriod,
            incomingPhase: inA.beatPhase,
            incomingPeriod: inA.beatPeriod,
          }
        : null;
    planRef.current = {
      plan,
      outgoingTrackId: curTrack.id,
      incomingTrackId: nextTrack.id,
      incomingIndex: preload.index,
      outgoingDeck: activeDeck,
      incomingDeck: preload.deck,
      beatSync,
    };
    patchDjStatus({
      incomingReady: true,
      incomingTrackId: nextTrack.id,
      incomingTitle: nextTrack.title,
      technique: plan.kind,
      description: describeTransition(plan),
      outgoingBpm: outA?.bpm ?? null,
      incomingBpm: inA?.bpm ?? null,
      incomingRate: plan.beatSync ? plan.incomingRate : null,
      analyzing: false,
    });
    if (t >= plan.startAt - MIX_TRIGGER_LEAD) triggerMix();
  };

  useEffect(() => {
    const id = window.setInterval(() => tickRef.current(), TIME_TICK_MS);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    return () => {
      if (engineRef.current) {
        engineRef.current.dispose();
        engineRef.current = null;
      }
      for (const url of objectUrlsRef.current) {
        URL.revokeObjectURL(url);
      }
      objectUrlsRef.current.clear();
    };
  }, []);

  const currentAnalysis = currentIndex >= 0 ? analyses[tracks[currentIndex]?.id ?? ''] ?? null : null;
  const incomingAnalysis = djStatus.incomingTrackId ? analyses[djStatus.incomingTrackId] ?? null : null;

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
    currentAnalysis,
    incomingAnalysis,
    djSettings,
    djStatus,
    updateDjSettings,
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

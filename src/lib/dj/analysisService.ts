import { ANALYSIS_SAMPLE_RATE, ANALYSIS_VERSION, analyzeSamples } from './dsp';
import type { TrackAnalysis } from './types';
import { readStoredAnalyses, saveStoredAnalysis } from '../musicStorage';

interface AnalysisJob {
  track: { id: string; src: string };
  priority: number;
  order: number;
  resolve: (analysis: TrackAnalysis | null) => void;
}

type AnalysisListener = (trackId: string, analysis: TrackAnalysis | null) => void;

function normalizeAnalysis(analysis: TrackAnalysis | null | undefined): TrackAnalysis | null {
  if (!analysis || analysis.version !== ANALYSIS_VERSION) return null;
  if (!Number.isFinite(analysis.duration) || analysis.duration <= 0) return null;
  return analysis;
}

class AnalysisService {
  private memory = new Map<string, TrackAnalysis>();
  private pending = new Map<string, Promise<TrackAnalysis | null>>();
  private failed = new Set<string>();
  private queue: AnalysisJob[] = [];
  private running = false;
  private order = 0;
  private worker: Worker | null = null;
  private workerFailed = false;
  private workerRequestId = 0;
  private workerWaiters = new Map<number, { resolve: (a: TrackAnalysis) => void; reject: (e: Error) => void }>();
  private listener: AnalysisListener | null = null;
  private hydrated: Promise<void> | null = null;

  setListener(listener: AnalysisListener | null): void {
    this.listener = listener;
  }

  hydrate(): Promise<void> {
    if (!this.hydrated) {
      this.hydrated = readStoredAnalyses()
        .then((stored) => {
          for (const [trackId, analysis] of Object.entries(stored)) {
            const valid = normalizeAnalysis(analysis);
            if (valid) {
              this.memory.set(trackId, valid);
              this.listener?.(trackId, valid);
            }
          }
        })
        .catch(() => undefined);
    }
    return this.hydrated;
  }

  getCached(trackId: string): TrackAnalysis | null {
    return this.memory.get(trackId) ?? null;
  }

  hasFailed(trackId: string): boolean {
    return this.failed.has(trackId);
  }

  forget(trackId: string): void {
    this.memory.delete(trackId);
    this.failed.delete(trackId);
    this.pending.delete(trackId);
  }

  request(track: { id: string; src: string }, priority = 1): Promise<TrackAnalysis | null> {
    const cached = this.memory.get(track.id);
    if (cached) return Promise.resolve(cached);
    if (this.failed.has(track.id)) return Promise.resolve(null);
    const existing = this.pending.get(track.id);
    if (existing) return existing;

    const promise = new Promise<TrackAnalysis | null>((resolve) => {
      const finish = (analysis: TrackAnalysis | null) => {
        this.pending.delete(track.id);
        resolve(analysis);
      };
      const job: AnalysisJob = { track, priority, order: this.order++, resolve: finish };
      this.queue.push(job);
    });
    this.pending.set(track.id, promise);
    void this.hydrate().then(() => {
      const stored = this.memory.get(track.id);
      if (stored) {
        const index = this.queue.findIndex((job) => job.track.id === track.id);
        if (index >= 0) {
          const [job] = this.queue.splice(index, 1);
          job.resolve(stored);
        }
        return;
      }
      void this.processQueue();
    });
    return promise;
  }

  prefetchAll(tracks: { id: string; src: string }[]): void {
    for (const track of tracks) {
      if (this.memory.has(track.id) || this.failed.has(track.id) || this.pending.has(track.id)) continue;
      void this.request(track, 2);
    }
  }

  private async processQueue(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      while (this.queue.length > 0) {
        this.queue.sort((a, b) => a.priority - b.priority || a.order - b.order);
        const job = this.queue.shift() as AnalysisJob;
        const cached = this.memory.get(job.track.id);
        if (cached) {
          job.resolve(cached);
          continue;
        }
        let result: TrackAnalysis | null = null;
        try {
          result = normalizeAnalysis(await this.analyze(job.track));
        } catch {
          result = null;
        }
        if (result) {
          this.memory.set(job.track.id, result);
          saveStoredAnalysis(result).catch(() => undefined);
          this.listener?.(job.track.id, result);
        } else {
          this.failed.add(job.track.id);
          this.listener?.(job.track.id, null);
        }
        job.resolve(result);
      }
    } finally {
      this.running = false;
    }
  }

  private getWorker(): Worker | null {
    if (this.workerFailed) return null;
    if (this.worker) return this.worker;
    if (typeof Worker === 'undefined') {
      this.workerFailed = true;
      return null;
    }
    try {
      const worker = new Worker(new URL('./analysisWorker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = (event: MessageEvent<{ id: number; result?: TrackAnalysis; error?: string }>) => {
        const waiter = this.workerWaiters.get(event.data.id);
        if (!waiter) return;
        this.workerWaiters.delete(event.data.id);
        if (event.data.result) waiter.resolve(event.data.result);
        else waiter.reject(new Error(event.data.error ?? 'Error de análisis'));
      };
      worker.onerror = () => {
        this.workerFailed = true;
        for (const waiter of this.workerWaiters.values()) waiter.reject(new Error('Worker de análisis no disponible'));
        this.workerWaiters.clear();
        worker.terminate();
        this.worker = null;
      };
      this.worker = worker;
      return worker;
    } catch {
      this.workerFailed = true;
      return null;
    }
  }

  private analyzeInWorker(samples: Float32Array, sampleRate: number, trackId: string, duration: number): Promise<TrackAnalysis> {
    const worker = this.getWorker();
    if (!worker) {
      return new Promise((resolve) => {
        // Fallback sin Worker: se cede un frame antes de analizar.
        setTimeout(() => resolve(analyzeSamples(samples, sampleRate, trackId, duration)), 0);
      });
    }
    const id = ++this.workerRequestId;
    return new Promise<TrackAnalysis>((resolve, reject) => {
      this.workerWaiters.set(id, { resolve, reject });
      worker.postMessage({ id, samples, sampleRate, trackId, duration }, [samples.buffer]);
    });
  }

  private async decodeTrack(src: string): Promise<{ samples: Float32Array; sampleRate: number; duration: number }> {
    const response = await fetch(src);
    if (!response.ok) throw new Error('No se pudo leer el archivo de audio');
    const arrayBuffer = await response.arrayBuffer();
    const OfflineCtor = window.OfflineAudioContext ??
      (window as unknown as { webkitOfflineAudioContext?: typeof OfflineAudioContext }).webkitOfflineAudioContext;
    if (!OfflineCtor) throw new Error('OfflineAudioContext no disponible');

    let buffer: AudioBuffer;
    let targetRate = ANALYSIS_SAMPLE_RATE;
    try {
      const offline = new OfflineCtor(1, 1, ANALYSIS_SAMPLE_RATE);
      buffer = await offline.decodeAudioData(arrayBuffer.slice(0));
    } catch {
      targetRate = 44100;
      const offline = new OfflineCtor(1, 1, 44100);
      buffer = await offline.decodeAudioData(arrayBuffer);
    }

    const channels = buffer.numberOfChannels;
    const length = buffer.length;
    let samples = new Float32Array(length);
    if (channels === 1) {
      samples.set(buffer.getChannelData(0));
    } else {
      for (let ch = 0; ch < channels; ch += 1) {
        const data = buffer.getChannelData(ch);
        for (let i = 0; i < length; i += 1) samples[i] += data[i];
      }
      const scale = 1 / channels;
      for (let i = 0; i < length; i += 1) samples[i] *= scale;
    }
    if (targetRate !== ANALYSIS_SAMPLE_RATE) {
      const factor = Math.max(1, Math.round(targetRate / ANALYSIS_SAMPLE_RATE));
      const outLength = Math.floor(length / factor);
      const down = new Float32Array(outLength);
      for (let i = 0; i < outLength; i += 1) {
        let sum = 0;
        for (let k = 0; k < factor; k += 1) sum += samples[i * factor + k];
        down[i] = sum / factor;
      }
      samples = down;
      targetRate = targetRate / factor;
    }
    return { samples, sampleRate: targetRate, duration: buffer.duration };
  }

  private async analyze(track: { id: string; src: string }): Promise<TrackAnalysis | null> {
    const { samples, sampleRate, duration } = await this.decodeTrack(track.src);
    if (samples.length < sampleRate * 2) return null;
    return this.analyzeInWorker(samples, sampleRate, track.id, duration);
  }
}

export const analysisService = new AnalysisService();

import { analyzeSamples } from './dsp';

interface WorkerScope {
  onmessage: ((event: MessageEvent) => void) | null;
  postMessage: (message: unknown) => void;
}

const scope = self as unknown as WorkerScope;

interface AnalyzeRequest {
  id: number;
  samples: Float32Array;
  sampleRate: number;
  trackId: string;
  duration: number;
}

scope.onmessage = (event: MessageEvent<AnalyzeRequest>) => {
  const { id, samples, sampleRate, trackId, duration } = event.data;
  try {
    const result = analyzeSamples(samples, sampleRate, trackId, duration);
    scope.postMessage({ id, result });
  } catch (error) {
    scope.postMessage({ id, error: error instanceof Error ? error.message : 'Error de análisis' });
  }
};

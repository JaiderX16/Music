import type { KeyMode, TrackAnalysis } from './types';

export const ANALYSIS_VERSION = 3;
export const ANALYSIS_SAMPLE_RATE = 11025;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function mod(value: number, period: number): number {
  if (!Number.isFinite(period) || period <= 0) return 0;
  return ((value % period) + period) % period;
}

/** FFT radix-2 in-place. re/im length must be a power of two. */
export function fft(re: Float32Array, im: Float32Array): void {
  const n = re.length;
  let j = 0;
  for (let i = 0; i < n; i += 1) {
    if (i < j) {
      const tr = re[i];
      const ti = im[i];
      re[i] = re[j];
      im[i] = im[j];
      re[j] = tr;
      im[j] = ti;
    }
    let bit = n >> 1;
    while (j & bit) {
      j ^= bit;
      bit >>= 1;
    }
    j ^= bit;
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wRe = Math.cos(ang);
    const wIm = Math.sin(ang);
    const half = len >> 1;
    for (let i = 0; i < n; i += len) {
      let curRe = 1;
      let curIm = 0;
      for (let k = 0; k < half; k += 1) {
        const uRe = re[i + k];
        const uIm = im[i + k];
        const vRe = re[i + k + half] * curRe - im[i + k + half] * curIm;
        const vIm = re[i + k + half] * curIm + im[i + k + half] * curRe;
        re[i + k] = uRe + vRe;
        im[i + k] = uIm + vIm;
        re[i + k + half] = uRe - vRe;
        im[i + k + half] = uIm - vIm;
        const nextRe = curRe * wRe - curIm * wIm;
        curIm = curRe * wIm + curIm * wRe;
        curRe = nextRe;
      }
    }
  }
}

function hannWindow(size: number): Float32Array {
  const win = new Float32Array(size);
  for (let i = 0; i < size; i += 1) {
    win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (size - 1));
  }
  return win;
}

interface OnsetEnvelope {
  data: Float32Array;
  fps: number;
  frameOffset: number;
}

/**
 * Envolvente de ataques por flujo espectral positivo (STFT 1024 / hop 256).
 * Detecta cambios de energía en todas las bandas, no solo el volumen global.
 */
export function computeOnsetEnvelope(
  samples: Float32Array,
  sampleRate: number,
  fftSize = 1024,
  hop = 256,
): OnsetEnvelope {
  const fps = sampleRate / hop;
  const frameCount = Math.max(0, Math.floor((samples.length - fftSize) / hop) + 1);
  const data = new Float32Array(Math.max(0, frameCount - 1));
  // El índice n de datos corresponde al centro de la ventana del frame n+1.
  const frameOffset = fftSize / 2 / sampleRate + hop / sampleRate;
  if (frameCount < 2) return { data, fps, frameOffset };

  const win = hannWindow(fftSize);
  const re = new Float32Array(fftSize);
  const im = new Float32Array(fftSize);
  let prevMag = new Float32Array(fftSize / 2);
  let curMag = new Float32Array(fftSize / 2);

  for (let f = 0; f < frameCount; f += 1) {
    const start = f * hop;
    for (let i = 0; i < fftSize; i += 1) {
      re[i] = samples[start + i] * win[i];
      im[i] = 0;
    }
    fft(re, im);
    let flux = 0;
    for (let k = 1; k < fftSize / 2; k += 1) {
      const mag = Math.log1p(20 * Math.hypot(re[k], im[k]));
      curMag[k] = mag;
      if (f > 0) {
        const diff = mag - prevMag[k];
        if (diff > 0) flux += diff;
      }
    }
    if (f > 0) data[f - 1] = flux;
    const tmp = prevMag;
    prevMag = curMag;
    curMag = tmp;
  }

  // Normalización robusta (media local eliminada) para autocorrelación estable.
  const mean = data.reduce((sum, v) => sum + v, 0) / Math.max(1, data.length);
  const localWindow = Math.max(3, Math.round(fps * 0.4));
  const out = new Float32Array(data.length);
  let running = 0;
  for (let i = 0; i < data.length; i += 1) {
    running += data[i];
    if (i >= localWindow) running -= data[i - localWindow];
    const localMean = running / Math.min(i + 1, localWindow);
    out[i] = Math.max(0, data[i] - Math.max(mean * 0.35, localMean * 0.9));
  }
  return { data: out, fps, frameOffset: fftSize / 2 / sampleRate + hop / sampleRate };
}

export interface TempoEstimate {
  bpm: number;
  confidence: number;
  beatPhase: number;
  beatPeriod: number;
}

function envelopeAt(data: Float32Array, position: number): number {
  if (position < 0 || position > data.length - 1) return 0;
  const i0 = Math.floor(position);
  const frac = position - i0;
  const a = data[i0] ?? 0;
  const b = data[Math.min(data.length - 1, i0 + 1)] ?? 0;
  return a + (b - a) * frac;
}

function nextPowerOfTwo(value: number): number {
  let n = 1;
  while (n < value) n <<= 1;
  return n;
}

function tempoPrior(bpm: number): number {
  return Math.exp(-0.5 * Math.pow(Math.log2(bpm / 112) / 0.85, 2));
}

/**
 * Estima tempo y fase mediante espectro de la envolvente de ataques (DFT exacta
 * en frecuencia fraccionaria). Resuelve la ambigüedad mitad/doble con la suma
 * de armónicos y un prior de tempo centrado en 112 BPM.
 */
export function estimateTempo(envelope: Float32Array, fps: number): TempoEstimate | null {
  const n = envelope.length;
  if (n < Math.round(fps * 4)) return null;

  let mean = 0;
  for (let i = 0; i < n; i += 1) mean += envelope[i];
  mean /= n;
  const centered = new Float32Array(n);
  let sumSq = 0;
  for (let i = 0; i < n; i += 1) {
    centered[i] = envelope[i] - mean;
    sumSq += centered[i] * centered[i];
  }
  if (sumSq <= 1e-9) return null;

  const fftLen = nextPowerOfTwo(n);
  const re = new Float32Array(fftLen);
  const im = new Float32Array(fftLen);
  re.set(centered);
  fft(re, im);
  const half = fftLen / 2;
  const binHz = fps / fftLen;
  const mag = new Float32Array(half);
  for (let k = 0; k < half; k += 1) mag[k] = Math.hypot(re[k], im[k]);

  const minBpm = 55;
  const maxBpm = 205;
  const minBin = Math.max(1, Math.floor(minBpm / (60 * binHz)));
  const maxBin = Math.min(half - 1, Math.ceil(maxBpm / (60 * binHz)));
  if (maxBin <= minBin) return null;

  const scoreBin = (k: number): number => {
    let score = mag[k];
    if (2 * k < half) score += 0.5 * mag[2 * k];
    if (3 * k < half) score += 0.33 * mag[3 * k];
    const bpm = 60 * k * binHz;
    return score * (0.8 + 0.2 * tempoPrior(bpm));
  };

  let bestBin = minBin;
  let bestScore = -1;
  let scoreSum = 0;
  for (let k = minBin; k <= maxBin; k += 1) {
    const score = scoreBin(k);
    scoreSum += score;
    if (score > bestScore) {
      bestScore = score;
      bestBin = k;
    }
  }
  if (!(bestScore > 0)) return null;

  const exactScore = (bpm: number): number => {
    const fFrame = bpm / 60 / fps;
    let total = 0;
    for (let h = 1; h <= 3; h += 1) {
      const w = 2 * Math.PI * fFrame * h;
      const cw = Math.cos(w);
      const sw = Math.sin(w);
      let c = 1;
      let s = 0;
      let reS = 0;
      let imS = 0;
      for (let i = 0; i < n; i += 1) {
        reS += centered[i] * c;
        imS -= centered[i] * s;
        const nc = c * cw - s * sw;
        s = s * cw + c * sw;
        c = nc;
      }
      const weight = h === 1 ? 1 : h === 2 ? 0.5 : 0.33;
      total += (Math.hypot(reS, imS) / n) * weight;
    }
    return total * (0.8 + 0.2 * tempoPrior(bpm));
  };

  let lo = Math.max(minBpm, 60 * (bestBin - 1.5) * binHz);
  let hi = Math.min(maxBpm, 60 * (bestBin + 1.5) * binHz);
  for (let iteration = 0; iteration < 26; iteration += 1) {
    const m1 = lo + (hi - lo) / 3;
    const m2 = hi - (hi - lo) / 3;
    if (exactScore(m1) < exactScore(m2)) lo = m1;
    else hi = m2;
  }
  const bpm = clamp((lo + hi) / 2, minBpm, maxBpm);
  const beatPeriod = 60 / bpm;

  // DFT exacta a la frecuencia fundamental para fase y coherencia.
  const fFrame = bpm / 60 / fps;
  const w = 2 * Math.PI * fFrame;
  const cw = Math.cos(w);
  const sw = Math.sin(w);
  let c = 1;
  let s = 0;
  let reS = 0;
  let imS = 0;
  for (let i = 0; i < n; i += 1) {
    reS += centered[i] * c;
    imS -= centered[i] * s;
    const nc = c * cw - s * sw;
    s = s * cw + c * sw;
    c = nc;
  }
  const fundamental = Math.hypot(reS, imS);
  const coherence = fundamental / Math.sqrt(sumSq * n);
  const prominence = bestScore / (scoreSum / Math.max(1, maxBin - minBin + 1) + 1e-9);
  const confidence = clamp(
    0.65 * clamp(coherence / 0.25, 0, 1) + 0.35 * clamp((prominence - 1.5) / 6, 0, 1),
    0,
    1,
  );

  const angle = Math.atan2(imS, reS);
  const phaseFrames = (-angle / (2 * Math.PI * fFrame));
  const beatPhase = mod(phaseFrames / fps, beatPeriod);
  return { bpm, confidence, beatPhase, beatPeriod };
}

export interface SilenceEstimate {
  leadingSilence: number;
  trailingSilence: number;
}

function computeRmsFrames(samples: Float32Array, sampleRate: number, windowSec: number, hopSec: number) {
  const win = Math.max(1, Math.round(windowSec * sampleRate));
  const hop = Math.max(1, Math.round(hopSec * sampleRate));
  const count = Math.max(1, Math.floor(Math.max(0, samples.length - win) / hop) + 1);
  const rms = new Float32Array(count);
  const times = new Float32Array(count);
  for (let f = 0; f < count; f += 1) {
    const start = f * hop;
    const end = Math.min(samples.length, start + win);
    let sum = 0;
    for (let i = start; i < end; i += 1) sum += samples[i] * samples[i];
    rms[f] = Math.sqrt(sum / Math.max(1, end - start));
    times[f] = (start + Math.min(win, end - start) / 2) / sampleRate;
  }
  return { rms, times, hopSec };
}

function smooth(values: Float32Array, radius: number): Float32Array {
  const out = new Float32Array(values.length);
  let sum = 0;
  const prefix = new Float64Array(values.length + 1);
  for (let i = 0; i < values.length; i += 1) prefix[i + 1] = prefix[i] + values[i];
  for (let i = 0; i < values.length; i += 1) {
    const a = Math.max(0, i - radius);
    const b = Math.min(values.length, i + radius + 1);
    sum = prefix[b] - prefix[a];
    out[i] = sum / (b - a);
  }
  return out;
}

export function detectSilence(samples: Float32Array, sampleRate: number, duration: number): SilenceEstimate {
  const { rms, times } = computeRmsFrames(samples, sampleRate, 0.08, 0.04);
  let peak = 0;
  for (let i = 0; i < rms.length; i += 1) peak = Math.max(peak, rms[i]);
  if (peak <= 1e-5) return { leadingSilence: 0, trailingSilence: 0 };
  const threshold = Math.max(peak * 0.03, 0.0015);
  let first = 0;
  while (first < rms.length && rms[first] < threshold) first += 1;
  let last = rms.length - 1;
  while (last >= 0 && rms[last] < threshold) last -= 1;
  const leadingSilence = first >= rms.length ? 0 : clamp(times[first] - 0.04, 0, duration);
  const trailingSilence = last < 0 ? 0 : clamp(duration - (times[last] + 0.04), 0, duration);
  if (leadingSilence < 0.08) { /* umbral mínimo para no recortar ataques */ }
  return {
    leadingSilence: leadingSilence > 0.12 ? leadingSilence : 0,
    trailingSilence: trailingSilence > 0.12 ? trailingSilence : 0,
  };
}

interface StructureEstimate {
  introEnd: number;
  outroStart: number;
  energy: number;
  loudness: number;
  beatEnergy: number[];
  rmsTimes: Float32Array;
  rmsSmoothed: Float32Array;
}

function estimateStructure(
  samples: Float32Array,
  sampleRate: number,
  duration: number,
  beatPhase: number,
  beatPeriod: number | null,
): StructureEstimate {
  const { rms, times, hopSec } = computeRmsFrames(samples, sampleRate, 0.4, 0.1);
  const smoothed = smooth(rms, Math.max(1, Math.round(0.7 / hopSec)));
  let loudness = 0;
  for (let i = 0; i < rms.length; i += 1) loudness += rms[i];
  loudness /= Math.max(1, rms.length);
  const energy = clamp(loudness / 0.35, 0, 1);
  let peak = 0;
  for (let i = 0; i < smoothed.length; i += 1) peak = Math.max(peak, smoothed[i]);
  if (peak <= 1e-5) {
    return { introEnd: 0, outroStart: duration, energy: 0, loudness: 0, beatEnergy: [], rmsTimes: times, rmsSmoothed: smoothed };
  }

  // La referencia de energía se calcula sobre la señal suavizada para tolerar
  // música percusiva (picos breves separados por silencios).
  const active: number[] = [];
  for (let i = 0; i < smoothed.length; i += 1) if (smoothed[i] > peak * 0.08) active.push(smoothed[i]);
  active.sort((a, b) => a - b);
  const medianActive = active.length > 0 ? active[Math.floor(active.length / 2)] : peak;
  const introThreshold = medianActive * 0.6;
  const outroThreshold = medianActive * 0.65;

  let firstMain = 0;
  while (firstMain < smoothed.length - 1 && smoothed[firstMain] < introThreshold) firstMain += 1;
  const introEnd = firstMain <= 1 ? 0 : clamp(times[firstMain], 0, duration);

  let lastMain = smoothed.length - 1;
  while (lastMain > 0 && smoothed[lastMain] < outroThreshold) lastMain -= 1;
  const lastMainTime = lastMain >= 0 ? times[lastMain] : 0;
  // Si la energía se mantiene hasta el final, no hay un outro diferenciado.
  const hasOutro = duration - lastMainTime > 0.7;
  const outroStart = hasOutro ? clamp(lastMainTime + 0.15, introEnd, duration) : duration;

  const beatEnergy: number[] = [];
  if (beatPeriod && Number.isFinite(beatPeriod) && beatPeriod > 0.15) {
    const maxBeats = 512;
    let beat = beatPhase;
    let guard = 0;
    while (beat < duration && beatEnergy.length < maxBeats && guard < 2000) {
      guard += 1;
      const startIdx = Math.max(0, Math.floor(((beat - beatPeriod * 0.15) / duration) * rms.length));
      const endIdx = Math.min(rms.length, Math.max(startIdx + 1, Math.ceil(((beat + beatPeriod * 0.5) / duration) * rms.length)));
      let sum = 0;
      for (let i = startIdx; i < endIdx; i += 1) sum += rms[i];
      beatEnergy.push(sum / Math.max(1, endIdx - startIdx));
      beat += beatPeriod;
    }
    const maxBeat = Math.max(...beatEnergy, 1e-6);
    for (let i = 0; i < beatEnergy.length; i += 1) beatEnergy[i] = clamp(beatEnergy[i] / maxBeat, 0, 1);
  }
  return { introEnd, outroStart, energy, loudness, beatEnergy, rmsTimes: times, rmsSmoothed: smoothed };
}

export interface KeyEstimate {
  key: number;
  mode: KeyMode;
  confidence: number;
}

const MAJOR_PROFILE = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR_PROFILE = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];
const PITCH_NAMES = ['Do', 'Do#', 'Re', 'Re#', 'Mi', 'Fa', 'Fa#', 'Sol', 'Sol#', 'La', 'La#', 'Si'];

export function keyName(key: number | null, mode: KeyMode | null): string | null {
  if (key === null || !mode) return null;
  const normalized = mod(Math.round(key), 12);
  return `${PITCH_NAMES[normalized]} ${mode === 'major' ? 'mayor' : 'menor'}`;
}

function pearson(a: number[], b: number[]): number {
  const n = a.length;
  let ma = 0;
  let mb = 0;
  for (let i = 0; i < n; i += 1) {
    ma += a[i];
    mb += b[i];
  }
  ma /= n;
  mb /= n;
  let num = 0;
  let da = 0;
  let db = 0;
  for (let i = 0; i < n; i += 1) {
    const x = a[i] - ma;
    const y = b[i] - mb;
    num += x * y;
    da += x * x;
    db += y * y;
  }
  return da > 1e-12 && db > 1e-12 ? num / Math.sqrt(da * db) : 0;
}

/** Croma por FFT + correlación con perfiles de Krumhansl-Kessler. */
export function estimateKey(samples: Float32Array, sampleRate: number): KeyEstimate | null {
  const frameSize = 4096;
  if (samples.length < frameSize) return null;
  const maxFrames = 42;
  const span = samples.length - frameSize;
  const step = maxFrames > 1 ? Math.max(1, Math.floor(span / (maxFrames - 1))) : 1;
  const win = hannWindow(frameSize);
  const re = new Float32Array(frameSize);
  const im = new Float32Array(frameSize);
  const chroma = new Float32Array(12);
  const binHz = sampleRate / frameSize;
  const minBin = Math.max(1, Math.ceil(65 / binHz));
  const maxBin = Math.min(frameSize / 2 - 1, Math.floor(2100 / binHz));

  for (let f = 0; f < maxFrames; f += 1) {
    const start = Math.min(span, f * step);
    for (let i = 0; i < frameSize; i += 1) {
      re[i] = samples[start + i] * win[i];
      im[i] = 0;
    }
    fft(re, im);
    for (let k = minBin; k <= maxBin; k += 1) {
      const freq = k * binHz;
      const midi = Math.round(69 + 12 * Math.log2(freq / 440));
      if (midi < 36 || midi > 96) continue;
      const pitchClass = ((midi % 12) + 12) % 12;
      chroma[pitchClass] += re[k] * re[k] + im[k] * im[k];
    }
  }
  const total = chroma.reduce((sum, v) => sum + v, 0);
  if (total <= 1e-9) return null;
  const normalized = Array.from(chroma, (v) => v / total);

  let best = { key: 0, mode: 'major' as KeyMode, corr: -Infinity };
  let second = -Infinity;
  for (let root = 0; root < 12; root += 1) {
    for (const mode of ['major', 'minor'] as KeyMode[]) {
      const profile = mode === 'major' ? MAJOR_PROFILE : MINOR_PROFILE;
      const rotated = new Array<number>(12);
      for (let pc = 0; pc < 12; pc += 1) rotated[pc] = profile[((pc - root) % 12 + 12) % 12];
      const corr = pearson(normalized, rotated);
      if (corr > best.corr) {
        second = best.corr;
        best = { key: root, mode, corr };
      } else if (corr > second) {
        second = corr;
      }
    }
  }
  if (best.corr < 0.5) return null;
  const confidence = clamp((best.corr - second) / 0.12, 0, 1) * clamp((best.corr - 0.45) / 0.25, 0, 1);
  if (confidence < 0.12) return null;
  return { key: best.key, mode: best.mode, confidence };
}

export function analyzeSamples(
  samples: Float32Array,
  sampleRate: number,
  trackId: string,
  duration: number,
): TrackAnalysis {
  const safeDuration = Number.isFinite(duration) && duration > 0 ? duration : samples.length / sampleRate;
  const silence = detectSilence(samples, sampleRate, safeDuration);
  const envelope = computeOnsetEnvelope(samples, sampleRate);
  const tempo = estimateTempo(envelope.data, envelope.fps);

  let bpm: number | null = null;
  let beatPeriod: number | null = null;
  let beatPhase = 0;
  let bpmConfidence = 0;
  if (tempo && tempo.confidence >= 0.3 && Number.isFinite(tempo.bpm) && tempo.bpm >= 55 && tempo.bpm <= 210) {
    bpm = Math.round(tempo.bpm * 100) / 100;
    beatPeriod = tempo.beatPeriod;
    // El desfase de centro de ventana de la STFT se suma a la fase detectada.
    beatPhase = mod(tempo.beatPhase + envelope.frameOffset, tempo.beatPeriod);
    bpmConfidence = tempo.confidence;
  }

  const structure = estimateStructure(samples, sampleRate, safeDuration, beatPhase, beatPeriod);
  const key = estimateKey(samples, sampleRate);

  return {
    version: ANALYSIS_VERSION,
    trackId,
    duration: safeDuration,
    sampleRate,
    bpm,
    bpmConfidence,
    beatPhase,
    beatPeriod,
    introEnd: structure.introEnd,
    outroStart: structure.outroStart,
    leadingSilence: silence.leadingSilence,
    trailingSilence: silence.trailingSilence,
    energy: structure.energy,
    loudness: structure.loudness,
    key: key?.key ?? null,
    keyMode: key?.mode ?? null,
    keyConfidence: key?.confidence ?? 0,
    beatEnergy: structure.beatEnergy,
    analyzedAt: Date.now(),
  };
}

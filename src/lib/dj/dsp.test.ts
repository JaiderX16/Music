import { describe, expect, it } from 'vitest';
import { ANALYSIS_SAMPLE_RATE, analyzeSamples, computeOnsetEnvelope, estimateTempo } from './dsp';

const SR = ANALYSIS_SAMPLE_RATE;

function makeClickTrack(bpm: number, duration: number, phase = 0.1, sr = SR): Float32Array {
  const samples = new Float32Array(Math.floor(duration * sr));
  const period = 60 / bpm;
  const clickLen = Math.floor(0.06 * sr);
  for (let t = phase; t < duration - 0.1; t += period) {
    const start = Math.floor(t * sr);
    for (let i = 0; i < clickLen && start + i < samples.length; i += 1) {
      const env = Math.exp(-i / (0.012 * sr));
      samples[start + i] += 0.7 * env * Math.sin((2 * Math.PI * 110 * i) / sr);
      samples[start + i] += 0.3 * env * Math.sin((2 * Math.PI * 1400 * i) / sr);
    }
  }
  return samples;
}

function makeTone(freqs: number[], duration: number, sr = SR): Float32Array {
  const samples = new Float32Array(Math.floor(duration * sr));
  for (let i = 0; i < samples.length; i += 1) {
    const t = i / sr;
    let value = 0;
    for (const f of freqs) value += Math.sin(2 * Math.PI * f * t) / freqs.length;
    const fade = Math.min(1, i / (0.05 * sr), (samples.length - i) / (0.05 * sr));
    samples[i] = value * fade;
  }
  return samples;
}

describe('análisis de tempo', () => {
  it.each([90, 120, 128, 150])('detecta %i BPM con fase de beat', (bpm) => {
    const samples = makeClickTrack(bpm, 26, 0.1);
    const envelope = computeOnsetEnvelope(samples, SR);
    const tempo = estimateTempo(envelope.data, envelope.fps);
    expect(tempo).not.toBeNull();
    expect(Math.abs((tempo?.bpm ?? 0) - bpm)).toBeLessThan(1);
    expect(tempo?.confidence ?? 0).toBeGreaterThan(0.5);
  });

  it('estima fase de beat cercana al ataque real', () => {
    const samples = makeClickTrack(120, 24, 0.1);
    const analysis = analyzeSamples(samples, SR, 'click', 24);
    expect(analysis.beatPeriod).not.toBeNull();
    const period = analysis.beatPeriod as number;
    const phaseDelta = Math.abs(((analysis.beatPhase - 0.1) % period + period) % period);
    expect(Math.min(phaseDelta, period - phaseDelta)).toBeLessThan(0.06);
  });

  it('no confía en BPM para ruido sin pulso', () => {
    const samples = new Float32Array(SR * 20);
    let seed = 123456789;
    for (let i = 0; i < samples.length; i += 1) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      samples[i] = (seed / 0xffffffff - 0.5) * 0.5;
    }
    const analysis = analyzeSamples(samples, SR, 'noise', 20);
    expect(analysis.bpm === null || (analysis.bpmConfidence ?? 0) < 0.32).toBe(true);
  });
});

describe('estructura, silencios y tonalidad', () => {
  it('detecta silencios iniciales/finales y región principal', () => {
    const clicks = makeClickTrack(120, 10, 0.1);
    const total = 1.6 + 10 + 1.6;
    const samples = new Float32Array(Math.floor(total * SR));
    const offset = Math.floor(1.6 * SR);
    samples.set(clicks, offset);
    const analysis = analyzeSamples(samples, SR, 's', total);
    expect(analysis.leadingSilence).toBeGreaterThan(1.4);
    expect(analysis.leadingSilence).toBeLessThan(1.8);
    expect(analysis.trailingSilence).toBeGreaterThan(1.4);
    expect(analysis.trailingSilence).toBeLessThan(2.05);
    expect(analysis.introEnd).toBeGreaterThan(1.3);
    expect(analysis.introEnd).toBeLessThan(1.9);
    expect(analysis.outroStart).toBeLessThan(total - 1.1);
  });

  it('marca outroStart al final cuando la energía es uniforme', () => {
    const samples = makeClickTrack(120, 20, 0.05);
    const analysis = analyzeSamples(samples, SR, 'u', 20);
    expect(analysis.outroStart).toBeGreaterThan(19);
  });

  it('estima tonalidad en un acorde sostenido', () => {
    // La menor: A3, C4, E4, A4
    const samples = makeTone([220, 261.63, 329.63, 440], 8);
    const analysis = analyzeSamples(samples, SR, 'key', 8);
    expect(analysis.key).not.toBeNull();
    expect([0, 9]).toContain(analysis.key);
  });
});

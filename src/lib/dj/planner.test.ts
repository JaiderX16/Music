import { describe, expect, it } from 'vitest';
import { planTransition } from './planner';
import { ANALYSIS_VERSION } from './dsp';
import { DEFAULT_DJ_SETTINGS } from './types';
import type { DjSettings, TrackAnalysis } from './types';

function analysis(overrides: Partial<TrackAnalysis> = {}): TrackAnalysis {
  const bpm = overrides.bpm === undefined ? 120 : overrides.bpm;
  const beatPeriod = bpm ? 60 / bpm : null;
  return {
    version: ANALYSIS_VERSION,
    trackId: 't',
    duration: 240,
    sampleRate: 11025,
    bpm,
    bpmConfidence: 0.9,
    beatPhase: 0.1,
    beatPeriod,
    introEnd: 0,
    outroStart: 225,
    leadingSilence: 0,
    trailingSilence: 0,
    energy: 0.6,
    loudness: 0.2,
    key: 0,
    keyMode: 'major',
    keyConfidence: 0.6,
    beatEnergy: [],
    analyzedAt: Date.now(),
    ...overrides,
  };
}

const settings: DjSettings = { ...DEFAULT_DJ_SETTINGS, enabled: true, duration: 8, mode: 'adaptive', intensity: 0.6, bpmSync: true };

function planBase(over: Partial<Parameters<typeof planTransition>[0]> = {}) {
  return planTransition({
    outgoing: analysis({ trackId: 'a' }),
    incoming: analysis({ trackId: 'b', bpm: 124, beatPeriod: 60 / 124 }),
    outgoingDuration: 240,
    incomingDuration: 240,
    currentPosition: 10,
    settings,
    ...over,
  });
}

describe('planificador de transiciones', () => {
  it('usa beatmatch + EQ con BPM compatibles y ajusta tempo dentro de ±8 %', () => {
    const plan = planBase();
    expect(plan.kind).toBe('beatmatched-eq');
    expect(plan.beatSync).toBe(true);
    expect(plan.incomingRate).toBeCloseTo(120 / 124, 4);
    expect(plan.incomingRate).toBeGreaterThanOrEqual(0.92);
    expect(plan.incomingRate).toBeLessThanOrEqual(1.08);
    expect(plan.eq).toBe(true);
    expect(plan.duration).toBeGreaterThan(2);
    // el fundido termina antes del final de la pista saliente
    expect(plan.startAt + plan.duration).toBeLessThanOrEqual(240);
  });

  it('no fuerza tempo si los BPM son incompatibles', () => {
    const plan = planBase({
      outgoing: analysis({ bpm: 90, beatPeriod: 60 / 90, beatPhase: 0 }),
      incoming: analysis({ bpm: 150, beatPeriod: 60 / 150, beatPhase: 0 }),
    });
    expect(plan.beatSync).toBe(false);
    expect(plan.incomingRate).toBe(1);
    expect(['eq-crossfade', 'crossfade']).toContain(plan.kind);

    const far = planBase({
      outgoing: analysis({ bpm: 100, beatPeriod: 60 / 100, beatPhase: 0 }),
      incoming: analysis({ bpm: 128, beatPeriod: 60 / 128, beatPhase: 0 }),
    });
    expect(far.beatSync).toBe(false);
    expect(far.incomingRate).toBe(1);
  });

  it('reconoce relación mitad/doble sin cambiar la velocidad', () => {
    const plan = planBase({
      outgoing: analysis({ bpm: 75, beatPeriod: 60 / 75, beatPhase: 0 }),
      incoming: analysis({ bpm: 150, beatPeriod: 60 / 150, beatPhase: 0 }),
    });
    expect(plan.beatSync).toBe(true);
    expect(plan.incomingRate).toBeCloseTo(1, 3);
  });

  it('respeta la sincronización BPM desactivada', () => {
    const plan = planBase({ settings: { ...settings, bpmSync: false } });
    expect(plan.beatSync).toBe(false);
    expect(plan.incomingRate).toBe(1);
  });

  it('cae a crossfade seguro sin análisis', () => {
    const plan = planBase({ outgoing: null, incoming: null });
    expect(plan.kind).toBe('crossfade');
    expect(plan.beatSync).toBe(false);
    expect(plan.eq).toBe(false);
    expect(plan.duration).toBeGreaterThan(0);
    expect(plan.startAt).toBeGreaterThan(0);
    expect(Number.isFinite(plan.duration)).toBe(true);
    expect(plan.curves.outgoingBass.every((v) => v === 0)).toBe(true);
    expect(plan.curves.outgoingFilter.every((v) => v === 20000)).toBe(true);
    expect(plan.curves.incomingFilter.every((v) => v === 20000)).toBe(true);
  });

  it('acorta el fundido si falta tiempo al final', () => {
    const plan = planBase({ currentPosition: 236.5 });
    expect(plan.startAt).toBeGreaterThanOrEqual(236.5);
    expect(plan.startAt + plan.duration).toBeLessThanOrEqual(240.01);
    expect(plan.duration).toBeGreaterThan(0);
  });

  it('hace corte directo cuando ya no hay margen', () => {
    const plan = planBase({ currentPosition: 239.9 });
    expect(plan.kind).toBe('cut');
    expect(plan.duration).toBeLessThanOrEqual(0.3);
    expect(plan.startAt + plan.duration).toBeLessThanOrEqual(240);
  });

  it('salta silencio inicial de la entrante y entra al 25 %', () => {
    const plan = planBase({
      incoming: analysis({ bpm: 124, beatPeriod: 60 / 124, beatPhase: 0.05, leadingSilence: 1.7 }),
    });
    expect(plan.incomingStart).toBeGreaterThanOrEqual(1.7);
    expect(plan.incomingStart).toBeGreaterThanOrEqual(59.5);
    expect(plan.incomingStart).toBeLessThan(63);
  });

  it('inicia el cruce al 75 % de la saliente con la entrante al 25 %', () => {
    const plan = planBase({ currentPosition: 10 });
    expect(plan.startAt).toBeGreaterThanOrEqual(174);
    expect(plan.startAt).toBeLessThanOrEqual(181);
    expect(plan.startAt + plan.duration).toBeLessThanOrEqual(240);
    // El fundido solapa ambos temas con margen de sobra antes del final.
    expect(240 - (plan.startAt + plan.duration)).toBeGreaterThan(40);
    expect(plan.reason).toContain('cruce');
  });

  it('elige dinámicamente el mejor momento por energía dentro de la ventana', () => {
    const outEnergy = new Array<number>(480).fill(0.15);
    for (let i = 320; i < 344; i += 1) outEnergy[i] = 0.95;
    const inEnergy = new Array<number>(480).fill(0.15);
    for (let i = 120; i < 136; i += 1) inEnergy[i] = 0.95;
    const plan = planBase({
      outgoing: analysis({ beatEnergy: outEnergy }),
      incoming: analysis({ trackId: 'b', beatEnergy: inEnergy }),
    });
    // Pico de energía saliente en 160–171,5 s (no en el ancla fija 176 s) y entrada en 60 s.
    expect(plan.startAt).toBeGreaterThan(161);
    expect(plan.startAt).toBeLessThan(168);
    expect(plan.incomingStart).toBeGreaterThan(58);
    expect(plan.incomingStart).toBeLessThan(62);
    expect(plan.phraseAligned).toBe(true);
    expect(plan.kind).toBe('beatmatched-eq');
    expect(plan.startAt + plan.duration).toBeLessThanOrEqual(240);
  });

  it('respeta un outro anterior al 75 % sin retrasar la mezcla', () => {
    const outgoing = analysis({ outroStart: 150, duration: 240 });
    const plan = planBase({ outgoing, outgoingDuration: 240, currentPosition: 100 });
    expect(plan.startAt).toBeGreaterThanOrEqual(145);
    expect(plan.startAt).toBeLessThanOrEqual(151);
    expect(plan.startAt + plan.duration).toBeLessThanOrEqual(240);
  });

  it('alinea el inicio a la cuadrícula de frase cuando hay beatSync', () => {
    const outgoing = analysis({ beatPhase: 0.2, bpm: 120, beatPeriod: 0.5 });
    const incoming = analysis({ trackId: 'b', bpm: 120, beatPeriod: 0.5, beatPhase: 0.2 });
    const plan = planBase({ outgoing, incoming });
    expect(plan.beatSync).toBe(true);
    const grid = 0.5 * 4;
    const phase = (((plan.startAt - 0.2) % grid) + grid) % grid;
    expect(Math.min(phase, grid - phase)).toBeLessThan(0.02);
  });

  it('curvas de ganancia con potencia constante y extremos correctos', () => {
    const plan = planBase();
    const { outgoingGain, incomingGain } = plan.curves;
    expect(outgoingGain[0]).toBeCloseTo(1, 5);
    expect(outgoingGain[outgoingGain.length - 1]).toBeCloseTo(0, 5);
    expect(incomingGain[0]).toBeCloseTo(0, 5);
    expect(incomingGain[incomingGain.length - 1]).toBeCloseTo(1, 5);
    for (let i = 0; i < outgoingGain.length; i += 1) {
      expect(outgoingGain[i] * outgoingGain[i] + incomingGain[i] * incomingGain[i]).toBeCloseTo(1, 4);
    }
    // Intercambio de graves: la entrante empieza atenuada y la saliente termina atenuada
    expect(plan.curves.incomingBass[0]).toBeLessThan(-5);
    expect(plan.curves.incomingBass[plan.curves.incomingBass.length - 1]).toBeCloseTo(0, 5);
    expect(plan.curves.outgoingBass[0]).toBeCloseTo(0, 5);
    expect(plan.curves.outgoingBass[plan.curves.outgoingBass.length - 1]).toBeLessThan(-5);
    // Barrido de filtro: la saliente se cierra y la entrante se abre hasta 20 kHz.
    expect(plan.curves.outgoingFilter[0]).toBeCloseTo(20000, 0);
    expect(plan.curves.outgoingFilter[plan.curves.outgoingFilter.length - 1]).toBeLessThan(5000);
    expect(plan.curves.incomingFilter[0]).toBeLessThan(10000);
    expect(plan.curves.incomingFilter[plan.curves.incomingFilter.length - 1]).toBeCloseTo(20000, 0);
  });

  it('la intensidad controla la profundidad de ecualización', () => {
    const soft = planBase({ settings: { ...settings, intensity: 0.2 } });
    const hard = planBase({ settings: { ...settings, intensity: 1 } });
    expect(Math.abs(hard.curves.incomingBass[0])).toBeGreaterThan(Math.abs(soft.curves.incomingBass[0]));
    expect(soft.curves.incomingBass[0]).toBeGreaterThan(-6);
  });

  it('modo fijo usa la duración pedida (limitada por la pista)', () => {
    const plan = planBase({ settings: { ...settings, mode: 'auto', duration: 6 } });
    expect(Math.abs(plan.duration - 6)).toBeLessThan(0.6);
  });

  it('cuantiza la duración a compases completos con beatSync', () => {
    const plan = planBase({ settings: { ...settings, mode: 'adaptive', duration: 10 } });
    const bar = 0.5 * 4;
    const bars = plan.duration / bar;
    expect(Math.abs(bars - Math.round(bars))).toBeLessThan(0.02);
    expect(plan.duration).toBeGreaterThan(8);
    expect(plan.duration).toBeLessThan(13);
  });

  it('maneja pistas muy cortas sin valores inválidos', () => {
    const plan = planTransition({
      outgoing: null,
      incoming: null,
      outgoingDuration: 1.5,
      incomingDuration: 1.5,
      currentPosition: 0,
      settings,
    });
    expect(plan.duration).toBeGreaterThan(0);
    expect(plan.startAt).toBeGreaterThanOrEqual(0);
    expect(plan.startAt + plan.duration).toBeLessThanOrEqual(1.5);
    expect(plan.curves.outgoingGain.every((v) => Number.isFinite(v))).toBe(true);
    for (const key of Object.keys(plan.curves) as (keyof typeof plan.curves)[]) {
      const arr = plan.curves[key];
      if (Array.isArray(arr)) expect(arr.every((v) => Number.isFinite(v))).toBe(true);
    }
  });
});

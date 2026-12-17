import type { DjSettings, TrackAnalysis, TransitionCurves, TransitionKind, TransitionPlan } from './types';

export const CURVE_POINTS = 65;

export interface TransitionInput {
  outgoing: TrackAnalysis | null;
  incoming: TrackAnalysis | null;
  outgoingDuration: number;
  incomingDuration: number;
  currentPosition: number;
  settings: DjSettings;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function mod(value: number, period: number): number {
  if (!Number.isFinite(period) || period <= 0) return 0;
  return ((value % period) + period) % period;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / Math.max(1e-9, edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function isUsableAnalysis(
  analysis: TrackAnalysis | null,
  duration: number,
): analysis is TrackAnalysis {
  if (!analysis) return false;
  if (!Number.isFinite(analysis.duration) || analysis.duration <= 0.5) return false;
  if (Number.isFinite(duration) && duration > 0 && Math.abs(analysis.duration - duration) > 2.5) return false;
  return true;
}

function hasBeatGrid(analysis: TrackAnalysis | null): analysis is TrackAnalysis {
  return Boolean(
    analysis &&
      analysis.bpm !== null &&
      analysis.beatPeriod !== null &&
      Number.isFinite(analysis.beatPeriod) &&
      analysis.beatPeriod > 0.15 &&
      Number.isFinite(analysis.beatPhase) &&
      analysis.bpmConfidence >= 0.3,
  );
}

export function areKeysCompatible(outgoing: TrackAnalysis, incoming: TrackAnalysis): boolean | null {
  if (outgoing.key === null || incoming.key === null || !outgoing.keyMode || !incoming.keyMode) return null;
  if (outgoing.keyConfidence < 0.25 || incoming.keyConfidence < 0.25) return null;
  const rootDiff = mod(incoming.key - outgoing.key, 12);
  const relative = outgoing.keyMode !== incoming.keyMode && (rootDiff === 3 || rootDiff === 9);
  const fifthA = mod(outgoing.key * 7, 12);
  const fifthB = mod(incoming.key * 7, 12);
  const fifthDist = Math.min(mod(fifthA - fifthB, 12), mod(fifthB - fifthA, 12));
  return relative || fifthDist <= 1;
}

function buildCurves(
  eq: boolean,
  intensity: number,
  points = CURVE_POINTS,
): TransitionCurves {
  const outgoingGain: number[] = [];
  const incomingGain: number[] = [];
  const outgoingBass: number[] = [];
  const incomingBass: number[] = [];
  const outgoingMid: number[] = [];
  const incomingMid: number[] = [];
  const outgoingTreble: number[] = [];
  const incomingTreble: number[] = [];
  const amount = clamp(intensity, 0, 1);
  const bassDepth = 24 * amount;
  const midDepth = 5 * amount;
  const trebleDepth = 7 * amount;

  for (let i = 0; i < points; i += 1) {
    const x = i / (points - 1);
    // Curva de potencia constante: cos² + sin² = 1 evita huecos y picos de volumen.
    outgoingGain.push(Math.cos((x * Math.PI) / 2));
    incomingGain.push(Math.sin((x * Math.PI) / 2));
    if (!eq) {
      outgoingBass.push(0);
      incomingBass.push(0);
      outgoingMid.push(0);
      incomingMid.push(0);
      outgoingTreble.push(0);
      incomingTreble.push(0);
      continue;
    }
    // Intercambio de graves: la saliente suelta el bajo antes de que entre la entrante.
    outgoingBass.push(-bassDepth * smoothstep(0.1, 0.58, x));
    incomingBass.push(-bassDepth * (1 - smoothstep(0.4, 0.9, x)));
    outgoingMid.push(-midDepth * 0.35 * smoothstep(0.35, 0.95, x));
    incomingMid.push(-midDepth * (1 - smoothstep(0.12, 0.55, x)));
    outgoingTreble.push(-trebleDepth * 0.45 * smoothstep(0.45, 1, x));
    incomingTreble.push(-trebleDepth * (1 - smoothstep(0.08, 0.45, x)));
  }
  return {
    points,
    outgoingGain,
    incomingGain,
    outgoingBass,
    incomingBass,
    outgoingMid,
    incomingMid,
    outgoingTreble,
    incomingTreble,
  };
}

function kindLabel(kind: TransitionKind): string {
  switch (kind) {
    case 'beatmatched-eq':
      return 'Beatmatch + EQ';
    case 'beatmatched':
      return 'Beatmatch';
    case 'eq-crossfade':
      return 'Crossfade con EQ';
    case 'crossfade':
      return 'Crossfade inteligente';
    case 'quick-fade':
      return 'Fundido rápido';
    default:
      return 'Corte';
  }
}

export function describeTransition(plan: TransitionPlan): string {
  const label = kindLabel(plan.kind);
  const bpmInfo = plan.beatSync && plan.outgoingBpm !== null
    ? ` · ${Math.round(plan.outgoingBpm)} BPM`
    : '';
  return `${label}${bpmInfo} · ${plan.duration.toFixed(1)} s`;
}

export function planTransition(input: TransitionInput): TransitionPlan {
  const { currentPosition, settings } = input;
  const outDuration = Number.isFinite(input.outgoingDuration) && input.outgoingDuration > 0 ? input.outgoingDuration : 0;
  const inDuration = Number.isFinite(input.incomingDuration) && input.incomingDuration > 0 ? input.incomingDuration : 0;
  const safePosition = clamp(Number.isFinite(currentPosition) ? currentPosition : 0, 0, Math.max(0, outDuration));
  const intensity = clamp(Number.isFinite(settings.intensity) ? settings.intensity : 0.6, 0, 1);
  const baseDuration = clamp(Number.isFinite(settings.duration) ? settings.duration : 8, 2, 30);

  const outA = isUsableAnalysis(input.outgoing, outDuration) ? input.outgoing : null;
  const inA = isUsableAnalysis(input.incoming, inDuration) ? input.incoming : null;
  const outBeat = hasBeatGrid(outA);
  const inBeat = hasBeatGrid(inA);

  // --- Compatibilidad de tempo: solo se ajusta dentro de ±8 % (con relación mitad/doble). ---
  let beatSync = false;
  let incomingRate = 1;
  let outPeriod = outBeat ? (outA.beatPeriod as number) : null;
  let inPeriod = inBeat ? (inA.beatPeriod as number) : null;
  if (settings.bpmSync && outBeat && inBeat && outPeriod && inPeriod) {
    let rate = inPeriod / outPeriod;
    let guard = 0;
    while (rate < 0.75 && guard < 4) {
      rate *= 2;
      guard += 1;
    }
    while (rate > 1.35 && guard < 8) {
      rate /= 2;
      guard += 1;
    }
    if (rate >= 0.92 && rate <= 1.08) {
      beatSync = true;
      incomingRate = rate;
    }
  }

  // --- Punto de entrada de la pista entrante: tras silencio inicial, alineado a frase. ---
  const leading = inA && inA.leadingSilence > 0.05 ? inA.leadingSilence : 0;
  let incomingStart = leading;
  if (beatSync && inBeat && inPeriod) {
    const inPhase = inA.beatPhase;
    const phrase = inPeriod * 4;
    const k = Math.max(0, Math.ceil((leading + 0.05 - inPhase) / phrase));
    const candidate = inPhase + k * phrase;
    if (candidate < inDuration - 1) incomingStart = candidate;
  }
  if (!Number.isFinite(incomingStart) || incomingStart < 0) incomingStart = 0;

  // --- Duración adaptativa ---
  let duration = baseDuration;
  const keysCompat = outA && inA ? areKeysCompatible(outA, inA) : null;
  let adaptiveReason = '';
  if (settings.mode === 'adaptive') {
    let factor = 1;
    if (beatSync) factor *= 1.1;
    else factor *= 0.85;
    if (outA && inA) {
      const energyDiff = Math.abs(outA.energy - inA.energy);
      factor *= 1 - 0.22 * clamp(energyDiff * 2, 0, 1);
      if (inA.energy > outA.energy + 0.15) factor *= 0.88;
      if (keysCompat === true) factor *= 1.08;
      if (keysCompat === false) factor *= 0.82;
    }
    // Mayor intensidad acorta ligeramente la mezcla para reducir solapamiento armónico.
    factor *= 1 - 0.12 * intensity;
    duration = clamp(baseDuration * clamp(factor, 0.55, 1.35), 2, 30);
    adaptiveReason = ' · adaptativa';
  }

  const minStart = Math.min(outDuration, safePosition + 0.9);
  const availableOut = Math.max(0.05, outDuration - 0.15 - safePosition);
  const availableIn = Math.max(0.05, inDuration - incomingStart - 0.05);
  duration = Math.min(duration, availableOut, availableIn);

  if (duration < 0.8) {
    const cutDuration = Math.max(0.05, Math.min(0.3, outDuration - Math.min(outDuration, safePosition + 0.02) - 0.01));
    const startAt = clamp(safePosition, 0, Math.max(0, outDuration - cutDuration));
    const curves = buildCurves(false, intensity);
    return {
      kind: 'cut',
      duration: cutDuration,
      startAt,
      incomingStart,
      outgoingRate: 1,
      incomingRate: 1,
      beatSync: false,
      phraseAligned: false,
      eq: false,
      outgoingBpm: outA?.bpm ?? null,
      incomingBpm: inA?.bpm ?? null,
      alignedBpm: null,
      curves,
      reason: `Queda poco tiempo útil (${Math.max(0, availableOut).toFixed(1)} s): cambio directo`,
    };
  }

  // --- Momento de inicio: respeta outro y fin de pista ---
  let startAt: number;
  const hasOutro = Boolean(outA && outA.outroStart > 0.5 && outA.outroStart < outDuration - 0.8);
  if (hasOutro && outA) {
    const outroLength = outDuration - outA.outroStart;
    if (outroLength >= duration) {
      startAt = outDuration - duration;
    } else {
      // Outro corto: se protege la sección principal y se acorta el fundido.
      startAt = Math.max(outDuration - duration, outA.outroStart - Math.min(1.5, duration * 0.2));
      duration = Math.min(duration, outDuration - startAt);
    }
  } else {
    startAt = outDuration - duration;
  }
  startAt = Math.max(0, startAt);
  if (startAt < minStart) {
    startAt = minStart;
    duration = Math.min(duration, Math.max(0.05, outDuration - startAt - 0.05));
  }

  // --- Alineación a frase (compases de 4 beats; frases de 8 beats) ---
  let phraseAligned = false;
  if (beatSync && outBeat && outPeriod) {
    const outPhase = outA.beatPhase;
    const bar = outPeriod * 4;
    const phrase = outPeriod * 8;
    const floorBound = hasOutro && outA ? Math.max(minStart, outA.outroStart - outPeriod * 4) : minStart;
    const tryGrid = (grid: number): number | null => {
      const snapped = outPhase + Math.floor((startAt - outPhase + 1e-6) / grid) * grid;
      if (snapped < minStart || snapped < floorBound) return null;
      if (snapped + 1.2 > outDuration) return null;
      return Math.max(0, snapped);
    };
    const snapped = tryGrid(phrase) ?? tryGrid(bar);
    if (snapped !== null) {
      startAt = snapped;
      duration = Math.min(duration, outDuration - startAt - 0.1, inDuration - incomingStart - 0.05);
      phraseAligned = true;
    }
  }

  duration = clamp(duration, 0.05, Math.max(0.05, Math.min(outDuration - startAt - 0.05, inDuration - incomingStart - 0.05)));
  if (duration < 1.4) {
    beatSync = false;
    incomingRate = 1;
  }
  if (!Number.isFinite(duration) || duration <= 0) {
    const curves = buildCurves(false, intensity);
    return {
      kind: 'cut',
      duration: 0.05,
      startAt: clamp(safePosition, 0, Math.max(0, outDuration - 0.06)),
      incomingStart,
      outgoingRate: 1,
      incomingRate: 1,
      beatSync: false,
      phraseAligned: false,
      eq: false,
      outgoingBpm: outA?.bpm ?? null,
      incomingBpm: inA?.bpm ?? null,
      alignedBpm: null,
      curves,
      reason: 'Sin margen para mezcla: cambio directo',
    };
  }

  const eq = Boolean(outA && inA) && intensity > 0.02;
  let kind: TransitionKind;
  if (duration < 0.6) kind = 'cut';
  else if (duration < 2.2) kind = 'quick-fade';
  else if (beatSync && eq) kind = 'beatmatched-eq';
  else if (beatSync) kind = 'beatmatched';
  else if (eq) kind = 'eq-crossfade';
  else kind = 'crossfade';

  const curves = buildCurves(kind === 'cut' || kind === 'quick-fade' ? false : eq, intensity);
  const outBpm = outA?.bpm ?? null;
  const inBpm = inA?.bpm ?? null;
  const alignedBpm = beatSync ? (outA?.bpm ?? null) : null;

  let reason = kindLabel(kind);
  if (beatSync && outA && inA) {
    reason += ` · ${outA.bpm?.toFixed(0)}→${inA.bpm?.toFixed(0)} BPM (×${incomingRate.toFixed(3)})`;
    if (phraseAligned) reason += ' · frase alineada';
  } else if (outA && inA) {
    reason += inA.bpm === null || outA.bpm === null
      ? ' · BPM no fiable'
      : ' · BPM incompatibles, sin forzar tempo';
  } else {
    reason += ' · análisis insuficiente, fundido seguro';
  }
  if (hasOutro) reason += ' · outro respetado';
  reason += adaptiveReason;

  return {
    kind,
    duration,
    startAt,
    incomingStart,
    outgoingRate: 1,
    incomingRate,
    beatSync,
    phraseAligned,
    eq: eq && kind !== 'quick-fade' && kind !== 'cut',
    outgoingBpm: outBpm,
    incomingBpm: inBpm,
    alignedBpm,
    curves,
    reason,
  };
}

export type DjMode = 'auto' | 'adaptive';

export interface DjSettings {
  enabled: boolean;
  /** Duración base de la transición en segundos. */
  duration: number;
  mode: DjMode;
  /** Intensidad de mezcla 0..1 (profundidad de ecualización y adaptación). */
  intensity: number;
  /** Permite ajustar el tempo de la pista entrante para igualar BPM. */
  bpmSync: boolean;
}

export const DEFAULT_DJ_SETTINGS: DjSettings = {
  enabled: false,
  duration: 10,
  mode: 'adaptive',
  intensity: 0.6,
  bpmSync: true,
};

export type KeyMode = 'major' | 'minor';

export interface TrackAnalysis {
  version: number;
  trackId: string;
  duration: number;
  sampleRate: number;
  bpm: number | null;
  /** Confianza del detector de tempo 0..1. */
  bpmConfidence: number;
  /** Instante del primer beat (segundos) dentro del periodo. */
  beatPhase: number;
  /** Periodo entre beats en segundos. */
  beatPeriod: number | null;
  /** Fin estimado de la introducción (inicio de contenido principal). */
  introEnd: number;
  /** Inicio estimado del outro (última sección con energía). */
  outroStart: number;
  /** Silencio inicial estimado en segundos. */
  leadingSilence: number;
  /** Silencio final estimado en segundos. */
  trailingSilence: number;
  /** Energía media normalizada 0..1. */
  energy: number;
  /** RMS lineal medio (0..~1). */
  loudness: number;
  /** Tonalidad estimada: clase de altura 0..11 (0 = Do). */
  key: number | null;
  keyMode: KeyMode | null;
  keyConfidence: number;
  /** Energía RMS por beat normalizada (para estructura). */
  beatEnergy: number[];
  analyzedAt: number;
}

export type TransitionKind =
  | 'beatmatched-eq'
  | 'beatmatched'
  | 'eq-crossfade'
  | 'crossfade'
  | 'quick-fade'
  | 'cut';

export interface TransitionCurves {
  points: number;
  outgoingGain: number[];
  incomingGain: number[];
  /** Ganancias en dB de filtros (lowshelf, peaking, highshelf). */
  outgoingBass: number[];
  incomingBass: number[];
  outgoingMid: number[];
  incomingMid: number[];
  outgoingTreble: number[];
  incomingTreble: number[];
  /** Frecuencia de corte (Hz) del pasa-bajos por deck. */
  outgoingFilter: number[];
  incomingFilter: number[];
}

export interface TransitionPlan {
  kind: TransitionKind;
  /** Segundos de superposición. */
  duration: number;
  /** Tiempo absoluto de la pista saliente donde comienza el fundido. */
  startAt: number;
  /** Posición inicial (segundos) en la pista entrante. */
  incomingStart: number;
  outgoingRate: number;
  incomingRate: number;
  beatSync: boolean;
  phraseAligned: boolean;
  eq: boolean;
  outgoingBpm: number | null;
  incomingBpm: number | null;
  alignedBpm: number | null;
  curves: TransitionCurves;
  /** Explicación técnica breve de la decisión. */
  reason: string;
}

export interface BeatSyncSpec {
  outgoingPhase: number;
  outgoingPeriod: number;
  incomingPhase: number;
  incomingPeriod: number;
}

export interface MixUiInfo {
  phase: 'arming' | 'mixing';
  progress: number;
  outgoingTrackId: string;
  incomingTrackId: string;
  incomingIndex: number;
  plan: TransitionPlan;
}

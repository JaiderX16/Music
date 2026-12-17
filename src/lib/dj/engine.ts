import type { BeatSyncSpec, TransitionPlan } from './types';

export type DeckId = 'A' | 'B';

export interface MixCompleteInfo {
  outgoing: DeckId;
  incoming: DeckId;
  plan: TransitionPlan;
}

export interface EngineCallbacks {
  onDeckEnded: (deck: DeckId) => void;
  onDeckError: (deck: DeckId, message: string) => void;
  onMixUpdate: (progress: number | null, phase: 'arming' | 'mixing' | null) => void;
  onMixComplete: (info: MixCompleteInfo) => void;
}

interface Deck {
  id: DeckId;
  el: HTMLAudioElement;
  source: MediaElementAudioSourceNode | null;
  bass: BiquadFilterNode | null;
  mid: BiquadFilterNode | null;
  treble: BiquadFilterNode | null;
  filter: BiquadFilterNode | null;
  gain: GainNode | null;
  trackId: string | null;
  ready: boolean;
  duration: number;
  loadToken: number;
  wantedPlaying: boolean;
  rateTimer: number | null;
}

interface ActiveMix {
  plan: TransitionPlan;
  outgoing: DeckId;
  incoming: DeckId;
  ctxStart: number;
  ctxEnd: number;
  sync: BeatSyncSpec | null;
  aligned: boolean;
  targetB: number;
  alignOutT: number;
  silentSeeks: number;
  rafId: number | null;
  finishTimer: number | null;
  lastUiUpdate: number;
  phase: 'arming' | 'mixing';
  progress: number;
}

interface ArmingState {
  plan: TransitionPlan;
  sync: BeatSyncSpec | null;
  token: number;
  timer: number;
}

const PRE_ROLL = 0.5;
const RATE_RESTORE_MS = 1200;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function mod(value: number, period: number): number {
  if (!Number.isFinite(period) || period <= 0) return 0;
  return ((value % period) + period) % period;
}

function otherDeck(deck: DeckId): DeckId {
  return deck === 'A' ? 'B' : 'A';
}

function setPreservesPitch(el: HTMLAudioElement): void {
  const media = el as HTMLAudioElement & { preservesPitch?: boolean; webkitPreservesPitch?: boolean };
  media.preservesPitch = true;
  media.webkitPreservesPitch = true;
}

function errorMessage(el: HTMLAudioElement): string {
  const code = el.error?.code;
  if (code === 3) return 'El archivo de audio no se pudo decodificar.';
  if (code === 4) return 'Este formato de audio no es compatible.';
  return 'No se pudo cargar el archivo de audio.';
}

/**
 * Motor de audio de doble deck con Web Audio API.
 * Cada deck: <audio> -> source -> lowshelf -> peaking -> highshelf -> gain -> master -> limitador -> salida.
 * No depende de React ni de la interfaz.
 */
export class DjAudioEngine {
  private decks: Record<DeckId, Deck>;
  private activeDeck: DeckId = 'A';
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private limiter: DynamicsCompressorNode | null = null;
  private volume = 1;
  private muted = false;
  private userPaused = false;
  private mix: ActiveMix | null = null;
  private arming: ArmingState | null = null;
  private armToken = 0;
  private mixToken = 0;
  private callbacks: EngineCallbacks;

  constructor(callbacks: EngineCallbacks) {
    this.callbacks = callbacks;
    this.decks = {
      A: this.createDeck('A'),
      B: this.createDeck('B'),
    };
  }

  private createDeck(id: DeckId): Deck {
    const el = new Audio();
    el.preload = 'auto';
    setPreservesPitch(el);
    const deck: Deck = {
      id,
      el,
      source: null,
      bass: null,
      mid: null,
      treble: null,
      filter: null,
      gain: null,
      trackId: null,
      ready: false,
      duration: 0,
      loadToken: 0,
      wantedPlaying: false,
      rateTimer: null,
    };
    el.addEventListener('ended', () => this.handleEnded(id));
    el.addEventListener('error', () => {
      if (deck.ready && deck.trackId && !deck.el.paused) {
        this.callbacks.onDeckError(id, errorMessage(el));
      }
    });
    return deck;
  }

  private ensureGraph(): void {
    if (this.ctx) return;
    const Ctor = window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    let ctx: AudioContext;
    try {
      ctx = new Ctor({ latencyHint: 'interactive' });
    } catch {
      ctx = new Ctor();
    }
    this.ctx = ctx;
    const master = ctx.createGain();
    master.gain.value = this.muted ? 0 : this.volume;
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -2;
    limiter.knee.value = 0;
    limiter.ratio.value = 20;
    limiter.attack.value = 0.002;
    limiter.release.value = 0.12;
    master.connect(limiter);
    limiter.connect(ctx.destination);
    this.master = master;
    this.limiter = limiter;

    for (const deck of Object.values(this.decks)) {
      const source = ctx.createMediaElementSource(deck.el);
      const bass = ctx.createBiquadFilter();
      bass.type = 'lowshelf';
      bass.frequency.value = 140;
      bass.gain.value = 0;
      const mid = ctx.createBiquadFilter();
      mid.type = 'peaking';
      mid.frequency.value = 900;
      mid.Q.value = 0.8;
      mid.gain.value = 0;
      const treble = ctx.createBiquadFilter();
      treble.type = 'highshelf';
      treble.frequency.value = 5500;
      treble.gain.value = 0;
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 20000;
      filter.Q.value = 0.7;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      source.connect(bass);
      bass.connect(mid);
      mid.connect(treble);
      treble.connect(filter);
      filter.connect(gain);
      gain.connect(master);
      deck.source = source;
      deck.bass = bass;
      deck.mid = mid;
      deck.treble = treble;
      deck.filter = filter;
      deck.gain = gain;
    }
  }

  private applyMaster(): void {
    if (!this.ctx || !this.master) return;
    const target = this.muted ? 0 : this.volume;
    const now = this.ctx.currentTime;
    this.master.gain.cancelScheduledValues(now);
    this.master.gain.setTargetAtTime(target, now, 0.012);
  }

  /** Debe llamarse desde un gesto del usuario (click/tap). */
  unlock(): Promise<void> {
    this.ensureGraph();
    if (!this.ctx) return Promise.resolve();
    if (this.ctx.state !== 'running') {
      return this.ctx.resume().then(() => undefined).catch(() => undefined);
    }
    return Promise.resolve();
  }

  getContextState(): AudioContextState | 'none' {
    return this.ctx ? this.ctx.state : 'none';
  }

  getActiveDeck(): DeckId {
    return this.activeDeck;
  }

  getIdleDeck(): DeckId {
    return otherDeck(this.activeDeck);
  }

  isUserPaused(): boolean {
    return this.userPaused;
  }

  isMixing(): boolean {
    return this.mix !== null || this.arming !== null;
  }

  getDeckTrackId(deckId: DeckId): string | null {
    return this.decks[deckId].trackId;
  }

  isDeckReady(deckId: DeckId): boolean {
    return this.decks[deckId].ready;
  }

  getTime(deckId: DeckId): number {
    const t = this.decks[deckId].el.currentTime;
    return Number.isFinite(t) ? t : 0;
  }

  getActiveTime(): number {
    return this.getTime(this.activeDeck);
  }

  getDuration(deckId: DeckId): number {
    const d = this.decks[deckId].el.duration;
    if (Number.isFinite(d) && d > 0) return d;
    return this.decks[deckId].duration || 0;
  }

  getActiveDuration(): number {
    return this.getDuration(this.activeDeck);
  }

  load(deckId: DeckId, trackId: string, src: string): Promise<number> {
    const deck = this.decks[deckId];
    this.clearRateRestore(deck);
    deck.loadToken += 1;
    const token = deck.loadToken;
    deck.trackId = trackId;
    deck.ready = false;
    deck.duration = 0;
    deck.wantedPlaying = false;
    const el = deck.el;
    el.pause();
    el.src = src;
    el.preload = 'auto';
    el.load();
    if (this.ctx) {
      const now = this.ctx.currentTime;
      this.jumpParam(deck.gain?.gain, 0, now);
      this.jumpParam(deck.bass?.gain, 0, now);
      this.jumpParam(deck.mid?.gain, 0, now);
      this.jumpParam(deck.treble?.gain, 0, now);
      this.jumpParam(deck.filter?.frequency, 20000, now);
    }
    return new Promise<number>((resolve, reject) => {
      let settled = false;
      const cleanup = () => {
        el.removeEventListener('loadedmetadata', onLoaded);
        el.removeEventListener('error', onError);
        window.clearTimeout(timer);
      };
      const onLoaded = () => {
        if (settled) return;
        settled = true;
        cleanup();
        if (token !== deck.loadToken) {
          resolve(-1);
          return;
        }
        deck.ready = true;
        deck.duration = Number.isFinite(el.duration) ? el.duration : 0;
        resolve(deck.duration);
      };
      const onError = () => {
        if (settled) return;
        settled = true;
        cleanup();
        if (token !== deck.loadToken) {
          resolve(-1);
          return;
        }
        deck.ready = false;
        reject(new Error(errorMessage(el)));
      };
      const timer = window.setTimeout(() => {
        if (settled) return;
        settled = true;
        cleanup();
        if (token !== deck.loadToken) {
          resolve(-1);
          return;
        }
        deck.ready = false;
        reject(new Error('La carga del audio tardó demasiado.'));
      }, 30000);
      el.addEventListener('loadedmetadata', onLoaded);
      el.addEventListener('error', onError);
    });
  }

  unload(deckId: DeckId): void {
    const deck = this.decks[deckId];
    this.clearRateRestore(deck);
    deck.loadToken += 1;
    deck.el.pause();
    deck.trackId = null;
    deck.ready = false;
    deck.duration = 0;
    deck.wantedPlaying = false;
    deck.el.removeAttribute('src');
    deck.el.load();
    deck.el.playbackRate = 1;
    if (this.ctx) {
      const now = this.ctx.currentTime;
      this.jumpParam(deck.gain?.gain, 0, now);
      this.jumpParam(deck.bass?.gain, 0, now);
      this.jumpParam(deck.mid?.gain, 0, now);
      this.jumpParam(deck.treble?.gain, 0, now);
      this.jumpParam(deck.filter?.frequency, 20000, now);
    }
  }

  private clearRateRestore(deck: Deck): void {
    if (deck.rateTimer !== null) {
      window.clearTimeout(deck.rateTimer);
      deck.rateTimer = null;
    }
  }

  playDeck(deckId: DeckId): Promise<void> {
    const deck = this.decks[deckId];
    this.userPaused = false;
    this.ensureGraph();
    if (!this.ctx) return Promise.reject(new Error('Web Audio no está disponible en este navegador.'));
    const resumePromise = this.ctx.state !== 'running'
      ? this.ctx.resume().catch(() => undefined)
      : Promise.resolve();
    if (deckId === this.activeDeck && !this.mix && !this.arming) {
      const now = this.ctx.currentTime;
      this.clearRateRestore(deck);
      deck.el.playbackRate = 1;
      this.jumpParam(deck.gain?.gain, 1, now);
      this.jumpParam(deck.bass?.gain, 0, now);
      this.jumpParam(deck.mid?.gain, 0, now);
      this.jumpParam(deck.treble?.gain, 0, now);
      this.jumpParam(deck.filter?.frequency, 20000, now);
    }
    deck.wantedPlaying = true;
    let playPromise: Promise<void>;
    try {
      playPromise = deck.el.play().then(() => undefined);
    } catch (error) {
      playPromise = Promise.reject(error);
    }
    return Promise.all([resumePromise, playPromise]).then(() => undefined);
  }

  pauseAll(): void {
    this.userPaused = true;
    for (const deck of Object.values(this.decks)) {
      if (!deck.el.paused) deck.el.pause();
    }
    if (this.ctx && this.ctx.state === 'running') {
      void this.ctx.suspend().catch(() => undefined);
    }
  }

  resumePlayback(): Promise<void> {
    this.userPaused = false;
    this.ensureGraph();
    const ctx = this.ctx;
    if (!ctx) return Promise.resolve();
    const resumePromise = ctx.state !== 'running'
      ? ctx.resume().catch(() => undefined)
      : Promise.resolve();
    const plays: Promise<void>[] = [];
    for (const deck of Object.values(this.decks)) {
      if (deck.wantedPlaying && deck.trackId && deck.el.paused && !deck.el.ended) {
        plays.push(deck.el.play().then(() => undefined).catch(() => undefined));
      }
    }
    return Promise.all([resumePromise, ...plays]).then(() => undefined);
  }

  seekActive(time: number): void {
    this.seekDeck(this.activeDeck, time);
  }

  seekDeck(deckId: DeckId, time: number): void {
    const deck = this.decks[deckId];
    const duration = this.getDuration(deckId);
    if (!(duration > 0) || !Number.isFinite(time)) return;
    deck.el.currentTime = clamp(time, 0, Math.max(0, duration - 0.02));
  }

  setVolume(value: number): void {
    this.volume = clamp(Number.isFinite(value) ? value : 1, 0, 1);
    this.applyMaster();
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.applyMaster();
  }

  private makeSilent(deck: Deck, now: number): void {
    this.jumpParam(deck.gain?.gain, 0, now);
    this.jumpParam(deck.bass?.gain, 0, now);
    this.jumpParam(deck.mid?.gain, 0, now);
    this.jumpParam(deck.treble?.gain, 0, now);
    this.jumpParam(deck.filter?.frequency, 20000, now);
  }

  private jumpParam(param: AudioParam | undefined, value: number, now: number): void {
    if (!param) return;
    param.cancelScheduledValues(0);
    param.setValueAtTime(value, now);
  }

  /** Rampa corta sin clic desde el valor actual hacia el objetivo. */
  private rampParam(param: AudioParam | undefined, target: number, now: number, rampSec = 0.03): void {
    if (!param) return;
    const p = param as AudioParam & { cancelAndHoldAtTime?: (t: number) => void };
    granularCancel: {
      if (typeof p.cancelAndHoldAtTime === 'function') {
        try {
          p.cancelAndHoldAtTime(now);
          break granularCancel;
        } catch {
          // fallback abajo
        }
      }
      const current = param.value;
      param.cancelScheduledValues(now);
      param.setValueAtTime(current, now);
      param.linearRampToValueAtTime(target, now + rampSec);
      return;
    }
    param.linearRampToValueAtTime(target, now + rampSec);
  }

  private applyCurve(param: AudioParam | undefined, values: number[], ctxStart: number, duration: number, now: number): void {
    if (!param || values.length === 0) return;
    param.cancelScheduledValues(0);
    param.setValueAtTime(values[0], now);
    param.setValueAtTime(values[0], ctxStart);
    const points = values.length;
    const safeDuration = Math.max(0.02, duration);
    for (let i = 1; i < points; i += 1) {
      const t = ctxStart + (safeDuration * i) / (points - 1);
      param.linearRampToValueAtTime(values[i], t);
    }
  }

  private clearMixArtifacts(mix: ActiveMix): void {
    if (mix.rafId !== null) cancelAnimationFrame(mix.rafId);
    if (mix.finishTimer !== null) window.clearTimeout(mix.finishTimer);
  }

  beginMix(plan: TransitionPlan, sync: BeatSyncSpec | null): boolean {
    if (!this.ctx || this.ctx.state === 'closed') return false;
    if (this.mix || this.arming) this.cancelMix();
    const outgoing = this.activeDeck;
    const incoming = otherDeck(outgoing);
    const outDeck = this.decks[outgoing];
    const inDeck = this.decks[incoming];
    if (!outDeck.trackId || !inDeck.trackId || !inDeck.ready) return false;
    if (this.userPaused) return false;
    const lead = plan.startAt - outDeck.el.currentTime;
    if (lead > PRE_ROLL + 0.15) {
      const token = ++this.armToken;
      const waitMs = Math.max(40, (lead - PRE_ROLL) * 1000);
      const check = () => {
        if (this.arming?.token !== token) return;
        if (this.userPaused || !this.ctx || this.ctx.state !== 'running') {
          this.arming.timer = window.setTimeout(check, 150);
          return;
        }
        void this.startMixNow(plan, sync);
      };
      const timer = window.setTimeout(check, waitMs);
      this.arming = { plan, sync, token, timer };
      this.callbacks.onMixUpdate(0, 'arming');
      return true;
    }
    void this.startMixNow(plan, sync);
    return true;
  }

  private computeAlignedIncomingTime(
    sync: BeatSyncSpec,
    rate: number,
    outT: number,
    minAtStart: number,
    maxAtStart: number,
  ): number | null {
    const outPhase = mod(outT - sync.outgoingPhase, sync.outgoingPeriod);
    const base = sync.incomingPhase + rate * outPhase;
    const inPeriod = sync.incomingPeriod;
    const maxM = Math.floor((maxAtStart - base) / inPeriod);
    if (maxM < 0) return null;
    const minM = Math.max(0, Math.ceil((minAtStart - base) / inPeriod - 1e-9));
    if (minM > maxM) return null;
    let m = Math.ceil(minM / 4) * 4;
    if (m > maxM) m = minM;
    return base + m * inPeriod;
  }

  private async startMixNow(plan: TransitionPlan, sync: BeatSyncSpec | null): Promise<boolean> {
    const ctx = this.ctx;
    if (!ctx) return false;
    if (this.arming) {
      window.clearTimeout(this.arming.timer);
      this.arming = null;
    }
    if (this.mix) this.cancelMix();
    const outgoing = this.activeDeck;
    const incoming = otherDeck(outgoing);
    const outDeck = this.decks[outgoing];
    const inDeck = this.decks[incoming];
    if (!outDeck.trackId || !inDeck.trackId || !inDeck.ready || this.userPaused) return false;

    const token = ++this.mixToken;
    const rate = plan.beatSync && sync ? plan.incomingRate : 1;
    this.clearRateRestore(inDeck);
    inDeck.el.playbackRate = rate;
    setPreservesPitch(inDeck.el);
    inDeck.wantedPlaying = true;
    const now0 = ctx.currentTime;
    this.makeSilent(inDeck, now0);
    // Arranque silencioso en la posición planificada para absorber la latencia de play().
    inDeck.el.currentTime = clamp(plan.incomingStart, 0, Math.max(0, this.getDuration(incoming) - 0.1));

    try {
      await inDeck.el.play();
    } catch {
      inDeck.wantedPlaying = false;
      inDeck.el.pause();
      if (this.ctx) this.makeSilent(inDeck, this.ctx.currentTime);
      if (token === this.mixToken) this.callbacks.onMixUpdate(null, null);
      return false;
    }
    if (token !== this.mixToken || this.userPaused || !this.ctx) {
      if (token === this.mixToken) {
        inDeck.wantedPlaying = false;
        inDeck.el.pause();
        if (this.ctx) this.makeSilent(inDeck, this.ctx.currentTime);
        this.callbacks.onMixUpdate(null, null);
      }
      return false;
    }

    const now = ctx.currentTime;
    const lead = Math.max(0, plan.startAt - outDeck.el.currentTime);
    const minLead = plan.beatSync && sync ? 0.12 : 0.03;
    const ctxStart = now + Math.max(lead, minLead) + 0.02;
    const ctxEnd = ctxStart + plan.duration;
    const pre = ctxStart - now;
    const outT = outDeck.el.currentTime + (ctxStart - now) * outDeck.el.playbackRate;
    const durationIn = this.getDuration(incoming);

    let aligned = false;
    let targetB = plan.incomingStart;
    let seekTo = plan.incomingStart;
    if (plan.beatSync && sync) {
      const maxAtStart = Math.max(plan.incomingStart, durationIn - plan.duration - 0.25);
      const minAtStart = plan.incomingStart + rate * pre + 0.15;
      const candidate = this.computeAlignedIncomingTime(sync, rate, outT, minAtStart, maxAtStart);
      if (candidate !== null) {
        aligned = true;
        targetB = candidate;
        seekTo = Math.max(0, candidate - rate * pre);
      }
    }
    if (this.ctx === ctx) {
      inDeck.el.currentTime = clamp(seekTo, 0, Math.max(0, durationIn - 0.05));
    }

    const mix: ActiveMix = {
      plan,
      outgoing,
      incoming,
      ctxStart,
      ctxEnd,
      sync: plan.beatSync && sync ? sync : null,
      aligned,
      targetB,
      alignOutT: outT,
      silentSeeks: 0,
      rafId: null,
      finishTimer: null,
      lastUiUpdate: -1,
      phase: 'arming',
      progress: 0,
    };
    this.mix = mix;
    outDeck.wantedPlaying = true;

    const curves = plan.curves;
    this.applyCurve(outDeck.gain?.gain, curves.outgoingGain, ctxStart, plan.duration, now);
    this.applyCurve(inDeck.gain?.gain, curves.incomingGain, ctxStart, plan.duration, now);
    this.applyCurve(outDeck.bass?.gain, curves.outgoingBass, ctxStart, plan.duration, now);
    this.applyCurve(inDeck.bass?.gain, curves.incomingBass, ctxStart, plan.duration, now);
    this.applyCurve(outDeck.mid?.gain, curves.outgoingMid, ctxStart, plan.duration, now);
    this.applyCurve(inDeck.mid?.gain, curves.incomingMid, ctxStart, plan.duration, now);
    this.applyCurve(outDeck.treble?.gain, curves.outgoingTreble, ctxStart, plan.duration, now);
    this.applyCurve(inDeck.treble?.gain, curves.incomingTreble, ctxStart, plan.duration, now);
    this.applyCurve(outDeck.filter?.frequency, curves.outgoingFilter, ctxStart, plan.duration, now);
    this.applyCurve(inDeck.filter?.frequency, curves.incomingFilter, ctxStart, plan.duration, now);

    this.runMixLoop(mix);
    this.scheduleFinishCheck(mix);
    return true;
  }

  private scheduleFinishCheck(mix: ActiveMix): void {
    if (this.mix !== mix || !this.ctx) return;
    if (mix.finishTimer !== null) window.clearTimeout(mix.finishTimer);
    const ctx = this.ctx;
    const remainingMs = Math.max(20, (mix.ctxEnd - ctx.currentTime) * 1000 + 40);
    mix.finishTimer = window.setTimeout(() => {
      mix.finishTimer = null;
      if (this.mix !== mix || this.ctx !== ctx) return;
      const now = ctx.currentTime;
      if (now >= mix.ctxEnd - 0.03) {
        if (ctx.state === 'running' || now >= mix.ctxEnd) this.completeMix();
        return;
      }
      this.scheduleFinishCheck(mix);
    }, Math.min(remainingMs, 2000));
  }

  private runMixLoop(mix: ActiveMix): void {
    const tick = () => {
      if (this.mix !== mix || !this.ctx) return;
      const ctx = this.ctx;
      const now = ctx.currentTime;
      if (now >= mix.ctxEnd) {
        this.completeMix();
        return;
      }
      const mixing = now >= mix.ctxStart;
      const progress = mixing ? clamp((now - mix.ctxStart) / Math.max(0.02, mix.ctxEnd - mix.ctxStart), 0, 1) : 0;
      const phase: 'arming' | 'mixing' = mixing ? 'mixing' : 'arming';
      if (mix.aligned && mixing && ctx.state === 'running') this.correctDrift(mix);
      mix.phase = phase;
      mix.progress = progress;
      if (now - mix.lastUiUpdate >= 0.055 || mix.lastUiUpdate < 0) {
        mix.lastUiUpdate = now;
        this.callbacks.onMixUpdate(progress, phase);
      }
      mix.rafId = requestAnimationFrame(tick);
    };
    mix.rafId = requestAnimationFrame(tick);
  }

  private correctDrift(mix: ActiveMix): void {
    if (!this.ctx || !mix.sync) return;
    const out = this.decks[mix.outgoing].el;
    const inc = this.decks[mix.incoming].el;
    const rate = mix.plan.incomingRate;
    const error = inc.currentTime - (mix.targetB + (out.currentTime - mix.alignOutT) * rate);
    const elapsed = this.ctx.currentTime - mix.ctxStart;
    // Ventana inicial casi silenciosa: corrección por salto de posición.
    if (elapsed < 0.3 && Math.abs(error) > 0.02 && mix.silentSeeks < 4) {
      const desired = clamp(inc.currentTime - error, 0, Math.max(0, (inc.duration || 0) - 0.1));
      inc.currentTime = desired;
      mix.targetB = desired;
      mix.alignOutT = out.currentTime;
      mix.silentSeeks += 1;
      inc.playbackRate = rate;
      return;
    }
    // Bloqueo de fase fino mediante micro-ajustes de velocidad (±0,7 %).
    if (Math.abs(error) > 0.008) {
      const corr = clamp(-error * 0.5, -0.007, 0.007);
      inc.playbackRate = rate * (1 + corr);
    } else if (inc.playbackRate !== rate) {
      inc.playbackRate = rate;
    }
  }

  private completeMix(): void {
    const mix = this.mix;
    if (!mix) return;
    this.mix = null;
    this.clearMixArtifacts(mix);
    const outDeck = this.decks[mix.outgoing];
    const inDeck = this.decks[mix.incoming];
    const ctx = this.ctx;
    outDeck.el.pause();
    outDeck.wantedPlaying = false;
    outDeck.el.currentTime = 0;
    inDeck.wantedPlaying = true;
    this.activeDeck = mix.incoming;
    if (ctx) {
      const now = ctx.currentTime;
      this.rampParam(outDeck.gain?.gain, 0, now, 0.02);
      this.rampParam(outDeck.bass?.gain, 0, now, 0.02);
      this.rampParam(outDeck.mid?.gain, 0, now, 0.02);
      this.rampParam(outDeck.treble?.gain, 0, now, 0.02);
      this.jumpParam(outDeck.filter?.frequency, 20000, now);
      this.rampParam(inDeck.gain?.gain, 1, now, 0.15);
      this.rampParam(inDeck.filter?.frequency, 20000, now, 0.15);
      this.rampParam(inDeck.bass?.gain, 0, now, 0.15);
      this.rampParam(inDeck.mid?.gain, 0, now, 0.15);
      this.rampParam(inDeck.treble?.gain, 0, now, 0.15);
    }
    this.restoreRate(inDeck, mix.plan.incomingRate);
    this.callbacks.onMixComplete({ outgoing: mix.outgoing, incoming: mix.incoming, plan: mix.plan });
    this.callbacks.onMixUpdate(null, null);
  }

  private restoreRate(deck: Deck, fromRate: number): void {
    this.clearRateRestore(deck);
    if (!Number.isFinite(fromRate) || Math.abs(fromRate - 1) < 0.002) {
      deck.el.playbackRate = 1;
      return;
    }
    const startedAt = performance.now();
    const steps = 20;
    const stepMs = RATE_RESTORE_MS / steps;
    let step = 0;
    const run = () => {
      const deckEl = deck.el;
      step += 1;
      const progress = clamp((performance.now() - startedAt) / RATE_RESTORE_MS, 0, 1);
      deckEl.playbackRate = fromRate + (1 - fromRate) * progress;
      if (progress >= 1 || step > steps + 4) {
        deck.rateTimer = null;
        if (this.mix?.incoming !== deck.id) deckEl.playbackRate = 1;
        return;
      }
      deck.rateTimer = window.setTimeout(run, stepMs);
    };
    deck.rateTimer = window.setTimeout(run, stepMs);
  }

  /** Cancela una mezcla o precarga en curso y deja la pista activa sonando normal. */
  cancelMix(): boolean {
    const hadMix = this.mix !== null;
    const hadArming = this.arming !== null;
    const outgoingId = this.mix ? this.mix.outgoing : this.activeDeck;
    const incomingId = this.mix ? this.mix.incoming : otherDeck(this.activeDeck);
    const ctx = this.ctx;
    this.armToken += 1;
    this.mixToken += 1;
    if (this.arming) {
      window.clearTimeout(this.arming.timer);
      this.arming = null;
    }
    if (this.mix) {
      this.clearMixArtifacts(this.mix);
      this.mix = null;
    }
    const outDeck = this.decks[outgoingId];
    const inDeck = this.decks[incomingId];
    const hadIncomingActivity = inDeck.wantedPlaying || !inDeck.el.paused || hadMix || hadArming;
    if (ctx) {
      const now = ctx.currentTime;
      if (outDeck.trackId) {
        this.rampParam(outDeck.gain?.gain, 1, now, 0.04);
        this.rampParam(outDeck.bass?.gain, 0, now, 0.04);
        this.rampParam(outDeck.mid?.gain, 0, now, 0.04);
        this.rampParam(outDeck.treble?.gain, 0, now, 0.04);
        this.rampParam(outDeck.filter?.frequency, 20000, now, 0.04);
      }
      this.makeSilent(inDeck, now);
    }
    this.clearRateRestore(inDeck);
    if (!inDeck.el.paused) inDeck.el.pause();
    inDeck.wantedPlaying = false;
    inDeck.el.playbackRate = 1;
    try {
      inDeck.el.currentTime = 0;
    } catch {
      // elemento sin metadata
    }
    if (outDeck.trackId) {
      outDeck.wantedPlaying = true;
      this.clearRateRestore(outDeck);
      outDeck.el.playbackRate = 1;
    }
    this.activeDeck = outgoingId;
    if (hadIncomingActivity) this.callbacks.onMixUpdate(null, null);
    return hadMix || hadArming;
  }

  /** Cambio de emergencia al deck ya precargado cuando la pista activa termina sin mezcla. */
  promoteIdleDeck(): boolean {
    const incomingId = otherDeck(this.activeDeck);
    const outgoingId = this.activeDeck;
    const outDeck = this.decks[outgoingId];
    const inDeck = this.decks[incomingId];
    if (!inDeck.trackId || !inDeck.ready) return false;
    this.cancelMix();
    outDeck.el.pause();
    outDeck.wantedPlaying = false;
    this.activeDeck = incomingId;
    inDeck.el.currentTime = 0;
    inDeck.el.playbackRate = 1;
    inDeck.wantedPlaying = true;
    return true;
  }

  private handleEnded(deckId: DeckId): void {
    if (this.mix) {
      if (deckId === this.mix.outgoing) {
        this.completeMix();
        return;
      }
      if (deckId === this.mix.incoming) {
        const name = 'La pista entrante terminó durante la mezcla.';
        this.cancelMix();
        this.callbacks.onDeckError(deckId, name);
        return;
      }
      return;
    }
    if (this.arming) {
      if (deckId === this.activeDeck) {
        window.clearTimeout(this.arming.timer);
        this.arming = null;
        this.armToken += 1;
        this.callbacks.onMixUpdate(null, null);
        this.callbacks.onDeckEnded(deckId);
      }
      return;
    }
    this.callbacks.onDeckEnded(deckId);
  }

  dispose(): void {
    this.cancelMix();
    for (const deck of Object.values(this.decks)) {
      this.clearRateRestore(deck);
      deck.el.pause();
      deck.el.removeAttribute('src');
      deck.el.load();
    }
    if (this.ctx && this.ctx.state !== 'closed') {
      void this.ctx.close().catch(() => undefined);
    }
    this.ctx = null;
  }
}

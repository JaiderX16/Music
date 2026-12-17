# Automix DJ

Reproductor local con doble deck Web Audio, análisis musical en segundo plano y transiciones automáticas adaptativas. El Automix viene desactivado por defecto y se activa desde el reproductor.

## Arquitectura

```
src/
  lib/dj/
    types.ts             Tipos compartidos (análisis, plan, ajustes, especificación de beat sync)
    dsp.ts               DSP puro ejecutable en Node/Worker: onsets, tempo, fase, silencios, estructura, tonalidad
    analysisWorker.ts    Web Worker que decodifica offline y ejecuta analyzeSamples
    analysisService.ts   Cola con prioridades, caché IndexedDB e hidratación
    planner.ts           Planificador puro de transiciones (sin Web Audio)
    planner.test.ts      Pruebas del planificador
    dsp.test.ts          Pruebas del análisis con señales sintéticas
    engine.ts            Motor DjAudioEngine: dos <audio>, grafo Web Audio, mezcla, drift, limpieza
  hooks/useAudioPlayer.ts  Integración: biblioteca, persistencia, precarga, disparo de mezcla, UI state
  components/DjMixer.tsx   Panel discreto del Automix
  components/FullPlayer.tsx, MiniPlayer.tsx, App.tsx  Integración visual
  lib/musicStorage.ts      IndexedDB (versión 3) con store `analysis`
```

El motor (`DjAudioEngine`) no depende de React. Cada deck usa:

`<audio>` → `MediaElementAudioSourceNode` → lowshelf 140 Hz → peaking 900 Hz (Q 0.8) → highshelf 5500 Hz → lowpass (20 kHz, Q 0.7; barrido durante la mezcla) → gain → master → `DynamicsCompressorNode` (limitador: umbral −2 dB, ratio 20, ataque 2 ms, release 120 ms) → salida.

- `AudioContext` se crea de forma perezosa tras un gesto del usuario (`unlock()`).
- `preservesPitch` / `webkitPreservesPitch` se activan para que el ajuste de velocidad no cambie el tono.
- La pista activa suena en el deck activo; la siguiente se precarga en el deck inactivo.

## Análisis musical

1. `analysisService` recibe la pista, prioriza la pista actual y la siguiente, y consulta la caché IndexedDB (`analysis`, `ANALYSIS_VERSION = 2`).
2. El worker decodifica el audio con `OfflineAudioContext` a 11025 Hz (si el navegador no lo permite, decodifica a 44100 Hz y diezma).
3. `dsp.ts` calcula:
   - **Envolvente de onsets**: flujo espectral espectral por FFT.
   - **Tempo**: FFT de la envolvente de flujo espectral + DFT exacta con suma de armónicos y prior centrado en 112 BPM. Devuelve `bpm`, `beatPeriod`, `beatPhase` (ángulo de la DFT, corregido con el centro real de ventana STFT `fftSize/2 + hop`) y confianza. Con ruido sin pulso la confianza baja y el planificador no hace beatmatch. `ANALYSIS_VERSION = 3` invalida cachés antiguas con fase desfasada.
   - **Silencios**: RMS por tramas con umbral relativo al pico.
   - **Estructura**: energía RMS suavizada para estimar `introEnd` y `outroStart`; `outroStart` queda al final si la energía es uniforme.
   - **Energía/volumen**: energía normalizada y RMS medio.
   - **Tonalidad**: perfiles Krumhansl‑Kessler sobre croma para `key`, `keyMode` y `keyConfidence`.
4. El resultado se guarda en memoria y en IndexedDB. Si el análisis falla, la pista se marca y el planificador usa un crossfade seguro.

## Planificación de transiciones

`planTransition` es una función pura que recibe los dos análisis, duraciones, posición actual y ajustes.

- **Sincronía de tempo**: `rate = inPeriod / outPeriod`, escalado por factores de 2 (mitad/doble) hasta caer en rango. Solo acepta ajustes dentro de ±8 %; si no, hace crossfade sin beatmatch.
- **Fase**: se alinea el beat entrante con el saliente en el motor mediante `BeatSyncSpec`.
- **Momento óptimo dinámico**: si hay `beatEnergy` en ambas pistas, busca compases (4 beats) dentro de la ventana **65–83 %** de la saliente y **20–35 %** de la entrante. Puntúa energía alta y estable sin caídas bruscas en la saliente, energía con subida (drop/estribillo) en la entrante, compatibilidad de energía entre ambas y cercanía a las referencias 75 % / 25 %. Si el outro empieza antes del 83 %, la ventana se recorta para no entrar en el outro.
- **Reserva fija**: sin análisis energético suficiente usa **75 % / 25 %**, alineado a frase (8 beats; 4 si hace falta) y a compás en la entrante.
- **Phrase matching**: los candidatos dinámicos ya caen en compases; el fallback fijo se ajusta a la cuadrícula de frase, respetando el margen disponible.
- **Curvas**: 65 puntos grabados con `linearRampToValueAtTime` (inspirado en Gapless.js, Faderoom, `notthetup/crossfade` y el ejemplo equal‑power de Web Audio).
  - Ganancia equal‑power: `cos(x·π/2)` y `sin(x·π/2)` (evita huecos y picos de volumen).
  - EQ cuando hay análisis utilizable: intercambio de graves (hasta 24 dB; la saliente suelta el bajo antes de que entre la entrante), cortes en medios (7 dB) y agudos (9 dB).
  - Filtro pasa‑bajos animado: la saliente se cierra hasta 6 octavas y la entrante se abre desde 4,5 octavas, ambas escaladas por `intensity`. Cambia el timbre del cruce, no solo el volumen.
- **Duración adaptativa**: parte de `settings.duration` (10 s por defecto), se ajusta entre ×0,8 y ×1,35 según beatmatch, compatibilidad tonal y energía, y se cuantiza a compases completos (4 beats) con beatSync para que el fundido empiece y termine en frase. Solo se acorta si falta margen hasta el final; con poco margen genera fundido rápido o corte.
- **Tipos de transición**:
  - `beatmatched-eq`: beatmatch con fase alineada y swap de EQ.
  - `beatmatched`: beatmatch sin EQ.
  - `eq-crossfade`: sin beatmatch fiable, con EQ básica.
  - `crossfade`: fundido equal‑power sin análisis.
  - `quick-fade`: fundido corto por falta de margen.
  - `cut`: corte cuando queda casi nada de pista.
- `describeTransition` genera la etiqueta corta que muestra la UI.

## Ejecución en el motor

- Al entrar en la ventana de disparo (`startAt - 2.0 s`), `beginMix` arma la mezcla. Si falta más de `PRE_ROLL = 0.5 s`, espera sin tocar la pista entrante.
- `startMixNow` inicia la pista entrante en silencio en `incomingStart`, calcula la posición alineada en fase (`computeAlignedIncomingTime`, con preferencia por múltiplos de 4 beats), aplica un seek silencioso de corrección y programa todas las curvas.
- Durante los primeros 0.3 s de mezcla se permiten seeks silenciosos para absorber latencia y granularidad de `currentTime`. Después se corrige la deriva con micro‑ajustes de `playbackRate` de ±0.7 % alrededor del rate planificado.
- Al terminar, la saliente se pausa y descarga, la entrante pasa a ser el deck activo y su `playbackRate` vuelve suavemente a 1 durante 1.2 s.
- `cancelMix` restaura la pista activa (ganancia 1, EQ 0) y descarga la entrante.
- `promoteIdleDeck` permite un cambio de emergencia al deck precargado si la pista activa termina sin mezcla (por ejemplo, análisis lento).
- Fallback en `tick`: si el plan no se armó (análisis lento), al llegar al 65 % de la saliente se planifica y se dispara cuando toca `startAt - 2 s`; si no hay plan, el fin de pista promueve el deck precargado o carga la siguiente pista.

La precarga (`prepareNext`) respeta cola, shuffle y repeat, evita pistas que fallaron y vuelve a planificar cuando termina el análisis. Si falla la carga, marca la pista y pasa a la siguiente.

## Ajustes y persistencia

`DEFAULT_DJ_SETTINGS`:

```ts
{ enabled: false, duration: 10, mode: 'adaptive', intensity: 0.6, bpmSync: true }
```

Los ajustes se guardan en `localStorage` bajo `music-dj-settings`. La UI (`DjMixer`) muestra BPM saliente → entrante, rate de la entrante, técnica, estado de análisis, barra de progreso de mezcla y un menú con: activar Automix, sincronía de BPM, estrategia (`adaptive` / `auto`), duración (2–30 s) e intensidad (0–1). `MiniPlayer` muestra un indicador durante la mezcla.

## Decisiones

- **Motor fuera de React**: el estado de audio y las curvas no dependen del ciclo de render.
- **Análisis en Worker y DSP puro**: no bloquea el hilo principal y es testeable en Node.
- **Caché IndexedDB versionada**: evita reanalizar y permite invalidar al cambiar el algoritmo (`ANALYSIS_VERSION`).
- **Fallback seguro**: cualquier análisis ausente, de baja confianza o pista demasiado corta produce crossfade/corte, nunca un plan roto.
- **Beatmatch conservador (±8 %)**: prioriza calidad auditiva frente a forzar tempos muy distintos.
- **Limitador en master**: evita clipping cuando se solapan dos pistas con ganancia equal‑power.

## Referencias consultadas

- [relistennet/gapless.js](https://github.com/relistennet/gapless.js): crossfade equal‑power entre entradas, recorte si falta tiempo, pausa/seek a mitad del fundido.
- [RyanDanielWalker/faderoom](https://github.com/RyanDanielWalker/faderoom): doble deck Web Audio con EQ biquad, filtro conmutable y crossfader equal‑power.
- [notthetup/crossfade](https://github.com/notthetup/crossfade): crossfader Web Audio con curva equal‑power y automatización por `AudioParam`.
- [Smacksmack206/flowmix](https://github.com/Smacksmack206/flowmix): doble deck, sync de BPM y cruces automáticos.
- [Web Audio API: cross-fading (web.dev)](https://web.dev/articles/webaudio-intro): base de la curva `cos/sin`.

## Limitaciones reales

- No hay detección de voz ni separación de fuentes: el EQ es de bandas fijas y el ducking de medios/agudos es heurístico.
- BPM, fase, estructura, silencios y tonalidad son estimaciones; la confianza de tempo/tonalidad filtra casos dudosos.
- Se asume compás 4/4 y frases de 8 beats; no hay detección real de compás ni de cambios de sección.
- El beatmatch solo ajusta hasta ±8 % y usa elementos `<audio>`: la posición tiene granularidad de `currentTime` y la latencia de `play()` varía según el navegador. Los seeks silenciosos y el ajuste fino de rate mitigan la deriva, pero no garantizan alineación de muestra.
- La duración de transición y el swap de graves dependen de la energía estimada; pistas con dinámica atípica pueden sonar conservadoras.
- `repeatMode === 2` (repetir una) desactiva el Automix; la mezcla se cancela al buscar, cambiar de pista o quitar la pista activa.
- El estado DJ se persiste por dispositivo/navegador; la caché de análisis depende de que el navegador soporte el `OfflineAudioContext` en el worker y de IndexedDB.
- Si el navegador bloquea el autoplay, el `AudioContext` requiere interacción del usuario para arrancar.

## Pruebas y verificación

- `npm test`: Vitest con pruebas DSP (tempo 90/120/128/150, fase, confianza en ruido, silencios, estructura, tonalidad) y del planificador (tempo, ±8 %, frase, EQ, duración, fallbacks, tonalidad).
- `npm run lint`: `tsc --noEmit`.
- `npm run build`: `tsc -b && vite build` (incluye `prebuild` de Glisse).

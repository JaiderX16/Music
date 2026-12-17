import { AudioLines, Disc3, SlidersHorizontal } from 'lucide-react';
import { Menu, SegmentedControl, Switch } from 'glisse';
import { Slider } from './Slider';
import type { DjStatus } from '../hooks/useAudioPlayer';
import type { DjSettings, TrackAnalysis } from '../lib/dj/types';

const T1 = 'text-neutral-900 dark:text-white';
const T3 = 'text-[#46464b] dark:text-white/85';
const CHIP = 'inline-flex items-center gap-1.5 rounded-full border border-black/[0.06] bg-black/[0.04] px-3 py-1.5 text-[11px] font-medium transition-colors hover:bg-black/[0.08] dark:border-white/[0.14] dark:bg-white/10 dark:hover:bg-white/[0.16]';
const FOCUS = 'outline-none focus-visible:ring-2 focus-visible:ring-sky-700 dark:focus-visible:ring-sky-200';

interface DjMixerProps {
  settings: DjSettings;
  status: DjStatus;
  currentAnalysis: TrackAnalysis | null;
  incomingAnalysis: TrackAnalysis | null;
  onChange: (patch: Partial<DjSettings>) => void;
}

function formatBpm(analysis: TrackAnalysis | null): string {
  if (!analysis || analysis.bpm === null) return '—';
  return analysis.bpm >= 100 ? analysis.bpm.toFixed(0) : analysis.bpm.toFixed(1);
}

function formatRate(rate: number | null): string | null {
  if (rate === null) return null;
  const pct = (rate - 1) * 100;
  if (Math.abs(pct) < 0.05) return null;
  return `${pct > 0 ? '+' : ''}${pct.toFixed(1)}%`;
}

export function DjMixer({ settings, status, currentAnalysis, incomingAnalysis, onChange }: DjMixerProps) {
  const currentBpm = formatBpm(currentAnalysis);
  const incomingBpm = formatBpm(incomingAnalysis);
  const hasIncoming = Boolean(status.incomingTrackId);
  const rateLabel = formatRate(status.incomingRate);
  const mixing = status.transitionActive && status.phase === 'mixing';
  const arming = status.transitionActive && status.phase === 'arming';
  const progress = Math.min(1, Math.max(0, status.progress));

  const statusText = !settings.enabled
    ? 'Automix apagado'
    : mixing || arming
      ? status.incomingTitle
        ? `Hacia ${status.incomingTitle}`
        : 'Mezclando'
      : status.incomingReady
        ? status.description ?? 'Siguiente lista'
        : hasIncoming
          ? status.analyzing
            ? 'Analizando siguiente…'
            : 'Preparando siguiente…'
          : 'Sin siguiente';

  return (
    <div className="w-full shrink-0 space-y-1.5">
      <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1.5">
        <button
          type="button"
          aria-pressed={settings.enabled}
          aria-label={settings.enabled ? 'Desactivar DJ Automix' : 'Activar DJ Automix'}
          onClick={() => onChange({ enabled: !settings.enabled })}
          className={`${CHIP} ${FOCUS} ${settings.enabled ? '!border-[#ff375f]/40 !bg-[#ff375f]/15 text-[#d81e48] dark:text-[#ff8ba5]' : T1}`}
        >
          <Disc3 size={14} aria-hidden="true" />
          <span>Automix</span>
          <span
            className={`h-1.5 w-1.5 rounded-full ${settings.enabled ? 'bg-[#ff375f]' : 'bg-neutral-400 dark:bg-white/40'}`}
            aria-hidden="true"
          />
        </button>

        <span
          className={`inline-flex items-center gap-1.5 rounded-full border border-black/[0.06] bg-black/[0.03] px-3 py-1.5 font-mono text-[11px] tabular-nums dark:border-white/[0.12] dark:bg-white/[0.06] ${hasIncoming && incomingBpm !== '—' ? T1 : T3}`}
          aria-label={`BPM actual ${currentBpm === '—' ? 'desconocido' : currentBpm}${hasIncoming ? `, siguiente ${incomingBpm === '—' ? 'desconocido' : incomingBpm}` : ''}`}
        >
          <AudioLines size={13} aria-hidden="true" />
          <span>{currentBpm}</span>
          {hasIncoming && (
            <>
              <span aria-hidden="true" className="opacity-50">→</span>
              <span>{incomingBpm}</span>
            </>
          )}
          <span className="text-[9px] uppercase tracking-wider opacity-60">BPM</span>
          {rateLabel && (
            <span className="rounded-full bg-[#ff375f]/15 px-1.5 py-0.5 text-[9px] font-semibold text-[#d81e48] dark:text-[#ff8ba5]">
              {rateLabel}
            </span>
          )}
        </span>

        <Menu
          aria-label="Ajustes de DJ Automix"
          icon={<SlidersHorizontal size={15} />}
        >
          <div className="w-64 space-y-4 p-2">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className={`text-sm font-medium ${T1}`}>Sincronizar BPM</p>
                <p className={`text-[11px] leading-tight ${T3}`}>Ajusta el tempo si la diferencia es menor a ±8 %.</p>
              </div>
              <Switch
                checked={settings.bpmSync}
                onCheckedChange={(checked) => onChange({ bpmSync: checked })}
                aria-label="Sincronizar BPM"
              />
            </div>

            <div className="space-y-1.5">
              <p className={`text-xs font-medium ${T1}`}>Estrategia</p>
              <SegmentedControl
                items={[
                  { value: 'adaptive', label: 'Adaptativa' },
                  { value: 'auto', label: 'Fija' },
                ]}
                value={settings.mode}
                onValueChange={(value) => onChange({ mode: value === 'adaptive' ? 'adaptive' : 'auto' })}
                size="sm"
                aria-label="Estrategia de transición"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <p className={`text-xs font-medium ${T1}`}>Duración</p>
                <span className={`font-mono text-[11px] tabular-nums ${T3}`}>{settings.duration.toFixed(0)} s</span>
              </div>
              <Slider
                value={settings.duration}
                min={2}
                max={20}
                step={1}
                onChange={(value) => onChange({ duration: value })}
                ariaLabel="Duración de la transición en segundos"
                className="w-full"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <p className={`text-xs font-medium ${T1}`}>Intensidad de mezcla</p>
                <span className={`font-mono text-[11px] tabular-nums ${T3}`}>{Math.round(settings.intensity * 100)} %</span>
              </div>
              <Slider
                value={settings.intensity}
                min={0}
                max={1}
                step={0.05}
                onChange={(value) => onChange({ intensity: value })}
                ariaLabel="Intensidad de mezcla"
                className="w-full"
              />
              <p className={`text-[11px] leading-tight ${T3}`}>Controla el barrido de filtro, el intercambio de graves y la profundidad del EQ.</p>
            </div>
          </div>
        </Menu>
      </div>

      <div className="flex min-h-[18px] items-center justify-center gap-2 px-1 text-[11px]">
        {mixing || arming ? (
          <div
            role="status"
            aria-live="polite"
            className="flex w-full max-w-md items-center gap-2 rounded-full border border-[#ff375f]/25 bg-[#ff375f]/10 px-3 py-1"
          >
            <span className="relative flex h-2 w-2 shrink-0" aria-hidden="true">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#ff375f] opacity-60" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-[#ff375f]" />
            </span>
            <span className={`min-w-0 flex-1 truncate text-[11px] font-medium ${T1}`}>
              {arming ? 'Preparando mezcla' : 'Mezclando 2 pistas'}
              {status.incomingTitle ? ` · ${status.incomingTitle}` : ''}
            </span>
            <div className="flex h-2 w-20 shrink-0 items-center gap-[2px] overflow-hidden rounded-full bg-black/10 dark:bg-white/10" aria-hidden="true">
              <div
                className="h-full rounded-l-full bg-[#ff375f]/80 transition-[width] duration-150"
                style={{ width: `${Math.max(mixing ? 4 : 0, (1 - progress) * 100)}%` }}
              />
              <div
                className="h-full rounded-r-full bg-[#ff375f] transition-[width] duration-150"
                style={{ width: `${Math.max(mixing ? 4 : 0, progress * 100)}%` }}
              />
            </div>
            <span className={`w-8 shrink-0 text-right font-mono text-[10px] tabular-nums ${T3}`}>
              {mixing ? `${Math.round(progress * 100)}%` : '···'}
            </span>
          </div>
        ) : (
          <p className={`truncate text-center text-[11px] ${T3}`} aria-live="polite">
            {statusText}
            {settings.enabled && !status.incomingReady && status.incomingTrackId && status.analyzing ? ' ·' : ''}
          </p>
        )}
      </div>
    </div>
  );
}

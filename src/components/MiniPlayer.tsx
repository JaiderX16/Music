import { Repeat, Repeat1, Shuffle, SkipBack, SkipForward, Volume2, VolumeX } from 'lucide-react';
import { Button, Glass } from 'glisse';
import { GlassPlayButton } from './GlassPlayButton';
import { AlbumArtwork } from './AlbumArtwork';
import { Slider } from './Slider';
import { formatTime } from '../hooks/useAudioPlayer';
import type { Track } from '../types';

const HAIR = 'border-black/[0.06] dark:border-white/[0.14]';
const T1 = 'text-neutral-900 dark:text-white';
const T3 = 'text-[#46464b] dark:text-white/85';

interface MiniPlayerProps {
  track: Track | null;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  muted: boolean;
  shuffle: boolean;
  repeatMode: number;
  onTogglePlay: () => void;
  onNext: () => void;
  onPrev: () => void;
  onToggleShuffle: () => void;
  onCycleRepeat: () => void;
  onOpenFull: () => void;
  onToggleMute: () => void;
  onVolumeChange: (v: number) => void;
  onSeek: (percent: number) => void;
}

export function MiniPlayer({
  track,
  isPlaying,
  currentTime,
  duration,
  volume,
  muted,
  shuffle,
  repeatMode,
  onTogglePlay,
  onNext,
  onPrev,
  onToggleShuffle,
  onCycleRepeat,
  onOpenFull,
  onToggleMute,
  onVolumeChange,
  onSeek,
}: MiniPlayerProps) {
  const progress = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  return (
    <Glass
      variant="regular"
      className="ignore-capture fixed bottom-[calc(88px+env(safe-area-inset-bottom))] left-4 right-4 z-30 mx-auto max-w-4xl overflow-hidden rounded-[28px] md:bottom-4 md:left-[352px] md:right-4"
      style={{ position: 'fixed', borderRadius: 28 }}
    >
      <div className="relative p-3 flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={onOpenFull}
          aria-label={track ? `Abrir reproductor para ${track.title}, ${track.artist}` : 'Abrir reproductor'}
          className="flex items-center gap-3 cursor-pointer flex-1 min-w-0 pr-4 group"
        >
          <AlbumArtwork
            title={track?.title ?? 'Música'}
            artist={track?.artist ?? 'Biblioteca'}
            className={`w-12 h-12 rounded-[16px] border ${HAIR} shrink-0 shadow-inner`}
          />
          <div className="min-w-0">
            <p className={`text-sm font-medium truncate ${T1}`}>{track ? track.title : 'Ninguna canción'}</p>
            <p className={`text-xs truncate ${T3}`}>{track ? track.artist : 'Selecciona o agrega música'}</p>
          </div>
        </button>

        <div className="hidden sm:flex flex-col items-center gap-1 w-1/3 max-w-xs">
          <div className="flex items-center gap-2">
            <Button icon={<Shuffle size={16} />} aria-label="Shuffle" aria-pressed={shuffle} onClick={onToggleShuffle} disabled={!track} tint={shuffle ? '#ff375f' : undefined} variant="glass" size="lg" />
            <Button icon={<SkipBack size={16} />} aria-label="Anterior" onClick={onPrev} disabled={!track} variant="glass" size="lg" />
            <GlassPlayButton
              size={44}
              isPlaying={isPlaying}
              onClick={onTogglePlay}
              disabled={!track}
            />
            <Button icon={<SkipForward size={16} />} aria-label="Siguiente" onClick={onNext} disabled={!track} variant="glass" size="lg" />
            <Button icon={repeatMode === 2 ? <Repeat1 size={16} /> : <Repeat size={16} />} aria-label="Repetir" aria-pressed={repeatMode > 0} onClick={onCycleRepeat} disabled={!track} tint={repeatMode > 0 ? '#ff375f' : undefined} variant="glass" size="lg" />
          </div>
          <div className="flex items-center gap-2 w-full">
            <span className={`font-mono text-[10px] tabular-nums ${T3}`}>{formatTime(currentTime)}</span>
            <Slider value={progress} max={100} step={0.1} onChange={onSeek} ariaLabel="Progreso" className="w-full" disabled={duration <= 0} />
            <span className={`font-mono text-[10px] tabular-nums ${T3}`}>{formatTime(duration)}</span>
          </div>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <div className="md:hidden flex items-center gap-2">
            <GlassPlayButton
              size={44}
              isPlaying={isPlaying}
              onClick={onTogglePlay}
              disabled={!track}
            />
            <Button icon={<SkipForward size={20} />} aria-label="Siguiente canción" onClick={onNext} disabled={!track} variant="glass" size="lg" />
          </div>
          <div className="hidden md:flex items-center gap-2">
            <Button icon={muted ? <VolumeX size={16} /> : <Volume2 size={16} />} aria-label={muted ? 'Activar sonido' : 'Silenciar'} aria-pressed={muted} onClick={onToggleMute} variant="glass" size="lg" />
            <Slider
              value={muted ? 0 : volume}
              max={1}
              step={0.01}
              onChange={onVolumeChange}
              ariaLabel="Volumen"
              className="w-24"
            />
          </div>
        </div>
      </div>
    </Glass>
  );
}

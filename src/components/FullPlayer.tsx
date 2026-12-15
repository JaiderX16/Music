import { useEffect, useRef, useState } from 'react';
import { ChevronDown, Repeat, Repeat1, Shuffle, SkipBack, SkipForward, Volume2, VolumeX } from 'lucide-react';
import { Button, Glass } from 'glisse';
import { GlassPlayButton } from './GlassPlayButton';
import { AlbumArtwork } from './AlbumArtwork';
import { Slider } from './Slider';
import { formatTime } from '../hooks/useAudioPlayer';
import type { Track } from '../types';

const T1 = 'text-neutral-900 dark:text-white';
const T3 = 'text-[#46464b] dark:text-white/85';

interface FullPlayerProps {
  open: boolean;
  onClose: () => void;
  track: Track | null;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  muted: boolean;
  shuffle: boolean;
  repeatMode: number;
  onTogglePlay: () => void;
  onNext: () => void;
  onPrev: () => void;
  onToggleShuffle: () => void;
  onCycleRepeat: () => void;
  onSeek: (percent: number) => void;
  onToggleMute: () => void;
}

export function FullPlayer({
  open,
  onClose,
  track,
  isPlaying,
  currentTime,
  duration,
  muted,
  shuffle,
  repeatMode,
  onTogglePlay,
  onNext,
  onPrev,
  onToggleShuffle,
  onCycleRepeat,
  onSeek,
  onToggleMute,
}: FullPlayerProps) {
  const [visible, setVisible] = useState(open);
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) {
      setVisible(true);
      return;
    }
    const t = window.setTimeout(() => setVisible(false), 300);
    return () => window.clearTimeout(t);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
        return;
      }
      if (e.key !== 'Tab') return;

      const focusable = dialogRef.current?.querySelectorAll<HTMLElement>(
        'button:not([disabled]), input:not([disabled])',
      );
      if (!focusable?.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  useEffect(() => {
    if (!open || !visible) return;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const closeButton = dialogRef.current?.querySelector<HTMLButtonElement>('button[aria-label="Cerrar"]');
    closeButton?.focus();
    return () => previousFocus?.focus();
  }, [open, visible]);

  useEffect(() => {
    if (!open) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [open]);

  if (!visible) return null;

  const progress = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  return (
    <div
      ref={dialogRef}
      className="ignore-capture fixed inset-0 z-50"
      role="dialog"
      aria-modal={open}
      aria-hidden={!open}
      aria-label="Reproductor de música"
    >
      <div
        className="absolute inset-0 bg-black/40 dark:bg-black/60 transition-opacity duration-300"
        aria-hidden="true"
        onClick={onClose}
      />
      <Glass
        variant="regular"
        className={`absolute inset-0 isolate h-[100svh] w-full overflow-hidden flex flex-col justify-between transition-opacity duration-300 ${
          open ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
        style={{
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100svh',
          overflow: 'hidden',
          paddingTop: 'max(12px, env(safe-area-inset-top))',
          paddingRight: 'max(20px, env(safe-area-inset-right))',
          paddingBottom: 'max(12px, env(safe-area-inset-bottom))',
          paddingLeft: 'max(20px, env(safe-area-inset-left))',
          gap: 'clamp(8px, 2vh, 18px)',
        }}
      >
        <div className="flex shrink-0 items-center justify-between">
          <Button icon={<ChevronDown size={20} />} aria-label="Cerrar" onClick={onClose} variant="glass" size="lg" />
          <span className={`text-[10px] font-bold uppercase tracking-[0.15em] ${T3}`}>Reproduciendo ahora</span>
          <Button
            icon={muted ? <VolumeX size={20} /> : <Volume2 size={20} />}
            aria-label={muted ? 'Activar sonido' : 'Silenciar'}
            aria-pressed={muted}
            onClick={onToggleMute}
            variant="glass"
            size="lg"
          />
        </div>

        <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3">
          <div className="relative aspect-square shrink-0" style={{ width: 'min(78vw, 40svh, 560px)' }}>
            <AlbumArtwork
              title={track?.title ?? 'Música'}
              artist={track?.artist ?? 'Biblioteca'}
              className="h-full w-full rounded-[28px] border border-white/25 shadow-[0_24px_70px_rgba(0,0,0,0.22)]"
            />
            <div className="absolute -inset-6 rounded-full bg-white/30 dark:bg-white/5 blur-3xl -z-10" />
          </div>
          <div className="w-full text-center px-4">
            <p className={`text-xl font-semibold truncate ${T1}`}>{track ? track.title : 'Ninguna canción'}</p>
            <p className={`text-base truncate ${T3}`}>{track ? track.artist : 'Selecciona o agrega música'}</p>
          </div>
        </div>

        <div className="w-full shrink-0 space-y-2">
          <Slider value={progress} max={100} step={0.1} onChange={onSeek} ariaLabel="Progreso" className="w-full" disabled={duration <= 0} />
          <div className="flex justify-between font-mono text-[10px] tabular-nums text-neutral-500 dark:text-white/70">
            <span>{formatTime(currentTime)}</span>
            <span>{formatTime(duration)}</span>
          </div>
        </div>

        <div className="flex w-full shrink-0 items-center justify-between px-3 sm:px-6">
          <Button icon={<Shuffle size={20} />} aria-label="Shuffle" aria-pressed={shuffle} onClick={onToggleShuffle} disabled={!track} tint={shuffle ? '#ff375f' : undefined} variant="glass" size="lg" />
          <Button icon={<SkipBack size={24} />} aria-label="Anterior" onClick={onPrev} disabled={!track} variant="glass" size="lg" />
          <GlassPlayButton
            size={76}
            isPlaying={isPlaying}
            onClick={onTogglePlay}
            disabled={!track}
          />
          <Button icon={<SkipForward size={24} />} aria-label="Siguiente" onClick={onNext} disabled={!track} variant="glass" size="lg" />
          <Button
            icon={repeatMode === 2 ? <Repeat1 size={20} /> : <Repeat size={20} />}
            aria-label="Repetir"
            aria-pressed={repeatMode > 0}
            onClick={onCycleRepeat}
            disabled={!track}
            tint={repeatMode > 0 ? '#ff375f' : undefined}
            variant="glass"
            size="lg"
          />
        </div>
      </Glass>
    </div>
  );
}

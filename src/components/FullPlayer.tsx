import { useEffect, useRef, useState } from 'react';
import { ChevronDown, Repeat, Repeat1, Shuffle, SkipBack, SkipForward, Volume2, VolumeX } from 'lucide-react';
import { Button, Glass, Menu } from 'glisse';
import { GlassPlayButton } from './GlassPlayButton';
import { AlbumArtwork } from './AlbumArtwork';
import { Slider } from './Slider';
import { formatTime } from '../hooks/useAudioPlayer';
import type { Track } from '../types';

const T1 = 'text-neutral-900 dark:text-white';
const T3 = 'text-[#46464b] dark:text-white/85';
const TRANSITION_DURATION = 700;

interface FullPlayerProps {
  open: boolean;
  onClose: () => void;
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
  onSeek: (percent: number) => void;
  onVolumeChange: (value: number) => void;
}

export function FullPlayer({
  open,
  onClose,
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
  onSeek,
  onVolumeChange,
}: FullPlayerProps) {
  const [visible, setVisible] = useState(open);
  const [entered, setEntered] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) {
      setVisible(true);
      let frame = window.requestAnimationFrame(() => {
        frame = window.requestAnimationFrame(() => setEntered(true));
      });
      return () => window.cancelAnimationFrame(frame);
    }

    setEntered(false);
    const duration = window.matchMedia('(prefers-reduced-motion: reduce)').matches
      ? 0
      : TRANSITION_DURATION;
    const t = window.setTimeout(() => setVisible(false), duration);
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

  const active = open && entered;
  const progress = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  return (
    <div
      ref={dialogRef}
      className={`ignore-capture fixed inset-0 z-50 ${open ? '' : 'pointer-events-none'}`}
      role="dialog"
      aria-modal={open}
      aria-hidden={!open}
      aria-label="Reproductor de música"
    >
      <div
        className={`absolute inset-0 bg-black/40 dark:bg-black/60 transition-opacity duration-700 ease-in-out motion-reduce:transition-none ${
          active ? 'opacity-100' : 'opacity-0'
        }`}
        aria-hidden="true"
        onClick={onClose}
      />
      <Glass
        variant="regular"
        className={`absolute inset-0 isolate flex h-[100svh] w-full flex-col justify-between overflow-hidden transition-[opacity,translate] duration-700 ease-in-out motion-reduce:transition-none ${
          active
            ? 'translate-y-0 opacity-100'
            : 'translate-y-full opacity-100 pointer-events-none'
        }`}
        style={{
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100svh',
          overflow: 'hidden',
          paddingTop: 'max(32px, env(safe-area-inset-top))',
          paddingRight: 'max(32px, env(safe-area-inset-right))',
          paddingBottom: 'max(32px, env(safe-area-inset-bottom))',
          paddingLeft: 'max(32px, env(safe-area-inset-left))',
          gap: 'clamp(8px, 2vh, 18px)',
          transitionDuration: `${TRANSITION_DURATION}ms`,
          boxShadow: 'none',
          backgroundImage: 'none',
        }}
      >
        <div className="flex shrink-0 items-center justify-between">
          <Button icon={<ChevronDown size={20} />} aria-label="Cerrar" onClick={onClose} variant="glass" size="lg" />
          <span className={`text-[10px] font-bold uppercase tracking-[0.15em] ${T3}`}>Reproduciendo ahora</span>
          <Menu
            aria-label="Volumen de reproducción"
            icon={muted || volume === 0 ? <VolumeX size={20} /> : <Volume2 size={20} />}
          >
            <div className="flex items-center gap-3 py-1">
              <VolumeX size={16} aria-hidden="true" />
              <Slider
                value={muted ? 0 : volume}
                max={1}
                step={0.01}
                onChange={onVolumeChange}
                ariaLabel="Volumen"
                className="min-w-0 flex-1"
              />
              <Volume2 size={16} aria-hidden="true" />
            </div>
          </Menu>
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

        <div className="grid w-full shrink-0 grid-cols-[1fr_auto_1fr] items-center px-3 sm:px-6">
          <Button className="justify-self-start" icon={<Shuffle size={20} />} aria-label="Shuffle" aria-pressed={shuffle} onClick={onToggleShuffle} disabled={!track} tint={shuffle ? '#ff375f' : undefined} variant="glass" size="lg" />
          <div className="flex items-center gap-3 sm:gap-6">
            <Button icon={<SkipBack size={24} />} aria-label="Anterior" onClick={onPrev} disabled={!track} variant="glass" size="lg" />
            <GlassPlayButton
              size={76}
              isPlaying={isPlaying}
              onClick={onTogglePlay}
              disabled={!track}
            />
            <Button icon={<SkipForward size={24} />} aria-label="Siguiente" onClick={onNext} disabled={!track} variant="glass" size="lg" />
          </div>
          <Button
            className="justify-self-end"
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

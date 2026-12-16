import { Music2, Play, Plus, Radio, Sparkles } from 'lucide-react';
import { Button, Glass } from 'glisse';
import type { Track } from '../types';
import { AlbumArtwork } from './AlbumArtwork';

interface MobileLandingProps {
  mode: 'home' | 'radio';
  tracks: Track[];
  libraryReady: boolean;
  onPlayTrack: (index: number) => void;
  onAddRequest: () => void;
}

export function MobileLanding({ mode, tracks, libraryReady, onPlayTrack, onAddRequest }: MobileLandingProps) {
  const isRadio = mode === 'radio';
  const title = isRadio ? 'Radio' : 'Inicio';

  return (
    <div className="px-5 pb-44 pt-10">
      <header className="mb-6 flex items-end justify-between">
        <div className="flex min-w-0 items-center gap-3">
          <img src="/music-logo.png" alt="" className="h-10 w-10 shrink-0 rounded-xl object-cover" />
          <div>
            <p className="mb-1 text-xs font-semibold uppercase tracking-[0.16em] text-neutral-500 dark:text-white/55">
              Tu espacio musical
            </p>
            <h1 className="text-4xl font-bold tracking-tight text-neutral-950 dark:text-white">{title}</h1>
          </div>
        </div>
        <Button
          icon={<Plus size={20} />}
          aria-label="Agregar música"
          onClick={onAddRequest}
          disabled={!libraryReady}
          variant="glass"
          size="lg"
        />
      </header>

      <Glass variant="regular" className="relative isolate overflow-hidden rounded-[30px] p-5" style={{ borderRadius: 30 }}>
        <div className="pointer-events-none absolute -right-10 -top-10 -z-10 h-48 w-48 rounded-full bg-rose-500/25 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-16 -left-8 -z-10 h-40 w-40 rounded-full bg-violet-500/20 blur-3xl" />
        <div className="flex items-center gap-2 text-rose-500">
          {isRadio ? <Radio size={16} /> : <Sparkles size={16} />}
          <span className="text-[10px] font-bold uppercase tracking-[0.16em]">
            {isRadio ? 'Solo tu colección' : 'Música en este dispositivo'}
          </span>
        </div>
        <h2 className="mt-4 max-w-[16ch] text-3xl font-bold leading-tight tracking-tight text-neutral-950 dark:text-white">
          {isRadio ? 'Una estación hecha con tus canciones' : 'Tu música. A tu manera.'}
        </h2>
        <p className="mt-2 max-w-[34ch] text-sm leading-relaxed text-neutral-700 dark:text-white/70">
          {isRadio
            ? 'Reproduce y mezcla las pistas que ya guardaste en tu biblioteca.'
            : 'Escucha tus archivos favoritos y lleva tu biblioteca contigo.'}
        </p>
        <Button
          onClick={() => (tracks.length > 0 ? onPlayTrack(0) : onAddRequest())}
          disabled={!libraryReady}
          className="mt-5"
          variant="filled"
          tint="#ff375f"
          size="lg"
          style={{ borderRadius: 999 }}
          icon={tracks.length > 0 ? <Play size={16} fill="currentColor" /> : <Plus size={17} />}
        >
          {tracks.length > 0 ? 'Reproducir colección' : 'Agregar música'}
        </Button>
      </Glass>

      <section className="mt-8">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-xl font-bold tracking-tight text-neutral-950 dark:text-white">
            {isRadio ? 'Tu punto de partida' : 'Añadidas recientemente'}
          </h2>
          <Music2 size={18} className="text-neutral-500 dark:text-white/55" />
        </div>
        {tracks.length === 0 ? (
          <button
            type="button"
            onClick={onAddRequest}
            className="w-full rounded-2xl border border-black/10 bg-black/[0.03] px-4 py-4 text-left text-sm text-neutral-600 transition hover:bg-black/[0.06] dark:border-white/10 dark:bg-white/[0.04] dark:text-white/65 dark:hover:bg-white/[0.08]"
          >
            Tu música aparecerá aquí cuando agregues archivos de audio.
          </button>
        ) : (
          <div className="space-y-1">
            {tracks.slice(0, 4).map((track, index) => (
              <button
                type="button"
                key={track.id}
                onClick={() => onPlayTrack(index)}
                className="flex w-full items-center gap-3 rounded-2xl p-2 text-left transition hover:bg-black/[0.05] dark:hover:bg-white/[0.07]"
              >
                <AlbumArtwork title={track.title} artist={track.artist} className="h-12 w-12 shrink-0 rounded-xl" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold text-neutral-950 dark:text-white">{track.title}</span>
                  <span className="block truncate text-xs text-neutral-600 dark:text-white/60">{track.artist}</span>
                </span>
                <Play size={16} className="mr-2 text-neutral-500 dark:text-white/60" />
              </button>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

import { useEffect, useMemo, useRef } from 'react';
import { ChevronRight, Moon, Music, Play, Plus, Search, Sun, Trash2, Wifi, WifiOff } from 'lucide-react';
import { Button, Glass } from 'glisse';
import type { LibraryFilter, Track } from '../types';
import { AlbumArtwork } from './AlbumArtwork';
import { LIBRARY_FILTERS } from './Sidebar';

const T1 = 'text-neutral-900 dark:text-white';
const T3 = 'text-[#46464b] dark:text-white/85';
const INSET = 'bg-black/[0.04] dark:bg-black/[0.20]';
const HAIR = 'border-black/[0.06] dark:border-white/[0.14]';
const RING = 'outline-none focus-visible:ring-2 focus-visible:ring-sky-700 dark:focus-visible:ring-sky-200';

const FILTER_TITLES: Record<LibraryFilter, string> = {
  playlists: 'Tus Playlists',
  artists: 'Artistas en Biblioteca',
  albums: 'Álbumes locales',
  songs: 'Todas las Canciones',
};

const ARTIST_IMAGE =
  'https://images.unsplash.com/photo-1706101299176-292d8c5e470e?w=1600&q=80&auto=format&fit=crop';

interface TrackListProps {
  tracks: Track[];
  filter: LibraryFilter;
  counts: Record<LibraryFilter, number>;
  onFilterChange: (filter: LibraryFilter) => void;
  query: string;
  currentIndex: number;
  isPlaying: boolean;
  onPlayTrack: (index: number) => void;
  onRemoveTrack: (index: number) => void;
  onAddRequest: () => void;
  onQueryChange: (query: string) => void;
  libraryReady: boolean;
  storageError: string | null;
  mobileLayout?: boolean;
  showSearch?: boolean;
  theme?: 'light' | 'dark';
  onToggleTheme?: () => void;
  isOffline?: boolean;
  onToggleOffline?: () => void;
}

export function TrackList({
  tracks,
  filter,
  counts,
  onFilterChange,
  query,
  currentIndex,
  isPlaying,
  onPlayTrack,
  onRemoveTrack,
  onAddRequest,
  onQueryChange,
  libraryReady,
  storageError,
  mobileLayout = false,
  showSearch = true,
  theme = 'dark',
  onToggleTheme,
  isOffline = false,
  onToggleOffline,
}: TrackListProps) {
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (mobileLayout && showSearch) searchInputRef.current?.focus();
  }, [mobileLayout, showSearch]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    const result: { track: Track; index: number }[] = [];
    if (!q) {
      tracks.forEach((track, index) => result.push({ track, index }));
      return result;
    }
    tracks.forEach((track, index) => {
      const matches =
        track.title.toLowerCase().includes(q) ||
        track.artist.toLowerCase().includes(q) ||
        track.album.toLowerCase().includes(q);
      if (matches) result.push({ track, index });
    });
    return result;
  }, [tracks, query]);

  const isCurrent = (index: number) => index === currentIndex;

  const renderRow = ({ track, index }: { track: Track; index: number }) => {
    const current = isCurrent(index);
    const showEq = current && isPlaying;
    return (
      <div
        key={track.id}
        className={`group w-full flex items-center justify-between gap-3 p-2 pr-3 rounded-[28px] border transition-colors duration-150 ${
          current
            ? `bg-black/[0.05] dark:bg-black/[0.20] ${HAIR}`
            : 'border-transparent hover:bg-black/[0.04] dark:hover:bg-black/[0.14]'
        }`}
      >
        <button
          type="button"
          aria-current={current ? 'true' : undefined}
          onClick={() => onPlayTrack(index)}
          className={`flex min-w-0 flex-1 items-center gap-3 rounded-full text-left outline-none ${RING}`}
        >
          <div className={`w-10 h-10 shrink-0 rounded-full flex items-center justify-center ${INSET}`}>
            {showEq ? (
              <span className="flex items-end gap-[3px] h-4">
                <span className="w-1 h-4 rounded-full bg-rose-500 animate-bounce motion-reduce:animate-none" />
                <span
                  className="w-1 h-2.5 rounded-full bg-rose-500 animate-bounce motion-reduce:animate-none"
                  style={{ animationDelay: '75ms' }}
                />
                <span
                  className="w-1 h-3.5 rounded-full bg-rose-500 animate-bounce motion-reduce:animate-none"
                  style={{ animationDelay: '150ms' }}
                />
              </span>
            ) : (
              <AlbumArtwork title={track.title} artist={track.artist} className="h-full w-full rounded-full" />
            )}
          </div>
          <span className="min-w-0">
            <span className={`block text-sm font-medium truncate ${current ? 'text-rose-700 dark:text-rose-300' : T1}`}>
              {track.title}
            </span>
            <span className={`block text-xs truncate mt-0.5 ${T3}`}>
              {track.artist} — {track.album}
            </span>
          </span>
        </button>
        <Button
          icon={<Trash2 size={14} />}
          className={`shrink-0 opacity-100 md:opacity-0 md:group-hover:opacity-100 focus-visible:opacity-100 ${RING}`}
          aria-label="Quitar canción"
          variant="glass"
          destructive
          size="lg"
          onClick={(e) => {
            e.stopPropagation();
            onRemoveTrack(index);
          }}
        />
      </div>
    );
  };

  return (
    <div className={`mx-auto w-full max-w-6xl px-4 md:px-10 ${mobileLayout ? 'pb-44 pt-8 md:pb-40 md:pt-10' : 'pb-40 pt-20 md:pt-10'}`}>
      {!libraryReady && (
        <p className="mb-4 rounded-2xl border border-black/[0.06] dark:border-white/[0.14] bg-black/[0.04] dark:bg-black/[0.20] px-4 py-3 text-sm text-neutral-800 dark:text-white/85" role="status">
          Cargando tu biblioteca guardada…
        </p>
      )}
      {storageError && (
        <p className="mb-4 rounded-2xl border border-amber-700/20 bg-amber-500/10 px-4 py-3 text-sm text-amber-950 dark:text-amber-100" role="alert">
          No se pudo guardar o cargar toda tu biblioteca en este dispositivo: {storageError}
        </p>
      )}
      {mobileLayout && (
        <header className="mb-5 flex items-center justify-between md:hidden">
          <div className="flex min-w-0 items-center gap-3">
            <img src="/music-logo.png" alt="" className="h-10 w-10 shrink-0 rounded-xl object-cover" />
            <h1 className="text-4xl font-bold tracking-tight text-neutral-950 dark:text-white">Biblioteca</h1>
          </div>
          <div className="flex items-center gap-1">
            <Button icon={<Plus size={19} />} aria-label="Agregar canciones" onClick={onAddRequest} disabled={!libraryReady} variant="glass" size="lg" />
            <Button icon={theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />} aria-label="Cambiar tema" onClick={onToggleTheme} variant="glass" size="lg" />
            <Button icon={isOffline ? <WifiOff size={18} /> : <Wifi size={18} />} aria-label="Modo sin conexión" aria-pressed={isOffline} onClick={onToggleOffline} variant="glass" size="lg" />
          </div>
        </header>
      )}
      {mobileLayout && !showSearch && (
        <nav className="mb-7 md:hidden" aria-label="Secciones de biblioteca">
          {LIBRARY_FILTERS.map(({ key, label, icon: Icon }) => (
            <button
              key={key}
              type="button"
              onClick={() => onFilterChange(key)}
              aria-current={filter === key ? 'page' : undefined}
              className="flex w-full items-center gap-4 border-b border-black/10 py-4 text-left dark:border-white/10"
            >
              <Icon size={22} className="shrink-0 text-rose-500" strokeWidth={2.2} />
              <span className="flex-1 text-[17px] font-medium text-neutral-900 dark:text-white">{label}</span>
              <span className="font-mono text-xs tabular-nums text-neutral-500 dark:text-white/45">{counts[key]}</span>
              <ChevronRight size={20} className="shrink-0 text-neutral-400 dark:text-white/35" />
            </button>
          ))}
        </nav>
      )}
      {mobileLayout && tracks.length > 0 && !showSearch && (
        <h2 className="mb-3 text-xl font-bold tracking-tight text-neutral-950 dark:text-white md:hidden">Añadidas recientemente</h2>
      )}
      <div className={`${mobileLayout ? 'hidden md:block' : ''} relative mb-6 overflow-hidden rounded-[40px] border ${HAIR}`}>
        <img
          src={ARTIST_IMAGE}
          alt=""
          crossOrigin="anonymous"
          width={1600}
          height={900}
          className="block h-56 w-full object-cover md:h-72"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-(--ui-field) to-transparent" />
        <div className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-4 p-4">
          <div className="min-w-0 pl-2">
            <span className={`mb-2 block text-[10px] font-bold uppercase tracking-[0.15em] ${T3}`}>Biblioteca</span>
            <h2 className={`text-4xl font-semibold tracking-[-0.04em] md:text-5xl ${T1}`}>{FILTER_TITLES[filter]}</h2>
          </div>
          <button
            type="button"
            disabled={tracks.length === 0}
            className={`flex h-12 shrink-0 items-center gap-2 rounded-full bg-neutral-900 px-6 text-white transition-all duration-150 hover:bg-neutral-800 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 dark:bg-white dark:text-black/85 dark:hover:bg-white/90 ${RING}`}
            onClick={() => onPlayTrack(0)}
          >
            <Play size={16} />
            <span className="text-xs font-semibold uppercase tracking-wider">Reproducir</span>
          </button>
        </div>
      </div>
      <div className="relative">
        <div>
          {mobileLayout && showSearch && (
            <h2 className="mb-4 text-xl font-bold tracking-tight text-neutral-950 dark:text-white md:hidden">Buscar en tu biblioteca</h2>
          )}
          {mobileLayout && tracks.length > 0 && !showSearch && (
            <h2 className="mb-3 hidden text-xl font-bold tracking-tight text-neutral-950 dark:text-white md:block">Canciones</h2>
          )}
          <div className={`relative mb-6 ${mobileLayout && !showSearch ? 'hidden md:block' : ''}`}>
            <Search className="absolute left-4 top-3.5 w-4 h-4 text-[#46464b] dark:text-white/70" />
            <input
              ref={searchInputRef}
              type="text"
              value={query}
              onChange={(e) => onQueryChange(e.target.value)}
              placeholder="Buscar en la biblioteca…"
              aria-label="Buscar en la biblioteca"
              className={`h-12 w-full rounded-full pl-12 pr-5 text-[15px] ${INSET} border border-black/[0.10] dark:border-white/[0.18] ${T1} placeholder:text-[#46464b] dark:placeholder:text-white/70 ${RING}`}
            />
          </div>

          {visible.length === 0 && libraryReady ? (
            <Glass variant="regular" className="mx-auto max-w-md text-center" style={{ borderRadius: 28, padding: 12 }}>
              <div className="w-14 h-14 rounded-full bg-black/[0.04] dark:bg-black/[0.20] flex items-center justify-center mx-auto">
                <Music className="w-7 h-7 text-[#46464b] dark:text-white/85" />
              </div>
              {tracks.length === 0 ? (
                <>
                  <p className={`text-sm font-semibold mt-4 ${T1}`}>No hay música en tu biblioteca</p>
                  <p className={`text-xs mt-2 ${T3}`}>Agrega archivos de audio con el botón + o arrástralos aquí. Se guardarán en este dispositivo.</p>
                  <button
                    type="button"
                    className={`mt-4 w-full h-12 rounded-full ${INSET} border ${HAIR} ${T3} hover:text-neutral-900 dark:hover:text-white hover:bg-black/[0.06] dark:hover:bg-white/[0.08] text-xs font-semibold uppercase tracking-wider ${RING}`}
                    onClick={onAddRequest}
                    disabled={!libraryReady}
                  >
                    Seleccionar archivos de audio
                  </button>
                </>
              ) : (
                <>
                  <p className={`text-sm font-semibold mt-4 ${T1}`}>No encontramos canciones con esa búsqueda</p>
                  <p className={`text-xs mt-2 ${T3}`}>Prueba con otro título, artista o álbum.</p>
                  <Button
                    className="mt-4"
                    onClick={() => onQueryChange('')}
                    variant="glass"
                    size="lg"
                  >
                    Limpiar búsqueda
                  </Button>
                </>
              )}
            </Glass>
          ) : visible.length > 0 ? (
            <div className="space-y-1">
              {visible.map(({ track, index }) => renderRow({ track, index }))}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

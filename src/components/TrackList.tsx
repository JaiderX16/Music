import { useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { ChevronLeft, ChevronRight, Heart, ListMusic, ListMinus, ListPlus, Moon, Music, Play, Plus, Search, Sun, Trash2 } from 'lucide-react';
import { Button, Glass, Input, Menu, Modal } from 'glisse';
import type { LibraryFilter, Playlist, Track } from '../types';
import { AlbumArtwork } from './AlbumArtwork';
import { LIBRARY_FILTERS } from './Sidebar';

const T1 = 'text-neutral-900 dark:text-white';
const T3 = 'text-[#46464b] dark:text-white/85';
const INSET = 'bg-black/[0.04] dark:bg-black/[0.20]';
const HAIR = 'border-black/[0.06] dark:border-white/[0.14]';
const RING = 'outline-none focus-visible:ring-2 focus-visible:ring-sky-700 dark:focus-visible:ring-sky-200';

function DeleteConfirmationMenu({
  triggerLabel,
  message,
  confirmLabel,
  confirmAriaLabel,
  onConfirm,
  className,
}: {
  triggerLabel: string;
  message: string;
  confirmLabel: string;
  confirmAriaLabel: string;
  onConfirm: () => void;
  className?: string;
}) {
  return (
    <Menu
      aria-label={triggerLabel}
      icon={<Trash2 size={16} />}
      className={`delete-confirmation-menu ${className ?? ''}`}
    >
      <div className="space-y-3 p-1">
        <p className="text-sm leading-5 text-neutral-800 dark:text-white/90">{message}</p>
        <Button
          aria-label={confirmAriaLabel}
          tint="#ff375f"
          size="lg"
          className="w-full"
          onClick={onConfirm}
        >
          {confirmLabel}
        </Button>
      </div>
    </Menu>
  );
}

const FILTER_TITLES: Record<LibraryFilter, string> = {
  playlists: 'Tus Playlists',
  favorites: 'Tus Favoritos',
  artists: 'Artistas en Biblioteca',
  albums: 'Álbumes locales',
  songs: 'Todas las Canciones',
};

const ARTIST_IMAGE =
  'https://images.unsplash.com/photo-1706101299176-292d8c5e470e?w=1600&q=80&auto=format&fit=crop';

interface LibraryEntry {
  track: Track;
  index: number;
  title: string;
  subtitle: string;
  songCount: number;
  searchText: string;
}

interface TrackListProps {
  tracks: Track[];
  playlists: Playlist[];
  filter: LibraryFilter;
  selectedPlaylistId: string | null;
  onSelectPlaylist: (playlistId: string | null) => void;
  onCreatePlaylist: (name: string) => Promise<Playlist | null>;
  onDeletePlaylist: (playlistId: string) => void;
  onAddTrackToPlaylist: (playlistId: string, trackId: string) => void;
  onRemoveTrackFromPlaylist: (playlistId: string, trackId: string) => void;
  onPlayPlaylist: (trackIds: string[], startTrackId?: string) => void;
  onToggleFavorite: (trackId: string) => void;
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
}

export function TrackList({
  tracks,
  playlists,
  filter,
  selectedPlaylistId,
  onSelectPlaylist,
  onCreatePlaylist,
  onDeletePlaylist,
  onAddTrackToPlaylist,
  onRemoveTrackFromPlaylist,
  onPlayPlaylist,
  onToggleFavorite,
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
}: TrackListProps) {
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [playlistDialogOpen, setPlaylistDialogOpen] = useState(false);
  const [playlistName, setPlaylistName] = useState('');
  const [playlistError, setPlaylistError] = useState<string | null>(null);
  const [seedTrackId, setSeedTrackId] = useState<string | null>(null);
  const [addingToPlaylist, setAddingToPlaylist] = useState(false);

  useEffect(() => {
    if (mobileLayout && showSearch) searchInputRef.current?.focus();
  }, [mobileLayout, showSearch]);

  const activeFilter = mobileLayout && showSearch ? 'songs' : filter;

  const visible = useMemo<LibraryEntry[]>(() => {
    const q = query.trim().toLowerCase();
    if (activeFilter === 'playlists') return [];

    if (activeFilter === 'songs' || activeFilter === 'favorites') {
      return tracks.flatMap((track, index) => {
        const searchText = `${track.title} ${track.artist} ${track.album}`.toLowerCase();
        return (activeFilter !== 'favorites' || track.isFavorite) && searchText.includes(q)
          ? [{ track, index, title: track.title, subtitle: `${track.artist} — ${track.album}`, songCount: 1, searchText }]
          : [];
      });
    }

    const groups = new Map<string, LibraryEntry>();
    tracks.forEach((track, index) => {
      const title = activeFilter === 'artists' ? track.artist : track.album;
      const key = activeFilter === 'artists'
        ? title.trim().toLowerCase()
        : `${track.artist.trim().toLowerCase()}|${title.trim().toLowerCase()}`;
      const existing = groups.get(key);
      if (existing) {
        existing.songCount += 1;
        existing.searchText += ` ${track.title} ${track.artist} ${track.album}`.toLowerCase();
      } else {
        groups.set(key, {
          track,
          index,
          title,
          subtitle: activeFilter === 'artists' ? '' : track.artist,
          songCount: 1,
          searchText: `${title} ${track.title} ${track.artist} ${track.album}`.toLowerCase(),
        });
      }
    });
    return [...groups.values()]
      .map((entry) => ({
        ...entry,
        subtitle: activeFilter === 'artists'
          ? `${entry.songCount} ${entry.songCount === 1 ? 'canción' : 'canciones'}`
          : `${entry.subtitle} · ${entry.songCount} ${entry.songCount === 1 ? 'canción' : 'canciones'}`,
      }))
      .filter((entry) => entry.searchText.includes(q));
  }, [tracks, activeFilter, query]);

  const isCurrent = (index: number) => index === currentIndex;

  const selectedPlaylist = playlists.find((playlist) => playlist.id === selectedPlaylistId) ?? null;
  const playlistEntries = selectedPlaylist?.trackIds.flatMap((trackId) => {
    const index = tracks.findIndex((track) => track.id === trackId);
    const track = tracks[index];
    return index < 0 || !track ? [] : [{ track, index }];
  }) ?? [];
  const addableTracks = selectedPlaylist
    ? tracks.flatMap((track, index) => selectedPlaylist.trackIds.includes(track.id) ? [] : [{ track, index }])
    : [];

  const openPlaylistDialog = (trackId: string | null = null) => {
    setPlaylistName('');
    setPlaylistError(null);
    setSeedTrackId(trackId);
    setPlaylistDialogOpen(true);
  };

  const submitPlaylist = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const name = playlistName.trim();
    if (!name) return;
    const playlist = await onCreatePlaylist(name);
    if (!playlist) {
      setPlaylistError('No se pudo guardar la playlist. Revisa el almacenamiento del navegador e inténtalo de nuevo.');
      return;
    }
    if (seedTrackId) onAddTrackToPlaylist(playlist.id, seedTrackId);
    onSelectPlaylist(playlist.id);
    setAddingToPlaylist(false);
    setPlaylistDialogOpen(false);
  };

  const renderRow = ({
    track,
    index,
    playlistId,
    addToPlaylistId,
    playlistTrackIds,
  }: {
    track: Track;
    index: number;
    playlistId?: string;
    addToPlaylistId?: string;
    playlistTrackIds?: string[];
  }) => {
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
          onClick={() => playlistTrackIds ? onPlayPlaylist(playlistTrackIds, track.id) : onPlayTrack(index)}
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
        <div className="flex shrink-0 items-center gap-1">
          <Button
            icon={<Heart size={16} fill={track.isFavorite ? 'currentColor' : 'none'} />}
            aria-label={track.isFavorite ? `Quitar ${track.title} de favoritos` : `Agregar ${track.title} a favoritos`}
            aria-pressed={track.isFavorite}
            tint={track.isFavorite ? '#ff375f' : undefined}
            variant="glass"
            size="lg"
            onClick={(event) => {
              event.stopPropagation();
              onToggleFavorite(track.id);
            }}
          />
          {addToPlaylistId ? (
            <Button
              icon={<Plus size={16} />}
              aria-label={`Agregar ${track.title} a esta playlist`}
              variant="glass"
              size="lg"
              onClick={() => onAddTrackToPlaylist(addToPlaylistId, track.id)}
            />
          ) : playlistId ? (
            <Button
              icon={<ListMinus size={16} />}
              aria-label={`Quitar ${track.title} de la playlist`}
              variant="glass"
              destructive
              size="lg"
              onClick={() => onRemoveTrackFromPlaylist(playlistId, track.id)}
            />
          ) : (
            <>
              {playlists.length > 0 ? (
                <Menu
                  aria-label={`Agregar ${track.title} a una playlist`}
                  icon={<ListPlus size={16} />}
                >
                  <div className="min-w-52 space-y-1 p-2">
                    <p className="px-2 py-1 text-xs font-semibold text-neutral-500 dark:text-white/60">Agregar a playlist</p>
                    {playlists.map((playlist) => (
                      <button
                        key={playlist.id}
                        type="button"
                        disabled={playlist.trackIds.includes(track.id)}
                        onClick={() => onAddTrackToPlaylist(playlist.id, track.id)}
                        className="flex w-full items-center gap-2 rounded-xl px-2 py-2 text-left text-sm text-neutral-900 hover:bg-black/5 disabled:opacity-40 dark:text-white dark:hover:bg-white/10"
                      >
                        <ListMusic size={15} />
                        <span className="truncate">{playlist.name}</span>
                      </button>
                    ))}
                  </div>
                </Menu>
              ) : (
                <Button
                  icon={<ListPlus size={16} />}
                  aria-label={`Crear playlist con ${track.title}`}
                  variant="glass"
                  size="lg"
                  onClick={() => openPlaylistDialog(track.id)}
                />
              )}
              <DeleteConfirmationMenu
                triggerLabel={`Quitar ${track.title} de la biblioteca`}
                message={`"${track.title}" se eliminará de este dispositivo y de las playlists que la contienen. No podrás recuperar el archivo.`}
                confirmLabel="Eliminar canción"
                confirmAriaLabel={`Confirmar eliminación de ${track.title}`}
                onConfirm={() => onRemoveTrack(index)}
                className="opacity-100 md:opacity-0 md:group-hover:opacity-100 focus-within:opacity-100"
              />
            </>
          )}
        </div>
      </div>
    );
  };

  const renderGroup = (entry: LibraryEntry) => {
    const current = isCurrent(entry.index);
    return (
      <button
        key={`${activeFilter}-${entry.title}-${entry.track.artist}`}
        type="button"
        aria-current={current ? 'true' : undefined}
        onClick={() => onPlayTrack(entry.index)}
        className={`flex w-full items-center gap-3 rounded-[28px] border p-2 text-left transition-colors ${
          current ? `bg-black/[0.05] dark:bg-black/[0.20] ${HAIR}` : 'border-transparent hover:bg-black/[0.04] dark:hover:bg-black/[0.14]'
        } ${RING}`}
      >
        <AlbumArtwork title={entry.title} artist={entry.track.artist} className="h-12 w-12 shrink-0 rounded-full" />
        <span className="min-w-0 flex-1">
          <span className={`block truncate text-sm font-medium ${current ? 'text-rose-700 dark:text-rose-300' : T1}`}>
            {entry.title}
          </span>
          <span className={`mt-0.5 block truncate text-xs ${T3}`}>{entry.subtitle}</span>
        </span>
        <Play size={16} className="mr-3 shrink-0 text-neutral-500 dark:text-white/60" />
      </button>
    );
  };

  const playlistView = selectedPlaylist ? (
    <section className="mt-6 space-y-4">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-3">
          <Button
            icon={<ChevronLeft size={18} />}
            aria-label="Volver a playlists"
            variant="glass"
            size="lg"
            onClick={() => {
              onSelectPlaylist(null);
              setAddingToPlaylist(false);
            }}
          />
          <h2 className="min-w-0 truncate text-2xl font-bold tracking-tight text-neutral-950 dark:text-white">
            {selectedPlaylist.name}
          </h2>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            icon={addingToPlaylist ? <ChevronLeft size={16} /> : <Plus size={16} />}
            variant="glass"
            size="lg"
            onClick={() => setAddingToPlaylist((adding) => !adding)}
          >
            {addingToPlaylist ? 'Listo' : 'Añadir canciones'}
          </Button>
          <Button
            icon={<Play size={16} />}
            variant="filled"
            tint="#ff375f"
            size="lg"
            disabled={playlistEntries.length === 0}
            onClick={() => onPlayPlaylist(selectedPlaylist.trackIds)}
          >
            Reproducir
          </Button>
          <DeleteConfirmationMenu
            triggerLabel={`Eliminar playlist ${selectedPlaylist.name}`}
            message="Esta playlist se eliminará de tu biblioteca. Sus canciones seguirán en tu colección. No podrás recuperarla."
            confirmLabel="Eliminar playlist"
            confirmAriaLabel={`Confirmar eliminación de la playlist ${selectedPlaylist.name}`}
            onConfirm={() => onDeletePlaylist(selectedPlaylist.id)}
          />
        </div>
      </header>

      {addingToPlaylist ? (
        <div className="space-y-2">
          <p className={`px-2 text-sm ${T3}`}>Elige canciones de tu biblioteca para añadirlas.</p>
          {addableTracks.length > 0 ? (
            addableTracks.map(({ track, index }) => renderRow({ track, index, addToPlaylistId: selectedPlaylist.id }))
          ) : tracks.length > 0 ? (
            <p className={`rounded-2xl px-4 py-6 text-center text-sm ${T3}`}>Todas las canciones ya están en esta playlist.</p>
          ) : (
            <div className="rounded-2xl border border-black/10 p-5 text-center dark:border-white/10">
              <p className={`text-sm ${T3}`}>Primero agrega canciones a tu biblioteca.</p>
              <Button className="mt-3" icon={<Plus size={16} />} variant="glass" size="lg" onClick={onAddRequest}>
                Importar canciones
              </Button>
            </div>
          )}
        </div>
      ) : playlistEntries.length > 0 ? (
        <div className="space-y-1">
          {playlistEntries.map(({ track, index }) => renderRow({
            track,
            index,
            playlistId: selectedPlaylist.id,
            playlistTrackIds: selectedPlaylist.trackIds,
          }))}
        </div>
      ) : (
        <div className="rounded-2xl border border-black/10 p-6 text-center dark:border-white/10">
          <p className={`text-sm ${T3}`}>Esta playlist todavía está vacía.</p>
          <Button className="mt-3" icon={<Plus size={16} />} variant="glass" size="lg" onClick={() => setAddingToPlaylist(true)}>
            Añadir canciones
          </Button>
        </div>
      )}
    </section>
  ) : (
    <section className="mt-6 space-y-3">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-xl font-bold tracking-tight text-neutral-950 dark:text-white">Mis playlists</h2>
        <Button icon={<Plus size={16} />} variant="filled" tint="#ff375f" size="lg" onClick={() => openPlaylistDialog()}>
          Crear playlist
        </Button>
      </div>
      {playlists.length === 0 ? (
        <div className="rounded-2xl border border-black/10 p-6 text-center dark:border-white/10">
          <ListMusic className="mx-auto h-8 w-8 text-rose-500" />
          <p className={`mt-3 text-sm font-semibold ${T1}`}>Aún no hay playlists</p>
          <p className={`mt-1 text-sm ${T3}`}>Crea una playlist y añade tus canciones favoritas.</p>
        </div>
      ) : (
        <div className="space-y-2">
          {playlists.map((playlist) => (
            <div key={playlist.id} className={`flex items-center gap-2 rounded-2xl border p-2 ${HAIR} ${INSET}`}>
              <button
                type="button"
                aria-label={`Abrir playlist ${playlist.name}`}
                onClick={() => {
                  onSelectPlaylist(playlist.id);
                  setAddingToPlaylist(false);
                }}
                className={`flex min-w-0 flex-1 items-center gap-3 rounded-xl p-2 text-left ${RING}`}
              >
                <ListMusic className="h-5 w-5 shrink-0 text-rose-500" />
                <span className={`truncate text-sm font-semibold ${T1}`}>{playlist.name}</span>
              </button>
              <Button
                icon={<Play size={16} />}
                aria-label={`Reproducir playlist ${playlist.name}`}
                variant="glass"
                size="lg"
                disabled={playlist.trackIds.length === 0}
                onClick={() => onPlayPlaylist(playlist.trackIds)}
              />
              <DeleteConfirmationMenu
                triggerLabel={`Eliminar playlist ${playlist.name}`}
                message="Esta playlist se eliminará de tu biblioteca. Sus canciones seguirán en tu colección. No podrás recuperarla."
                confirmLabel="Eliminar playlist"
                confirmAriaLabel={`Confirmar eliminación de la playlist ${playlist.name}`}
                onConfirm={() => onDeletePlaylist(playlist.id)}
              />
            </div>
          ))}
        </div>
      )}
    </section>
  );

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
          <div className="min-w-0">
            <h1 className="text-4xl font-bold tracking-tight text-neutral-950 dark:text-white">Biblioteca</h1>
          </div>
          <div className="flex items-center gap-1">
            <Button icon={<Plus size={19} />} aria-label="Agregar canciones" onClick={onAddRequest} disabled={!libraryReady} variant="glass" size="lg" />
            <Button icon={theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />} aria-label="Cambiar tema" onClick={onToggleTheme} variant="glass" size="lg" />
          </div>
        </header>
      )}
      {mobileLayout && !showSearch && !selectedPlaylist && (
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
              <ChevronRight size={20} className="shrink-0 text-neutral-400 dark:text-white/35" />
            </button>
          ))}
        </nav>
      )}
      {mobileLayout && tracks.length > 0 && !showSearch && !selectedPlaylist && (
        <h2 className="mb-3 text-xl font-bold tracking-tight text-neutral-950 dark:text-white md:hidden">
          {filter === 'songs' ? 'Añadidas recientemente' : FILTER_TITLES[filter]}
        </h2>
      )}
      {activeFilter !== 'playlists' && (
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
            <h2 className={`text-4xl font-semibold tracking-[-0.04em] md:text-5xl ${T1}`}>{FILTER_TITLES[activeFilter]}</h2>
          </div>
          <button
            type="button"
            disabled={visible.length === 0}
            className={`flex h-12 shrink-0 items-center gap-2 rounded-full bg-neutral-900 px-6 text-white transition-all duration-150 hover:bg-neutral-800 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 dark:bg-white dark:text-black/85 dark:hover:bg-white/90 ${RING}`}
            onClick={() => {
              const firstEntry = visible[0];
              if (firstEntry) onPlayTrack(firstEntry.index);
            }}
          >
            <Play size={16} />
            <span className="text-xs font-semibold uppercase tracking-wider">Reproducir</span>
          </button>
        </div>
      </div>
      )}
      {activeFilter === 'playlists' ? playlistView : <div className="relative">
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
              ) : activeFilter === 'favorites' && !query.trim() ? (
                <>
                  <p className={`text-sm font-semibold mt-4 ${T1}`}>Aún no tienes favoritos</p>
                  <p className={`text-xs mt-2 ${T3}`}>Pulsa el corazón de una canción para guardarla aquí.</p>
                  <Button className="mt-4" onClick={() => onFilterChange('songs')} variant="glass" size="lg">
                    Ver canciones
                  </Button>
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
              {visible.map((entry) => (activeFilter === 'songs' || activeFilter === 'favorites')
                ? renderRow({ track: entry.track, index: entry.index })
                : renderGroup(entry))}
            </div>
          ) : null}
        </div>
      </div>}
      <Modal open={playlistDialogOpen} onOpenChange={setPlaylistDialogOpen} size="lg">
        <Modal.Header>
          <Modal.Title>Crear playlist</Modal.Title>
          <Modal.Close aria-label="Cerrar" />
        </Modal.Header>
        <Modal.Body>
          <form id="create-playlist-form" onSubmit={submitPlaylist} className="space-y-2">
            <label htmlFor="playlist-name" className="block text-sm font-medium">Nombre</label>
            <Input
              id="playlist-name"
              autoFocus
              required
              maxLength={60}
              value={playlistName}
              onValueChange={setPlaylistName}
              className="w-full"
              style={{ maxWidth: 'none' }}
              placeholder="Mi playlist"
            />
            {playlistError && <p className="text-sm text-red-700 dark:text-red-300" role="alert">{playlistError}</p>}
          </form>
        </Modal.Body>
        <Modal.Footer>
          <Modal.Close type="button">Cancelar</Modal.Close>
          <Button
            type="submit"
            form="create-playlist-form"
            variant="filled"
            tint="#ff375f"
            disabled={!playlistName.trim()}
          >
            Crear
          </Button>
        </Modal.Footer>
      </Modal>
    </div>
  );
}

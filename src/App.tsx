import { useCallback, useRef, useState } from 'react';
import type { DragEvent } from 'react';
import { useAudioPlayer } from './hooks/useAudioPlayer';
import { useTheme } from './hooks/useTheme';
import type { LibraryFilter } from './types';
import { Sidebar } from './components/Sidebar';
import { TrackList } from './components/TrackList';
import { MiniPlayer } from './components/MiniPlayer';
import { FullPlayer } from './components/FullPlayer';
import { MobileLanding } from './components/MobileLanding';
import { MobileNavigation } from './components/MobileNavigation';
import type { MobileSection } from './components/MobileNavigation';
import { SidebarInset, SidebarProvider } from 'glisse';
import type { CSSProperties } from 'react';

export default function App() {
  const { theme, toggleTheme } = useTheme();
  const {
    tracks,
    playlists,
    currentIndex,
    isPlaying,
    isShuffle,
    repeatMode,
    volume,
    muted,
    currentTime,
    duration,
    libraryReady,
    storageError,
    playbackError,
    currentAnalysis,
    incomingAnalysis,
    djSettings,
    djStatus,
    updateDjSettings,
    addFiles,
    playTrack,
    playPlaylist,
    toggleFavorite,
    createPlaylist,
    removePlaylist,
    addTrackToPlaylist,
    removeTrackFromPlaylist,
    togglePlay,
    next,
    prev,
    seek,
    setVolume,
    toggleMute,
    toggleShuffle,
    cycleRepeat,
    removeTrack,
  } = useAudioPlayer();

  const [filter, setFilter] = useState<LibraryFilter>('songs');
  const [mobileSection, setMobileSection] = useState<MobileSection>('library');
  const [query, setQuery] = useState('');
  const [fullOpen, setFullOpen] = useState(false);
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const currentTrack = tracks[currentIndex] ?? null;

  const openFilePicker = useCallback(() => {
    if (!libraryReady) return;
    fileInputRef.current?.click();
  }, [libraryReady]);

  const changeMobileSection = useCallback((section: MobileSection) => {
    setQuery('');
    setMobileSection(section);
  }, []);

  const changeFilter = useCallback((nextFilter: LibraryFilter) => {
    setFilter(nextFilter);
    setSelectedPlaylistId(null);
  }, []);

  const handleDeletePlaylist = useCallback(async (playlistId: string) => {
    const deleted = await removePlaylist(playlistId);
    if (deleted) setSelectedPlaylistId((selectedId) => selectedId === playlistId ? null : selectedId);
  }, [removePlaylist]);

  const handleFiles = useCallback(
    (files: File[]) => {
      const audioFiles = files.filter((f) => f.type.includes('audio') || f.name.toLowerCase().endsWith('.mp3'));
      if (audioFiles.length > 0) addFiles(audioFiles);
    },
    [addFiles],
  );

  const handleDragOver = useCallback((e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
  }, []);

  const handleDrop = useCallback(
    (e: DragEvent<HTMLDivElement>) => {
      e.preventDefault();
      if (e.dataTransfer.files.length > 0) {
        handleFiles(Array.from(e.dataTransfer.files));
      }
    },
    [handleFiles],
  );

  return (
    <div
      className="relative min-h-screen bg-(--ui-field) text-neutral-900 dark:text-white"
      onDragOver={handleDragOver}
      onDrop={handleDrop}
    >
      <SidebarProvider
        style={{ '--lg-sidebar-width': '320px', '--lg-sidebar-inset': '16px' } as CSSProperties}
        breakpoint={768}
        shortcut={false}
      >
        <Sidebar
          filter={filter}
          onFilterChange={changeFilter}
          onAddRequest={openFilePicker}
          theme={theme}
          onToggleTheme={toggleTheme}
          libraryReady={libraryReady}
        />

        <SidebarInset className="min-h-screen min-w-0 flex-1 pb-[200px] md:pb-40 md:pl-4">
          <div className="md:hidden">
            {mobileSection === 'home' || mobileSection === 'radio' ? (
              <MobileLanding
                mode={mobileSection}
                tracks={tracks}
                libraryReady={libraryReady}
                onPlayTrack={playTrack}
                onAddRequest={openFilePicker}
              />
            ) : (
              <TrackList
                tracks={tracks}
                playlists={playlists}
                filter={filter}
                selectedPlaylistId={selectedPlaylistId}
                onSelectPlaylist={setSelectedPlaylistId}
                onCreatePlaylist={createPlaylist}
                onDeletePlaylist={handleDeletePlaylist}
                onAddTrackToPlaylist={addTrackToPlaylist}
                onRemoveTrackFromPlaylist={removeTrackFromPlaylist}
                onPlayPlaylist={playPlaylist}
                onToggleFavorite={toggleFavorite}
                onFilterChange={changeFilter}
                query={query}
                currentIndex={currentIndex}
                isPlaying={isPlaying}
                onPlayTrack={playTrack}
                onRemoveTrack={removeTrack}
                onAddRequest={openFilePicker}
                onQueryChange={setQuery}
                libraryReady={libraryReady}
                storageError={storageError}
                mobileLayout
                showSearch={mobileSection === 'search'}
                theme={theme}
                onToggleTheme={toggleTheme}
              />
            )}
          </div>
          <div className="hidden md:block">
            <TrackList
              tracks={tracks}
              playlists={playlists}
              filter={filter}
              selectedPlaylistId={selectedPlaylistId}
              onSelectPlaylist={setSelectedPlaylistId}
              onCreatePlaylist={createPlaylist}
              onDeletePlaylist={handleDeletePlaylist}
              onAddTrackToPlaylist={addTrackToPlaylist}
              onRemoveTrackFromPlaylist={removeTrackFromPlaylist}
              onPlayPlaylist={playPlaylist}
              onToggleFavorite={toggleFavorite}
              onFilterChange={changeFilter}
              query={query}
              currentIndex={currentIndex}
              isPlaying={isPlaying}
              onPlayTrack={playTrack}
              onRemoveTrack={removeTrack}
              onAddRequest={openFilePicker}
              onQueryChange={setQuery}
              libraryReady={libraryReady}
              storageError={storageError}
            />
          </div>
        </SidebarInset>

      <MiniPlayer
        track={currentTrack}
        isPlaying={isPlaying}
        currentTime={currentTime}
        duration={duration}
        volume={volume}
        muted={muted}
        shuffle={isShuffle}
        repeatMode={repeatMode}
        onTogglePlay={togglePlay}
        onNext={next}
        onPrev={prev}
        onToggleShuffle={toggleShuffle}
        onCycleRepeat={cycleRepeat}
        onOpenFull={() => setFullOpen(true)}
        onToggleMute={toggleMute}
        onVolumeChange={setVolume}
        onSeek={seek}
        djEnabled={djSettings.enabled}
        djStatus={djStatus}
      />

      {playbackError && (
        <p
          className="ignore-capture fixed bottom-[calc(174px+env(safe-area-inset-bottom))] left-4 right-4 z-40 mx-auto max-w-4xl rounded-2xl border border-amber-700/20 bg-amber-500/95 px-4 py-3 text-sm text-amber-950 shadow-lg md:bottom-24 md:left-[352px] md:right-4"
          role="alert"
        >
          {playbackError}
        </p>
      )}

      <MobileNavigation
        active={mobileSection}
        onChange={changeMobileSection}
      />

      <FullPlayer
        open={fullOpen}
        onClose={() => setFullOpen(false)}
        track={currentTrack}
        playlists={playlists}
        onAddTrackToPlaylist={addTrackToPlaylist}
        isFavorite={currentTrack?.isFavorite ?? false}
        isPlaying={isPlaying}
        currentTime={currentTime}
        duration={duration}
        volume={volume}
        muted={muted}
        shuffle={isShuffle}
        repeatMode={repeatMode}
        onTogglePlay={togglePlay}
        onNext={next}
        onPrev={prev}
        onToggleShuffle={toggleShuffle}
        onCycleRepeat={cycleRepeat}
        onSeek={seek}
        onVolumeChange={setVolume}
        onToggleFavorite={() => {
          if (currentTrack) toggleFavorite(currentTrack.id);
        }}
        djSettings={djSettings}
        djStatus={djStatus}
        currentAnalysis={currentAnalysis}
        incomingAnalysis={incomingAnalysis}
        onDjSettingsChange={updateDjSettings}
      />

      <input
        ref={fileInputRef}
        type="file"
        accept="audio/mp3,audio/*"
        multiple
        hidden
        disabled={!libraryReady}
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          handleFiles(files);
          e.target.value = '';
        }}
      />
      </SidebarProvider>
    </div>
  );
}

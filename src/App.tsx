import { useCallback, useMemo, useRef, useState } from 'react';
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
    currentIndex,
    isPlaying,
    isShuffle,
    repeatMode,
    volume,
    muted,
    currentTime,
    duration,
    isOffline,
    libraryReady,
    storageError,
    addFiles,
    playTrack,
    togglePlay,
    next,
    prev,
    seek,
    setVolume,
    toggleMute,
    toggleShuffle,
    cycleRepeat,
    removeTrack,
    toggleOffline,
  } = useAudioPlayer();

  const [filter, setFilter] = useState<LibraryFilter>('songs');
  const [mobileSection, setMobileSection] = useState<MobileSection>('library');
  const [query, setQuery] = useState('');
  const [fullOpen, setFullOpen] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const currentTrack = tracks[currentIndex] ?? null;

  const counts = useMemo(
    () => ({
      playlists: tracks.length,
      artists: new Set(tracks.map((t) => t.artist)).size,
      albums: new Set(tracks.map((t) => t.album)).size,
      songs: tracks.length,
    }),
    [tracks],
  );

  const openFilePicker = useCallback(() => {
    if (!libraryReady) return;
    fileInputRef.current?.click();
  }, [libraryReady]);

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
          onFilterChange={setFilter}
          counts={counts}
          onAddRequest={openFilePicker}
          theme={theme}
          onToggleTheme={toggleTheme}
          isOffline={isOffline}
          onToggleOffline={toggleOffline}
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
                filter={filter}
                counts={counts}
                onFilterChange={setFilter}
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
                isOffline={isOffline}
                onToggleOffline={toggleOffline}
              />
            )}
          </div>
          <div className="hidden md:block">
            <TrackList
              tracks={tracks}
              filter={filter}
              counts={counts}
              onFilterChange={setFilter}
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
      />

      <MobileNavigation
        active={mobileSection}
        onChange={setMobileSection}
      />

      <FullPlayer
        open={fullOpen}
        onClose={() => setFullOpen(false)}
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
        onSeek={seek}
        onVolumeChange={setVolume}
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

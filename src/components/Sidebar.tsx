import { Disc3, ListMusic, Mic, Moon, Music, Plus, Sun, Wifi, WifiOff } from 'lucide-react';
import { Button, Glass } from 'glisse';
import type { LibraryFilter } from '../types';

const INSET = 'bg-black/[0.04] dark:bg-black/[0.20]';
const HAIR = 'border-black/[0.06] dark:border-white/[0.14]';
const T1 = 'text-neutral-900 dark:text-white';
const T2 = 'text-neutral-800 dark:text-white/85';
const T3 = 'text-[#46464b] dark:text-white/85';
const RING = 'outline-none focus-visible:ring-2 focus-visible:ring-sky-700 dark:focus-visible:ring-sky-200';

export const LIBRARY_FILTERS: { key: LibraryFilter; label: string; icon: typeof Music }[] = [
  { key: 'playlists', label: 'Playlists', icon: ListMusic },
  { key: 'artists', label: 'Artistas', icon: Mic },
  { key: 'albums', label: 'Álbumes', icon: Disc3 },
  { key: 'songs', label: 'Canciones', icon: Music },
];

interface SidebarProps {
  filter: LibraryFilter;
  onFilterChange: (filter: LibraryFilter) => void;
  counts: Record<LibraryFilter, number>;
  onAddRequest: () => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  isOffline: boolean;
  onToggleOffline: () => void;
  libraryReady: boolean;
}

export function Sidebar({ filter, onFilterChange, counts, onAddRequest, theme, onToggleTheme, isOffline, onToggleOffline, libraryReady }: SidebarProps) {
  const sidebarContent = (
    <>
      <div className="rounded-[30px] bg-black/[0.04] dark:bg-black/[0.20] p-2 flex items-center justify-between">
        <h2 className={`text-sm font-semibold uppercase tracking-wider pl-3 ${T1}`}>Biblioteca</h2>
        <div className="flex items-center gap-2 pr-2">
          <Button icon={<Plus size={16} />} aria-label="Agregar canciones" onClick={onAddRequest} disabled={!libraryReady} variant="glass" size="lg" />
          <Button icon={theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />} aria-label="Cambiar tema" onClick={onToggleTheme} variant="glass" size="lg" />
          <Button icon={isOffline ? <WifiOff size={16} /> : <Wifi size={16} />} aria-label="Modo sin conexión" aria-pressed={isOffline} onClick={onToggleOffline} variant="glass" size="lg" />
        </div>
      </div>
      <span className={`px-3 mb-3 text-[10px] font-bold tracking-[0.15em] uppercase ${T3}`}>Colección</span>
      <nav className="flex flex-col gap-1">
        {LIBRARY_FILTERS.map(({ key, label, icon: Icon }) => {
          const isActive = filter === key;
          return (
            <button
              key={key}
              type="button"
              onClick={() => onFilterChange(key)}
              aria-current={isActive ? 'page' : undefined}
              className={`w-full flex items-center gap-3 p-2 pr-4 rounded-[28px] border text-left transition-colors duration-150 ${RING} ${
                isActive
                  ? `bg-black/[0.05] dark:bg-black/[0.20] ${HAIR}`
                  : 'border-transparent hover:bg-black/[0.04] dark:hover:bg-black/[0.14]'
              }`}
            >
              <span className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${INSET}`}>
                <Icon size={16} />
              </span>
              <span className={`text-sm font-medium ${isActive ? T1 : T2}`}>{label}</span>
              <span className={`ml-auto font-mono text-[11px] tabular-nums ${T3}`}>{counts[key]}</span>
            </button>
          );
        })}
      </nav>
    </>
  );

  return (
    <>
      <aside className="ignore-capture fixed bottom-4 left-4 top-4 z-20 hidden w-[320px] flex-col overflow-hidden rounded-[42px] md:flex">
        {/* pad 12 + header card r30 = 42 */}
        <Glass variant="regular" className="pointer-events-none rounded-[42px]" style={{ position: 'absolute', inset: 0 }} />
        <div className="relative z-10 flex flex-col gap-2 p-3">{sidebarContent}</div>
      </aside>
    </>
  );
}

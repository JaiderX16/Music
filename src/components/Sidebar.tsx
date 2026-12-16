import { Disc3, ListMusic, Mic, Moon, Music, Plus, Sun, Wifi, WifiOff } from 'lucide-react';
import {
  Button,
  Sidebar as GlisseSidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
} from 'glisse';
import type { LibraryFilter } from '../types';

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
  return (
    <GlisseSidebar
      aria-label="Biblioteca"
      value={filter}
      onValueChange={(value) => {
        const nextFilter = LIBRARY_FILTERS.find(({ key }) => key === value)?.key;
        if (nextFilter) onFilterChange(nextFilter);
      }}
    >
      <SidebarHeader>
        <div className="flex w-full items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <img src="/music-logo.png" alt="" className="h-8 w-8 shrink-0 rounded-xl object-cover" />
            <h2 className="text-sm font-semibold uppercase tracking-wider text-neutral-900 dark:text-white">Biblioteca</h2>
          </div>
          <div className="flex items-center gap-2">
            <Button icon={<Plus size={16} />} aria-label="Agregar canciones" onClick={onAddRequest} disabled={!libraryReady} variant="glass" size="lg" />
            <Button icon={theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />} aria-label="Cambiar tema" onClick={onToggleTheme} variant="glass" size="lg" />
            <Button icon={isOffline ? <WifiOff size={16} /> : <Wifi size={16} />} aria-label="Modo sin conexión" aria-pressed={isOffline} onClick={onToggleOffline} variant="glass" size="lg" />
          </div>
        </div>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel className="font-bold tracking-[0.15em] uppercase">Colección</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {LIBRARY_FILTERS.map(({ key, label, icon: Icon }) => (
                <SidebarMenuItem key={key}>
                  <SidebarMenuButton value={key}>
                    <Icon size={20} />
                    <span>{label}</span>
                  </SidebarMenuButton>
                  <SidebarMenuBadge>{counts[key]}</SidebarMenuBadge>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
    </GlisseSidebar>
  );
}

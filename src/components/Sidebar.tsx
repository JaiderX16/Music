import { Disc3, Heart, ListMusic, Mic, Moon, Music, PanelLeftClose, PanelLeftOpen, Plus, Sun } from 'lucide-react';
import {
  Button,
  Sidebar as GlisseSidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarTrigger,
  useSidebar,
} from 'glisse';
import type { LibraryFilter } from '../types';

export const LIBRARY_FILTERS: { key: LibraryFilter; label: string; icon: typeof Music }[] = [
  { key: 'playlists', label: 'Playlists', icon: ListMusic },
  { key: 'favorites', label: 'Favoritos', icon: Heart },
  { key: 'artists', label: 'Artistas', icon: Mic },
  { key: 'albums', label: 'Álbumes', icon: Disc3 },
  { key: 'songs', label: 'Canciones', icon: Music },
];

interface SidebarProps {
  filter: LibraryFilter;
  onFilterChange: (filter: LibraryFilter) => void;
  onAddRequest: () => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  libraryReady: boolean;
}

export function Sidebar({ filter, onFilterChange, onAddRequest, theme, onToggleTheme, libraryReady }: SidebarProps) {
  const { open } = useSidebar();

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
          <div className="min-w-0">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-neutral-900 dark:text-white">Biblioteca</h2>
          </div>
          <div className="flex items-center gap-2">
            <Button icon={<Plus size={16} />} aria-label="Agregar canciones" onClick={onAddRequest} disabled={!libraryReady} variant="glass" size="lg" />
            <Button icon={theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />} aria-label="Cambiar tema" onClick={onToggleTheme} variant="glass" size="lg" />
            <SidebarTrigger
              icon={open ? <PanelLeftClose size={16} /> : <PanelLeftOpen size={16} />}
              aria-label={open ? 'Ocultar barra lateral' : 'Mostrar barra lateral'}
            />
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
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
    </GlisseSidebar>
  );
}

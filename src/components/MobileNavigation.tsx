import { House, LibraryBig, Radio, Search } from 'lucide-react';
import { Button, TabBar, type TabBarItem } from 'glisse';

export type MobileSection = 'home' | 'radio' | 'library' | 'search';

interface MobileNavigationProps {
  active: MobileSection;
  onChange: (section: MobileSection) => void;
}

const TABS: TabBarItem[] = [
  { value: 'home', label: 'Inicio', icon: <House size={20} /> },
  { value: 'radio', label: 'Radio', icon: <Radio size={20} /> },
  { value: 'library', label: 'Biblioteca', icon: <LibraryBig size={20} /> },
];

export function MobileNavigation({ active, onChange }: MobileNavigationProps) {
  return (
    <nav className="ignore-capture fixed bottom-[max(12px,env(safe-area-inset-bottom))] left-1/2 z-40 flex w-max max-w-[calc(100vw-32px)] -translate-x-1/2 items-center gap-2 md:hidden" aria-label="Navegación principal">
      <TabBar
        items={TABS}
        value={active === 'search' ? null : active}
        onValueChange={(value) => {
          if (value === 'home' || value === 'radio' || value === 'library') onChange(value);
        }}
      />
      <Button
        icon={<Search size={22} />}
        aria-label="Buscar"
        aria-pressed={active === 'search'}
        onClick={() => onChange(active === 'search' ? 'library' : 'search')}
        variant="glass"
        size="lg"
        tint={active === 'search' ? '#ff375f' : undefined}
        style={{ width: 58, height: 58, borderRadius: 999 }}
        className="shrink-0"
      />
    </nav>
  );
}

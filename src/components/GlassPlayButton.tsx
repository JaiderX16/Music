import { Pause, Play } from 'lucide-react';
import { Button } from 'glisse';

const RING = 'outline-none focus-visible:ring-2 focus-visible:ring-sky-700 dark:focus-visible:ring-sky-200';

interface GlassPlayButtonProps {
  size: number;
  isPlaying: boolean;
  onClick: () => void;
  disabled?: boolean;
}

export function GlassPlayButton({ size, isPlaying, onClick, disabled = false }: GlassPlayButtonProps) {
  const iconSize = size * 0.36;
  return (
    <Button
      icon={isPlaying ? <Pause size={iconSize} /> : <Play size={iconSize} style={{ marginLeft: Math.max(1, size * 0.05) }} />}
      aria-label={isPlaying ? 'Pausar' : 'Reproducir'}
      onClick={onClick}
      disabled={disabled}
      variant="glass"
      size="lg"
      style={{ width: size, height: size, borderRadius: '50%' }}
      className={`shadow-[0_10px_30px_rgba(0,0,0,0.35)] ${RING}`}
    />
  );
}

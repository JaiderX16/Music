import { Music } from 'lucide-react';

const GRADIENTS = [
  'from-rose-500 via-orange-400 to-amber-300',
  'from-violet-600 via-fuchsia-500 to-rose-400',
  'from-cyan-500 via-blue-600 to-violet-700',
  'from-emerald-500 via-teal-500 to-cyan-400',
  'from-amber-500 via-red-500 to-fuchsia-600',
  'from-indigo-500 via-sky-500 to-emerald-300',
];

interface AlbumArtworkProps {
  title: string;
  artist: string;
  className?: string;
}

export function AlbumArtwork({ title, artist, className = '' }: AlbumArtworkProps) {
  const seed = `${artist}-${title}`;
  const hash = Array.from(seed).reduce(
    (value, char) => (Math.imul(value, 31) + char.charCodeAt(0)) >>> 0,
    7,
  );
  const gradient = GRADIENTS[hash % GRADIENTS.length];

  return (
    <div aria-hidden="true" className={`relative isolate grid place-items-center overflow-hidden bg-gradient-to-br ${gradient} ${className}`}>
      <span className="absolute -right-1/4 -top-1/4 h-3/4 w-3/4 rounded-full bg-white/35 blur-2xl" />
      <span className="absolute -bottom-1/3 -left-1/4 h-3/4 w-3/4 rounded-full bg-black/15 blur-2xl" />
      <Music className="relative z-10 h-1/3 w-1/3 text-white/90 drop-shadow-lg" />
    </div>
  );
}

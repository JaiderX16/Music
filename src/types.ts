export type Track = {
  id: string;
  title: string;
  artist: string;
  album: string;
  src: string;
  isFavorite: boolean;
};

export type Playlist = {
  id: string;
  name: string;
  trackIds: string[];
  createdAt: number;
};

export type LibraryFilter = 'playlists' | 'favorites' | 'artists' | 'albums' | 'songs';

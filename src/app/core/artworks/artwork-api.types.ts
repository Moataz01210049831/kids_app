/** Shapes of the NestJS /v1/child-session/artworks and /v1/artworks API. */
export type ApiArtworkCategory = 'drawing' | 'coloring' | 'stories';

export interface ApiImageInfo {
  width: number;
  height: number;
  bytes: number;
  mimeType: string;
}

export interface ApiArtwork {
  id: string;
  childId: string;
  title: string;
  description: string;
  category: ApiArtworkCategory;
  image: ApiImageInfo;
  thumbnail: ApiImageInfo;
  visibility: 'private' | 'public';
  parentApproval: 'pending' | 'approved' | 'rejected';
  moderation: 'pending' | 'passed' | 'flagged';
  createdAt: string;
  updatedAt: string;
}

export interface ApiArtworkPage {
  items: ApiArtwork[];
  nextCursor: string | null;
}

export interface ApiArtworkUsage {
  usedBytes: number;
  limitBytes: number;
  maxArtworksPerChild: number;
  children: { childId: string; artworksCount: number; bytes: number }[];
}

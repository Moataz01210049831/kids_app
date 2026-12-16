import { formatAge } from '../children/age';
import type { Artwork, ArtworkArtist, ArtworkSource, ChildProfile } from '../models';

import type { ApiArtwork, ApiExploreArtwork } from './artwork-api.types';

/** The family's own child on an artwork: nickname and avatar (the age only in the parent's view). */
export function artistOf(
  child: Pick<ChildProfile, 'id' | 'nickname' | 'age' | 'avatarId'> | null | undefined,
  childId: string,
  options: { withAge?: boolean } = {},
): ArtworkArtist {
  return {
    childId,
    name: child?.nickname ?? '',
    ...(options.withAge && child ? { age: formatAge(child.age) } : {}),
    avatarId: child?.avatarId ?? 'boy',
  };
}

/**
 * One of the family's own artworks in the app's model: `own` for the active child, `family` for the
 * parent's view. Images are only ever loaded with the session's token (ArtworkImageComponent).
 */
export function toArtwork(
  api: ApiArtwork,
  artist: ArtworkArtist,
  source: Extract<ArtworkSource, 'own' | 'family'>,
): Artwork {
  return {
    id: api.id,
    title: api.title,
    description: api.description,
    category: api.category,
    source,
    image: { width: api.image.width, height: api.image.height },
    artist,
    publication: { ...api.publication },
    reactions: { counts: { ...(api.reactions?.counts ?? {}) }, total: api.reactions?.total ?? 0, mine: [] },
    isMine: source === 'own',
    createdAt: api.createdAt,
    publishedAt: api.publication.publishedAt,
  };
}

/** A published artwork from Explore: nickname and avatar only, never an id of the artist or an age. */
export function fromExplore(api: ApiExploreArtwork): Artwork {
  return {
    id: api.id,
    title: api.title,
    description: api.description,
    category: api.category,
    source: 'explore',
    image: { width: api.image.width, height: api.image.height },
    artist: { childId: null, name: api.artist.nickname, avatarId: api.artist.avatarId },
    publication: null,
    reactions: { counts: { ...api.reactions.counts }, total: api.reactions.total, mine: [...api.reactions.mine] },
    isMine: api.isMine,
    createdAt: api.publishedAt,
    publishedAt: api.publishedAt,
  };
}

import { formatAge } from '../children/age';
import type { Artwork, ArtworkArtist, ChildProfile } from '../models';

import type { ApiArtwork } from './artwork-api.types';

/** The child shown on an artwork: name, age and avatar only. */
export function artistOf(
  child: Pick<ChildProfile, 'id' | 'nickname' | 'age' | 'avatarId'> | null | undefined,
  childId: string,
): ArtworkArtist {
  return {
    childId,
    name: child?.nickname ?? '',
    age: child ? formatAge(child.age) : '',
    avatarId: child?.avatarId ?? 'boy',
  };
}

/**
 * An API artwork in the app's model. `imageUrl` stays empty: private images are only loaded with the
 * session's token (ArtworkImageComponent). No likes, reactions or publication in this phase.
 */
export function toArtwork(api: ApiArtwork, artist: ArtworkArtist): Artwork {
  return {
    id: api.id,
    title: api.title,
    description: api.description,
    category: api.category,
    imageUrl: '',
    visibility: api.visibility,
    image: { width: api.image.width, height: api.image.height },
    artist,
    likes: 0,
    status: 'pending_review',
    review: { parent: api.parentApproval, moderation: api.moderation },
    featured: false,
    createdAt: api.createdAt,
  };
}

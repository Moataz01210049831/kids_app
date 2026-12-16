import type { Artwork, ArtworkPublication } from '../models';

export interface StatusBadge {
  label: string;
  icon: string;
  tone: 'private' | 'pending' | 'approved' | 'rejected';
}

/** Where an artwork is in sharing, as the child and the parent see it. */
export function publicationBadge(publication: ArtworkPublication | null): StatusBadge {
  if (!publication) return { label: 'منشورة', icon: 'checkmark-circle', tone: 'approved' };
  if (publication.blocked) return { label: 'أُزيلت من الاستكشاف', icon: 'shield-outline', tone: 'rejected' };
  switch (publication.state) {
    case 'pending':
      return { label: 'بانتظار موافقة ولي الأمر', icon: 'hourglass-outline', tone: 'pending' };
    case 'published':
      return { label: 'منشورة في الاستكشاف', icon: 'checkmark-circle', tone: 'approved' };
    case 'rejected':
      return { label: 'لم يوافق ولي الأمر', icon: 'close-circle', tone: 'rejected' };
    case 'unpublished':
      return publication.unpublishedBy === 'operator'
        ? { label: 'أُزيلت من الاستكشاف', icon: 'shield-outline', tone: 'rejected' }
        : { label: 'أوقف ولي الأمر نشرها', icon: 'eye-off-outline', tone: 'private' };
    default:
      return { label: 'رسمة خاصة', icon: 'lock-closed-outline', tone: 'private' };
  }
}

export function statusBadge(artwork: Artwork): StatusBadge {
  return publicationBadge(artwork.publication);
}

/** The child may ask to share it now (the server decides; this only decides which button shows). */
export function canRequestPublication(publication: ArtworkPublication | null): boolean {
  return (
    !!publication &&
    !publication.blocked &&
    (publication.state === 'private' || publication.state === 'rejected' || publication.state === 'unpublished')
  );
}

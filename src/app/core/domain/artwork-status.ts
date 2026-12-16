import type { Artwork, ArtworkReview, ArtworkStatus } from '../models';

/**
 * Public status from the two independent reviews.
 * Public ("approved") only when the parent approved it AND platform moderation passed it.
 */
export function artworkStatus(review: ArtworkReview): ArtworkStatus {
  if (review.parent === 'rejected' || review.moderation === 'flagged') return 'rejected';
  if (review.parent === 'approved' && review.moderation === 'passed') return 'approved';
  return 'pending_review';
}

export interface StatusBadge {
  label: string;
  icon: string;
  tone: 'pending' | 'approved' | 'rejected';
}

/** What a child/parent sees about where an artwork is in the review process. */
export function statusBadge(artwork: Artwork): StatusBadge {
  // This phase stores artworks privately (approval and publishing come later).
  if (artwork.visibility === 'private') return { label: 'رسمة خاصة', icon: 'lock-closed-outline', tone: 'pending' };
  const { parent, moderation } = artwork.review;
  if (parent === 'rejected') return { label: 'لم يوافق ولي الأمر', icon: 'close-circle', tone: 'rejected' };
  if (moderation === 'flagged')
    return { label: 'لم تجتز مراجعة المحتوى', icon: 'alert-circle-outline', tone: 'rejected' };
  if (parent === 'pending') return { label: 'بانتظار موافقة ولي الأمر', icon: 'hourglass-outline', tone: 'pending' };
  if (moderation === 'pending')
    return { label: 'قيد مراجعة المحتوى', icon: 'shield-checkmark-outline', tone: 'pending' };
  return { label: 'منشورة', icon: 'checkmark-circle', tone: 'approved' };
}

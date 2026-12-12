/**
 * Planned ASP.NET Core API routes. The mock services in core/state and core/services mirror these
 * so they can be swapped for HttpClient calls without changing pages.
 *
 * Every parent endpoint must be authorized server-side: the parent may only read or change their own
 * children and their artworks (never trust ids sent by the client).
 */
export const API_ENDPOINTS = {
  /** GET  → ChildProfile[] of the signed-in parent. */
  parentChildren: '/api/parent/children',
  /** GET ?status=pending|approved|rejected → Artwork[] of the parent's children. */
  parentArtworks: '/api/parent/artworks',
  /** POST → parent approval; the artwork then waits for (or has passed) platform moderation. */
  approveArtwork: (id: string) => `/api/parent/artworks/${id}/approve`,
  /** POST { reason } → parent rejection; the child is notified with the reason. */
  rejectArtwork: (id: string) => `/api/parent/artworks/${id}/reject`,
  /** GET → ParentStats. */
  parentStats: '/api/parent/stats',
  /** POST { pin } → verifies the parent PIN, returns a short-lived parent-mode token. */
  verifyParentPin: '/api/parent/pin/verify',
  /** GET → ChildNotification[] for a child profile. */
  childNotifications: (childId: string) => `/api/children/${childId}/notifications`,
} as const;

/**
 * Guards database writes of the (disabled) Firebase backend: images must never be stored inline
 * (Base64 / data: URLs), only as a link to a stored file or to a bundled asset. Artwork images now live
 * on the API server (ARTWORK_REPOSITORY).
 */
export function isStorableImageUrl(url: string): boolean {
  return url.startsWith('https://') || /^assets\/[\w./-]+$/.test(url);
}

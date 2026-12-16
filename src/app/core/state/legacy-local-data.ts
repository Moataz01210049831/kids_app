import { readJson, writeJson } from './storage';

/**
 * Data left on the device by the development builds before the backend existed. None of it is ever
 * uploaded or linked to a real account; only these keys are touched (other settings stay).
 */
const LEGACY_PROFILES_KEY = 'children.profiles';
/** Obsolete: removed without asking (they hold no user content). */
const OBSOLETE_KEYS = [
  'children.activeId',
  'parent.pinHash',
  'session.parent',
  // Mock notifications and the sample feed's likes and saves (replaced by the real API in Phase 5).
  'children.notifications',
  'artworks.liked',
  'artworks.saved',
] as const;

/** Removes the old local PIN, the mock "active child" and the mock parent session. */
export function removeObsoleteLocalData(): void {
  for (const key of OBSOLETE_KEYS) writeJson(key, null);
}

/** How many mock child profiles are still stored locally (0 when none). */
export function legacyChildProfileCount(): number {
  const value = readJson<unknown>(LEGACY_PROFILES_KEY, null);
  return Array.isArray(value) ? value.length : 0;
}

/** Deletes the mock child profiles from this device only (never anything on the server). */
export function clearLegacyChildProfiles(): void {
  writeJson(LEGACY_PROFILES_KEY, null);
}

/** Artworks the mock store kept on the device (image as a data URL or a device path). */
const LEGACY_ARTWORKS_KEY = 'artworks.own';

/** How many mock artworks are still stored locally (0 when none). They are never uploaded. */
export function legacyArtworkCount(): number {
  const value = readJson<unknown>(LEGACY_ARTWORKS_KEY, null);
  return Array.isArray(value) ? value.length : 0;
}

/** Deletes the mock artworks from this device only (never anything on the server). */
export function clearLegacyArtworks(): void {
  writeJson(LEGACY_ARTWORKS_KEY, null);
}

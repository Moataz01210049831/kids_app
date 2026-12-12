import { Injectable, InjectionToken } from '@angular/core';

export interface StoredImage {
  /** Storage path, used later to delete the file. */
  path: string;
  /** Displayable URL. Only remote (https) URLs may ever be written to the database. */
  url: string;
}

/**
 * Artwork image storage. Firebase Cloud Storage needs the Blaze plan for new projects, so until online
 * storage is decided this is served by LocalImageStorage: the picked image stays on the device only.
 */
export interface ImageStorage {
  /** True when uploads are stored online and can be shown on other devices. */
  readonly isRemote: boolean;
  upload(ownerId: string, image: string): Promise<StoredImage>;
  remove(path: string): Promise<void>;
}

export const IMAGE_STORAGE = new InjectionToken<ImageStorage>('ImageStorage');

/** Keeps the picked image (data URL) on this device. Nothing is uploaded. */
@Injectable({ providedIn: 'root' })
export class LocalImageStorage implements ImageStorage {
  readonly isRemote = false;

  async upload(ownerId: string, image: string): Promise<StoredImage> {
    return { path: `local/${ownerId}/${crypto.randomUUID()}`, url: image };
  }

  async remove(): Promise<void> {
    // Nothing stored remotely.
  }
}

/**
 * Guards database writes: images must never be stored inline (Base64 / data: URLs) in Firestore,
 * only as a link to a stored file or to a bundled asset.
 */
export function isStorableImageUrl(url: string): boolean {
  return url.startsWith('https://') || /^assets\/[\w./-]+$/.test(url);
}

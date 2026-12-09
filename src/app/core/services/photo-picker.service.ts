import { Injectable } from '@angular/core';
import { Camera, MediaTypeSelection } from '@capacitor/camera';

/** Photos are resized on the device before upload. */
const MAX_WIDTH = 1600;
const QUALITY = 85;

export type PhotoPickerErrorCode = 'permission-denied' | 'unavailable' | 'failed';

export class PhotoPickerError extends Error {
  constructor(readonly code: PhotoPickerErrorCode) {
    super(code);
  }
}

/**
 * Wraps Capacitor Camera for artwork capture.
 * Resolves to a displayable URL (webPath), or null when the child cancels.
 * On the web, `takePhoto` needs @ionic/pwa-elements (registered in main.ts).
 */
@Injectable({ providedIn: 'root' })
export class PhotoPickerService {
  async takePhoto(): Promise<string | null> {
    return this.run(async () => {
      const photo = await Camera.takePhoto({ quality: QUALITY, targetWidth: MAX_WIDTH, correctOrientation: true });
      return photo.webPath ?? null;
    });
  }

  async chooseFromGallery(): Promise<string | null> {
    return this.run(async () => {
      const { results } = await Camera.chooseFromGallery({
        mediaType: MediaTypeSelection.Photo,
        limit: 1,
        quality: QUALITY,
        targetWidth: MAX_WIDTH,
        correctOrientation: true,
      });
      return results[0]?.webPath ?? null;
    });
  }

  private async run(action: () => Promise<string | null>): Promise<string | null> {
    try {
      return await action();
    } catch (error) {
      const message = String((error as { message?: string })?.message ?? error).toLowerCase();
      if (message.includes('cancel')) return null;
      if (message.includes('denied') || message.includes('permission')) {
        throw new PhotoPickerError('permission-denied');
      }
      if (message.includes('not available') || message.includes('unavailable') || message.includes('no camera')) {
        throw new PhotoPickerError('unavailable');
      }
      throw new PhotoPickerError('failed');
    }
  }
}

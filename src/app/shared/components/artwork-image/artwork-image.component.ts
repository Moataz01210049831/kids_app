import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal } from '@angular/core';
import { IonIcon, IonSpinner } from '@ionic/angular';

import { ArtworkImageCache } from '../../../core/artworks/artwork-image-cache';
import type { Artwork } from '../../../core/models';
import type { ArtworkImageVariant } from '../../../core/repositories/artwork.repository';

/**
 * Shows an artwork's image, fetched with the session's token into an object URL (ArtworkImageCache), so
 * no image ever has a URL that works without authorization. A response for an artwork that is no
 * longer shown is ignored.
 */
@Component({
  selector: 'app-artwork-image',
  imports: [IonIcon, IonSpinner],
  template: `
    @if (src(); as url) {
      <img [src]="url" [alt]="alt() ?? artwork().title" [attr.loading]="variant() === 'thumbnail' ? 'lazy' : null" />
    } @else if (failed()) {
      <span class="state" role="img" [attr.aria-label]="'تعذّر تحميل صورة ' + artwork().title">
        <ion-icon name="image-outline" aria-hidden="true" />
      </span>
    } @else {
      <span class="state" aria-hidden="true"><ion-spinner name="crescent" /></span>
    }
  `,
  styles: `
    :host {
      display: block;
      overflow: hidden;
      background: var(--app-surface-muted, #f1ecfb);
    }
    img {
      display: block;
      width: 100%;
      height: 100%;
      object-fit: cover;
    }
    .state {
      display: grid;
      place-items: center;
      width: 100%;
      height: 100%;
      min-height: 64px;
      color: var(--ion-color-medium);
      font-size: 1.6rem;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ArtworkImageComponent {
  readonly artwork = input.required<Artwork>();
  readonly variant = input<ArtworkImageVariant>('thumbnail');
  readonly alt = input<string | undefined>(undefined);

  private readonly cache = inject(ArtworkImageCache);
  protected readonly src = signal<string | null>(null);
  protected readonly failed = signal(false);
  /** Only the image's identity: new reaction counts or titles must not reload the image. */
  private readonly target = computed(() => ({ id: this.artwork().id, source: this.artwork().source }), {
    equal: (a, b) => a.id === b.id && a.source === b.source,
  });

  constructor() {
    effect((onCleanup) => {
      const artwork = this.target();
      const variant = this.variant();
      this.failed.set(false);
      this.src.set(null);
      let active = true;
      onCleanup(() => (active = false));
      this.cache.url(artwork, variant).then(
        (url) => active && this.src.set(url),
        () => active && this.failed.set(true),
      );
    });
  }
}

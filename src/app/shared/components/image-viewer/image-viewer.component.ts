import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { IonContent, IonIcon, ModalController } from '@ionic/angular';

/**
 * Full-screen artwork preview. Open with:
 * `modalCtrl.create({ component: ImageViewerComponent, componentProps: { src, alt } })`.
 */
@Component({
  selector: 'app-image-viewer',
  imports: [IonContent, IonIcon],
  template: `
    <ion-content class="viewer" [fullscreen]="true">
      <div class="viewer__body">
        <button type="button" class="viewer__close" aria-label="إغلاق" (click)="close()">
          <ion-icon name="close" aria-hidden="true" />
        </button>
        <img class="viewer__img" [src]="src" [alt]="alt" />
        @if (caption) {
          <p class="viewer__caption">{{ caption }}</p>
        }
      </div>
    </ion-content>
  `,
  styleUrl: './image-viewer.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ImageViewerComponent {
  // Modal props: Ionic assigns componentProps directly (not via setInput), so these are plain fields.
  src = '';
  alt = '';
  caption?: string;

  private readonly modalCtrl = inject(ModalController);

  protected close(): void {
    void this.modalCtrl.dismiss();
  }
}

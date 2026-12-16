import { ChangeDetectionStrategy, Component, booleanAttribute, computed, input, output } from '@angular/core';
import { IonIcon, IonSpinner } from '@ionic/angular';

import { avatarById } from '../../../core/constants/catalog';
import { statusBadge } from '../../../core/domain/artwork-status';
import type { Artwork } from '../../../core/models';
import { TimeAgoPipe } from '../../pipes/time-ago.pipe';
import { ArtworkImageComponent } from '../artwork-image/artwork-image.component';

/**
 * One of the parent's children's artworks.
 * - default: preview, child, title, description, date, status and a delete button.
 * - compact: thumbnail only (dashboard preview).
 * Approving and publishing come in a later phase; for now every artwork is private.
 */
@Component({
  selector: 'app-approval-card',
  imports: [IonIcon, IonSpinner, TimeAgoPipe, ArtworkImageComponent],
  templateUrl: './approval-card.component.html',
  styleUrl: './approval-card.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.compact]': 'compact()' },
})
export class ApprovalCardComponent {
  readonly artwork = input.required<Artwork>();
  readonly compact = input(false, { transform: booleanAttribute });
  /** This artwork is being deleted. */
  readonly busy = input(false);

  readonly remove = output<void>();
  readonly preview = output<void>();

  protected readonly avatar = computed(() => avatarById(this.artwork().artist.avatarId));
  protected readonly badge = computed(() => statusBadge(this.artwork()));
}

import { ChangeDetectionStrategy, Component, booleanAttribute, computed, input, output } from '@angular/core';
import { IonIcon, IonSpinner } from '@ionic/angular';

import { avatarById, rejectionReasonById } from '../../../core/constants/catalog';
import { statusBadge } from '../../../core/domain/artwork-status';
import type { Artwork } from '../../../core/models';
import { TimeAgoPipe } from '../../pipes/time-ago.pipe';
import { ArtworkImageComponent } from '../artwork-image/artwork-image.component';

/**
 * One of the parent's children's artworks.
 * - default: preview, child, title, description, date, sharing status and the actions that fit it
 *   (pending: approve / not approve; published: take down; always: delete).
 * - compact: thumbnail only (dashboard preview).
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
  /** This artwork is being changed. */
  readonly busy = input(false);

  readonly remove = output<void>();
  readonly preview = output<void>();
  readonly approve = output<void>();
  readonly reject = output<void>();
  readonly unpublish = output<void>();

  protected readonly avatar = computed(() => avatarById(this.artwork().artist.avatarId));
  protected readonly badge = computed(() => statusBadge(this.artwork()));
  protected readonly state = computed(() => this.artwork().publication?.state ?? null);
  protected readonly reactions = computed(() =>
    this.artwork().publication?.state === 'published' ? this.artwork().reactions.total : 0,
  );
  protected readonly rejection = computed(() => {
    const p = this.artwork().publication;
    return p?.state === 'rejected' && p.rejectionReason ? rejectionReasonById(p.rejectionReason).label : null;
  });
}

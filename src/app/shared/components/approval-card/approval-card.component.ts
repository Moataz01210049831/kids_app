import { ChangeDetectionStrategy, Component, booleanAttribute, computed, input, output } from '@angular/core';
import { IonIcon, IonSpinner } from '@ionic/angular';

import { avatarById } from '../../../core/constants/catalog';
import { statusBadge } from '../../../core/domain/artwork-status';
import type { Artwork } from '../../../core/models';
import { TimeAgoPipe } from '../../pipes/time-ago.pipe';

/**
 * An artwork waiting for (or past) the parent's review.
 * - default: preview, child, title, description, date, approve/reject buttons.
 * - compact: thumbnail with small approve/reject buttons (dashboard preview).
 * Approve/reject only show while the parent's decision is pending; otherwise the status badge shows.
 */
@Component({
  selector: 'app-approval-card',
  imports: [IonIcon, IonSpinner, TimeAgoPipe],
  templateUrl: './approval-card.component.html',
  styleUrl: './approval-card.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.compact]': 'compact()' },
})
export class ApprovalCardComponent {
  readonly artwork = input.required<Artwork>();
  readonly compact = input(false, { transform: booleanAttribute });
  /** A decision for this artwork is being sent. */
  readonly busy = input(false);

  readonly approve = output<void>();
  readonly reject = output<void>();
  readonly preview = output<void>();

  protected readonly avatar = computed(() => avatarById(this.artwork().artist.avatarId));
  protected readonly isPending = computed(() => this.artwork().review.parent === 'pending');
  protected readonly badge = computed(() => statusBadge(this.artwork()));
}

import type { PipelineStage } from 'mongoose';

import {
  type Artwork,
  PUBLICATION_HISTORY_MAX,
  type PublicationAction,
  type PublicationActor,
  type PublicationState,
  type RejectionReason,
} from '../artwork.schema';

/**
 * Update pipelines for publication changes. Each change is ONE findOneAndUpdate on the artwork:
 * the filter checks the expected state (and revision / content version), and the same update writes
 * the new state, increments the revision and appends the history entry. So:
 * - concurrent requests can't both succeed (the loser's filter no longer matches);
 * - a crash can never leave a state change without its history entry, or the reverse.
 * Values from users are wrapped in $literal so text like "$title" is never read as a field path.
 */
type Expr = unknown;

const lit = (value: unknown): Expr => ({ $literal: value });
const STATE = '$publication.state';
const nextRevision: Expr = { $add: [{ $ifNull: ['$publication.revision', 0] }, 1] };

function historyEntry(entry: {
  action: PublicationAction;
  to: Expr;
  actor: PublicationActor;
  contentVersion: Expr;
  reason?: RejectionReason | null;
  noticeVersion?: number | null;
  at: Date;
}): Expr {
  return {
    $slice: [
      {
        $concatArrays: [
          { $ifNull: ['$publication.history', []] },
          [
            {
              action: lit(entry.action),
              from: STATE,
              to: entry.to,
              actor: lit(entry.actor),
              reason: lit(entry.reason ?? null),
              contentVersion: entry.contentVersion,
              revision: nextRevision,
              noticeVersion: lit(entry.noticeVersion ?? null),
              at: lit(entry.at),
            },
          ],
        ],
      },
      -PUBLICATION_HISTORY_MAX,
    ],
  };
}

export interface Transition {
  action: PublicationAction;
  actor: PublicationActor;
  /** The new state: a fixed state, or an expression of the current one. */
  to: PublicationState | Expr;
  /** Other publication fields to set (plain values). */
  set?: Partial<Record<keyof Artwork['publication'], unknown>>;
  reason?: RejectionReason | null;
  noticeVersion?: number | null;
  at?: Date;
}

export function transitionPipeline(t: Transition): PipelineStage.Set[] {
  const at = t.at ?? new Date();
  const to = typeof t.to === 'string' ? lit(t.to) : t.to;
  const $set: Record<string, Expr> = {
    'publication.history': historyEntry({
      action: t.action,
      to,
      actor: t.actor,
      contentVersion: { $ifNull: ['$publication.contentVersion', 1] },
      reason: t.reason,
      noticeVersion: t.noticeVersion,
      at,
    }),
    'publication.state': to,
    'publication.revision': nextRevision,
    updatedAt: lit(at),
  };
  for (const [field, value] of Object.entries(t.set ?? {})) $set[`publication.${field}`] = lit(value);
  return [{ $set }];
}

/**
 * A content edit: new content, content version + 1, revision + 1, and an artwork that was published
 * or waiting goes to 'pending' (out of Explore at once; it needs a new approval of the new content).
 */
export function editPipeline(
  content: Partial<Pick<Artwork, 'title' | 'description' | 'category'>>,
  actor: PublicationActor,
  at = new Date(),
): PipelineStage.Set[] {
  const wasShared = { $in: [STATE, ['published', 'pending']] };
  const wasPublished = { $eq: [STATE, 'published'] };
  const to = { $cond: [wasShared, 'pending', STATE] };
  const contentVersion = { $add: [{ $ifNull: ['$publication.contentVersion', 1] }, 1] };
  const $set: Record<string, Expr> = {
    'publication.history': historyEntry({ action: 'edit', to, actor, contentVersion, at }),
    'publication.state': to,
    'publication.revision': nextRevision,
    'publication.contentVersion': contentVersion,
    'publication.requestedAt': { $cond: [wasShared, lit(at), '$publication.requestedAt'] },
    'publication.decidedAt': { $cond: [wasShared, null, '$publication.decidedAt'] },
    'publication.publishedAt': { $cond: [wasPublished, null, '$publication.publishedAt'] },
    'publication.unpublishedAt': { $cond: [wasPublished, lit(at), '$publication.unpublishedAt'] },
    updatedAt: lit(at),
  };
  for (const [field, value] of Object.entries(content)) $set[field] = lit(value);
  return [{ $set }];
}

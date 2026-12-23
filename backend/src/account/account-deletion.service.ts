import { Injectable, Logger, NotFoundException, type OnApplicationBootstrap } from '@nestjs/common';

import { ArtworksService } from '../artworks/artworks.service';
import { SessionsService } from '../auth/sessions.service';
import { ChildrenService } from '../children/children.service';
import { UsersService } from '../users/users.service';

import { MailService } from './mail.service';
import { accountDeletedMail } from './mail-templates';
import { PasswordResetService } from './password-reset.service';

/** A started deletion older than this is considered interrupted and is finished by the next run. */
const STALE_AFTER_MS = 2 * 60_000;

/**
 * Permanent deletion of a parent account and everything in it (Google Play account deletion policy):
 * 1. the account is marked as being deleted: it can't sign in, every session is revoked;
 * 2. every child profile is deleted through the usual path (artworks, image files, reactions, reports,
 *    hides, and the encouragements they gave on other artworks are recounted);
 * 3. anything left (an interrupted step), the account's storage folder, reset codes, session records;
 * 4. the account record.
 * Each step can run again safely, so an interrupted deletion is finished at the next startup or by
 * npm run artworks:reconcile.
 */
@Injectable()
export class AccountDeletionService implements OnApplicationBootstrap {
  private readonly logger = new Logger(AccountDeletionService.name);

  constructor(
    private readonly users: UsersService,
    private readonly sessions: SessionsService,
    private readonly children: ChildrenService,
    private readonly artworks: ArtworksService,
    private readonly resets: PasswordResetService,
    private readonly mail: MailService,
  ) {}

  onApplicationBootstrap(): void {
    // In the background: startup never waits for (or fails because of) the cleanup.
    setTimeout(() => {
      this.finishPending().catch((error: Error) => this.logger.error(`Pending deletions: ${error.name}`));
    }, 5_000).unref();
  }

  /** Deletes the account now. `notify`: the address that gets the confirmation email. */
  async deleteAccount(userId: string, notify?: string): Promise<void> {
    await this.users.markDeletionRequested(userId);
    await this.sessions.revokeAllForUser(userId, 'account_deleted');
    await this.finish(userId);
    this.logger.log('Account deleted');
    if (notify && this.mail.available) this.mail.sendInBackground(accountDeletedMail(notify));
  }

  /** Finishes interrupted deletions. Returns how many accounts were completed. */
  async finishPending(): Promise<number> {
    const ids = await this.users.pendingDeletionIds(new Date(Date.now() - STALE_AFTER_MS));
    let done = 0;
    for (const id of ids) {
      try {
        await this.sessions.revokeAllForUser(id, 'account_deleted');
        await this.finish(id.toHexString());
        done += 1;
      } catch (error) {
        this.logger.error(`Could not finish an account deletion: ${(error as Error).name}`);
      }
    }
    return done;
  }

  private async finish(userId: string): Promise<void> {
    for (const childId of await this.children.idsForParent(userId)) {
      await this.children.remove(userId, childId).catch((error: unknown) => {
        if (!(error instanceof NotFoundException)) throw error;
      });
    }
    await this.artworks.removeAllForParent(userId);
    await this.resets.deleteForUser(userId);
    await this.sessions.deleteAllForUser(userId);
    await this.users.deleteAccountRecord(userId);
  }
}

import { Injectable } from '@nestjs/common';

import { ChildrenService, toChildProfileDto, toChildSelfDto } from '../children/children.service';
import type { ChildDocument } from '../children/child.schema';
import type { ChildProfileListDto } from '../children/dto/child.dto';
import { UsersService } from '../users/users.service';

import { AuthService, rotateOr401, sessionChanged, sessionEnded } from './auth.service';
import { AUTH_ERRORS, type AccountPrincipal, type ChildPrincipal } from './auth.types';
import type { AuthResponseDto } from './dto/auth.dto';
import type { ChildMeDto, ChildSessionResponseDto } from './dto/child-session.dto';
import { SessionsService, type IssuedSession } from './sessions.service';
import { TokensService } from './tokens.service';

/**
 * Mode transitions of a device session. Each one is a single atomic update that only applies while the
 * session is still exactly in the state the caller's token was issued for (mode + generation); a request
 * that loses a race gets 409 and nothing is issued. Every transition replaces the refresh token and
 * bumps the generation, so no token of an earlier mode can ever be used again.
 */
@Injectable()
export class ChildSessionService {
  constructor(
    private readonly sessions: SessionsService,
    private readonly children: ChildrenService,
    private readonly users: UsersService,
    private readonly auth: AuthService,
    private readonly tokens: TokensService,
  ) {}

  /** Parent → child. Allowed while the parent area is locked (it grants nothing parent-only). */
  async enter(account: AccountPrincipal, childId: string): Promise<ChildSessionResponseDto> {
    const child = await this.children.getActiveForParent(account.userId, childId);
    const issued = await this.sessions.transition(
      { sessionId: account.sessionId, mode: 'parent', generation: account.generation },
      { mode: 'child', childId: child._id },
    );
    if (!issued) throw sessionChanged();
    return this.childResponse(issued, child);
  }

  /** Child → sibling, no password: it grants nothing the current child can't already do. */
  async switch(current: ChildPrincipal, childId: string): Promise<ChildSessionResponseDto> {
    const child = await this.children.getActiveForParent(current.parentId, childId);
    const issued = await this.sessions.transition(
      { sessionId: current.sessionId, mode: 'child', generation: current.generation },
      { mode: 'child', childId: child._id },
    );
    if (!issued) throw sessionChanged();
    return this.childResponse(issued, child);
  }

  /** Child → parent: only with the parent's password, verified here; returns brand-new parent tokens. */
  async exit(current: ChildPrincipal, password: string): Promise<AuthResponseDto> {
    const user = await this.auth.verifyPassword(current.parentId, password);
    const issued = await this.sessions.transition(
      { sessionId: current.sessionId, mode: 'child', generation: current.generation },
      { mode: 'parent', childId: null },
    );
    if (!issued) throw sessionChanged();
    return this.auth.parentResponse(user, issued);
  }

  /** Child-mode refresh only: never returns parent tokens. Ends the session if the child is gone. */
  async refresh(refreshToken: string): Promise<ChildSessionResponseDto> {
    const issued = await rotateOr401(() => this.sessions.rotate(refreshToken, 'child'));
    this.auth.assertBetaAccess(issued.session);
    const { userId, childId } = issued.session;
    const child = childId ? await this.children.getForParent(userId, childId.toHexString()).catch(() => null) : null;
    if (!child || child.status !== 'active') {
      await this.sessions.revoke(issued.session._id, child ? 'child_deactivated' : 'child_deleted');
      throw sessionEnded(AUTH_ERRORS.sessionRevoked);
    }
    return this.childResponse(issued, child);
  }

  async me(current: ChildPrincipal): Promise<ChildMeDto> {
    const child = await this.children.getActiveForParent(current.parentId, current.childId);
    return { child: toChildSelfDto(child), parent: { name: await this.parentName(current.parentId) } };
  }

  async siblings(current: ChildPrincipal): Promise<ChildProfileListDto> {
    return { items: (await this.children.activeProfiles(current.parentId)).map((c) => toChildProfileDto(c)) };
  }

  private async childResponse(issued: IssuedSession, child: ChildDocument): Promise<ChildSessionResponseDto> {
    return {
      child: toChildSelfDto(child),
      parent: { name: await this.parentName(issued.session.userId.toHexString()) },
      accessToken: await this.tokens.signChild(issued.session),
      accessTokenExpiresIn: this.tokens.accessTtlSeconds,
      refreshToken: issued.refreshToken,
      mode: 'child',
    };
  }

  private async parentName(parentId: string): Promise<string> {
    const parent = await this.users.findById(parentId);
    if (!parent) throw sessionEnded();
    return parent.name;
  }
}

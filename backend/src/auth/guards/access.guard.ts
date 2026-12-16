import { CanActivate, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';

import type { AppRequest } from '../../common/http-request';
import { ChildrenService } from '../../children/children.service';
import { AUTH_ERRORS, type AppRole, type Principal } from '../auth.types';
import { ALLOW_LOCKED_PARENT, IS_PUBLIC, ROLES } from '../decorators';
import { InviteCodesService } from '../invite-codes.service';
import { SessionsService } from '../sessions.service';
import { TokenExpired, TokensService } from '../tokens.service';

export interface AppRequestWithPrincipal extends AppRequest {
  principal?: Principal;
}

/** Without @Roles, only parents may call a route (deny by default: children must be allowed explicitly). */
const DEFAULT_ROLES: readonly AppRole[] = ['parent'];

/**
 * Global guard: every route needs a valid access token unless marked @Public(). Authorization is
 * decided here, on the server, for every request:
 *
 * - signature, expiry, issuer, audience and token type (parent and child tokens are told apart by both);
 * - the session is live (not revoked, not expired, within its hard limit), so logout is immediate;
 * - the session is still in the token's mode *and generation*: a parent token stops working the moment
 *   the device enters child mode and never works again, and a child token stops on a switch or exit;
 * - child tokens: the child still exists, is active and belongs to the session's parent;
 * - the route's allowed roles (parent-only by default);
 * - parent tokens: the parent area's inactivity lock (only @AllowLockedParent routes pass while locked).
 */
@Injectable()
export class AccessGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly tokens: TokensService,
    private readonly sessions: SessionsService,
    private readonly children: ChildrenService,
    private readonly invites: InviteCodesService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) return true;

    const request = context.switchToHttp().getRequest<AppRequestWithPrincipal>();
    const token = bearerToken(request.header('authorization'));
    if (!token) throw unauthorized('Authentication required', AUTH_ERRORS.missingToken);

    let verified;
    try {
      verified = await this.tokens.verify(token);
    } catch (error) {
      throw error instanceof TokenExpired
        ? unauthorized('Access token expired', AUTH_ERRORS.tokenExpired)
        : unauthorized('Invalid access token', AUTH_ERRORS.invalidToken);
    }

    const { claims } = verified;
    const session = await this.sessions.findLive(claims.sid);
    const owner = verified.kind === 'account' ? verified.claims.sub : verified.claims.pid;
    if (!session || session.userId.toHexString() !== owner) {
      throw unauthorized('Session ended. Please sign in again.', AUTH_ERRORS.sessionRevoked);
    }
    // Closed beta: sessions of accounts without a redeemed invitation code (e.g. older sessions) end.
    if (this.invites.required && !session.betaAccess) {
      throw unauthorized('An invitation code is required. Please sign in again.', AUTH_ERRORS.betaAccessRequired);
    }
    const expectedMode = verified.kind === 'account' ? 'parent' : 'child';
    if (session.mode !== expectedMode || session.generation !== claims.gen) {
      throw unauthorized('This token is no longer valid for this session', AUTH_ERRORS.sessionModeChanged);
    }

    const allowed = this.reflector.getAllAndOverride<AppRole[] | undefined>(ROLES, targets) ?? DEFAULT_ROLES;
    let principal: Principal;

    if (verified.kind === 'child') {
      const childId = verified.claims.sub;
      if (session.childId?.toHexString() !== childId) {
        throw unauthorized('This token is no longer valid for this session', AUTH_ERRORS.sessionModeChanged);
      }
      if (!allowed.includes('child')) throw forbidden();
      if (!(await this.children.isActiveChildOf(childId, owner))) {
        throw unauthorized('This child profile is no longer available', AUTH_ERRORS.sessionRevoked);
      }
      principal = { kind: 'child', childId, parentId: owner, sessionId: claims.sid, generation: claims.gen };
    } else {
      // The role comes from the session (written at login), not from the token alone.
      if (session.role !== verified.claims.role) throw unauthorized('Invalid access token', AUTH_ERRORS.invalidToken);
      if (!allowed.includes(session.role)) throw forbidden();
      const now = Date.now();
      const locked = this.sessions.isParentLocked(session, now);
      if (locked && !this.reflector.getAllAndOverride<boolean>(ALLOW_LOCKED_PARENT, targets)) {
        throw unauthorized('The parent area is locked. Enter your password to continue.', AUTH_ERRORS.parentLocked);
      }
      if (!locked) {
        await this.sessions.touchParentActivity(
          { sessionId: claims.sid, mode: 'parent', generation: claims.gen, parentActiveAt: session.parentActiveAt },
          now,
        );
      }
      principal = {
        kind: 'account',
        userId: owner,
        role: session.role,
        sessionId: claims.sid,
        generation: claims.gen,
        locked,
      };
    }

    request.principal = principal;
    return true;
  }
}

function bearerToken(header: string | undefined): string | null {
  const match = /^Bearer ([A-Za-z0-9._-]{20,2048})$/.exec(header ?? '');
  return match ? match[1] : null;
}

function unauthorized(message: string, code: string): UnauthorizedException {
  return new UnauthorizedException({ message, code });
}

function forbidden(): ForbiddenException {
  return new ForbiddenException({ message: 'Not allowed for this account', code: AUTH_ERRORS.forbiddenRole });
}

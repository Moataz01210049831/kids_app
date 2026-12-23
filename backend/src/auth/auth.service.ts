import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';

import { assertAdult, assertCurrentTermsVersion, hasCurrentTerms, TERMS_ERRORS, TERMS_VERSION } from '../legal/terms';
import type { UserDocument } from '../users/user.schema';
import { EmailTakenError, UsersService } from '../users/users.service';

import { AUTH_ERRORS, type AccountPrincipal } from './auth.types';
import type { AcceptTermsDto, AuthResponseDto, LoginDto, RegisterDto, UserDto } from './dto/auth.dto';
import { InviteCodesService } from './invite-codes.service';
import { PasswordHasher } from './password-hasher.service';
import {
  InvalidRefreshTokenError,
  RefreshTokenReusedError,
  SessionsService,
  type IssuedSession,
} from './sessions.service';
import { TokensService } from './tokens.service';

export function toUserDto(user: UserDocument): UserDto {
  return {
    id: user._id.toHexString(),
    name: user.name,
    email: user.email,
    role: user.role,
    emailVerified: user.emailVerifiedAt !== null && user.emailVerifiedAt !== undefined,
    createdAt: user.createdAt.toISOString(),
    termsAccepted: hasCurrentTerms(user),
    adultConfirmed: !!user.adultConfirmedAt,
  };
}

export function sessionEnded(code: string = AUTH_ERRORS.sessionRevoked): UnauthorizedException {
  return new UnauthorizedException({ message: 'Session ended. Please sign in again.', code });
}

/** Another transition (or a logout) changed the session first; this request changed nothing. */
export function sessionChanged(): ConflictException {
  return new ConflictException({
    message: 'The session changed while this request was running. Please try again.',
    code: AUTH_ERRORS.sessionChanged,
  });
}

/** Maps rotation failures to 401 responses (same for parent and child refresh). */
export async function rotateOr401(rotate: () => Promise<IssuedSession>): Promise<IssuedSession> {
  try {
    return await rotate();
  } catch (error) {
    if (error instanceof RefreshTokenReusedError) throw sessionEnded(AUTH_ERRORS.refreshTokenReused);
    if (error instanceof InvalidRefreshTokenError) throw sessionEnded(AUTH_ERRORS.invalidRefreshToken);
    throw error;
  }
}

@Injectable()
export class AuthService {
  constructor(
    private readonly users: UsersService,
    private readonly sessions: SessionsService,
    private readonly hasher: PasswordHasher,
    private readonly tokens: TokensService,
    private readonly invites: InviteCodesService,
  ) {}

  /** Creates a parent account (never any other role) and signs it in. */
  async register(input: RegisterDto, clientAddress = 'unknown'): Promise<AuthResponseDto> {
    // Consent and the age gate come first: a refused registration never uses up an invitation code.
    assertCurrentTermsVersion(input.termsVersion);
    assertAdult(input.birthYear);
    // Closed beta: the invitation code is checked before anything is created.
    let betaAccessAt: Date | null = null;
    if (this.invites.required) {
      await this.invites.redeem(input.inviteCode, clientAddress);
      betaAccessAt = new Date();
    }
    const passwordHash = await this.hasher.hash(input.password);
    let user: UserDocument;
    try {
      user = await this.users.createParent({
        name: input.name,
        email: input.email,
        passwordHash,
        betaAccessAt,
        termsVersion: TERMS_VERSION,
      });
    } catch (error) {
      if (error instanceof EmailTakenError) {
        throw new ConflictException({ message: 'This email is already registered', code: AUTH_ERRORS.emailTaken });
      }
      throw error;
    }
    return this.issue(user);
  }

  /**
   * Same 401 for an unknown email and a wrong password (and about the same time, via a dummy hash).
   * After 5 failures the account is throttled progressively (30 s, 1 min, 2 min ... 15 min).
   */
  async login(input: LoginDto, clientAddress = 'unknown'): Promise<AuthResponseDto> {
    const user = await this.authenticate(input.email, input.password);
    // Accounts from before the closed beta (or created while codes were off) redeem a code once.
    if (this.invites.required && !user.betaAccessAt) {
      await this.invites.redeem(input.inviteCode, clientAddress);
      user.betaAccessAt = await this.users.grantBetaAccess(user._id);
    }
    return this.issue(user);
  }

  /**
   * Email + password check without a session (login, and the account deletion web page). Same answer and
   * about the same time for an unknown email and a wrong password; shares the account's login throttle.
   */
  async authenticate(email: string, password: string): Promise<UserDocument> {
    const user = await this.users.findForLogin(email);
    if (!user) {
      await this.hasher.verifyDummy(password);
      throw invalidCredentials();
    }
    await this.checkPassword(user, password);
    return user;
  }

  /**
   * Server-side password reauthentication for an existing session (unlocking the parent area, leaving
   * child mode). Shares the login throttle of the account, so it can't be used to guess the password
   * faster than the login form.
   */
  async verifyPassword(userId: string, password: string): Promise<UserDocument> {
    const user = await this.users.findByIdForLogin(userId);
    if (!user) throw sessionEnded();
    await this.checkPassword(user, password, 'Incorrect password');
    return user;
  }

  /** Parent-mode refresh only: a child-mode session's refresh token can never obtain parent tokens. */
  async refresh(refreshToken: string): Promise<AuthResponseDto> {
    const issued = await rotateOr401(() => this.sessions.rotate(refreshToken, 'parent'));
    this.assertBetaAccess(issued.session);
    const user = await this.users.findById(issued.session.userId);
    if (!user) {
      await this.sessions.revokeAllForUser(issued.session.userId, 'account_missing');
      throw sessionEnded(AUTH_ERRORS.invalidRefreshToken);
    }
    return this.parentResponse(user, issued);
  }

  /** Unlocks the parent area: new generation, so every earlier parent token of this session stops working. */
  async reauthenticate(account: AccountPrincipal, password: string): Promise<AuthResponseDto> {
    const user = await this.verifyPassword(account.userId, password);
    const issued = await this.sessions.transition(
      { sessionId: account.sessionId, mode: 'parent', generation: account.generation },
      { mode: 'parent', childId: null },
    );
    if (!issued) throw sessionChanged();
    return this.parentResponse(user, issued);
  }

  lock(account: AccountPrincipal): Promise<void> {
    return this.sessions.lockParent({ sessionId: account.sessionId, mode: 'parent', generation: account.generation });
  }

  logout(refreshToken: string): Promise<void> {
    return this.sessions.revokeByToken(refreshToken);
  }

  async logoutAll(account: AccountPrincipal): Promise<void> {
    await this.sessions.revokeAllForUser(account.userId);
  }

  /**
   * Accounts created before the legal documents (or before a new version) accept them once. If the
   * account never confirmed being an adult, the neutral age gate is part of it.
   */
  async acceptTerms(account: AccountPrincipal, input: AcceptTermsDto): Promise<UserDto> {
    assertCurrentTermsVersion(input.termsVersion);
    const user = await this.users.findById(account.userId);
    if (!user) throw sessionEnded();
    const needsAdult = !user.adultConfirmedAt;
    if (needsAdult) {
      if (input.birthYear === undefined) {
        throw new BadRequestException({ message: 'Birth year is required', code: TERMS_ERRORS.birthYearRequired });
      }
      assertAdult(input.birthYear);
    }
    const updated = await this.users.acceptTerms(user._id, input.termsVersion, needsAdult);
    if (!updated) throw sessionEnded();
    return toUserDto(updated);
  }

  async me(account: AccountPrincipal): Promise<UserDto> {
    const user = await this.users.findById(account.userId);
    if (!user) throw sessionEnded();
    return toUserDto(user);
  }

  async parentResponse(user: UserDocument, issued: IssuedSession): Promise<AuthResponseDto> {
    return {
      user: toUserDto(user),
      accessToken: await this.tokens.signParent(issued.session),
      accessTokenExpiresIn: this.tokens.accessTtlSeconds,
      refreshToken: issued.refreshToken,
      mode: 'parent',
      locked: this.sessions.isParentLocked(issued.session),
      idleLockSeconds: this.sessions.idleLockSeconds,
    };
  }

  /** Sessions started before the account had beta access must sign in again (with a code). */
  assertBetaAccess(session: { betaAccess?: boolean }): void {
    if (this.invites.required && !session.betaAccess) throw sessionEnded(AUTH_ERRORS.betaAccessRequired);
  }

  private async issue(user: UserDocument): Promise<AuthResponseDto> {
    const betaAccess = !!user.betaAccessAt;
    return this.parentResponse(user, await this.sessions.create(user._id, user.role, betaAccess));
  }

  private async checkPassword(user: UserDocument, password: string, message?: string): Promise<void> {
    const lockedUntil = user.loginLockedUntil?.getTime() ?? 0;
    if (lockedUntil > Date.now()) {
      const retryAfterSeconds = Math.ceil((lockedUntil - Date.now()) / 1000);
      throw new HttpException(
        { message: 'Too many failed attempts. Try again later.', code: AUTH_ERRORS.loginThrottled, retryAfterSeconds },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    if (!(await this.hasher.verify(user.passwordHash, password))) {
      await this.users.recordFailedLogin(user._id);
      throw invalidCredentials(message);
    }
    if (user.failedLoginCount > 0 || user.loginLockedUntil) await this.users.resetFailedLogins(user._id);
    // Transparent upgrade if the hashing parameters change in a later release.
    if (this.hasher.needsRehash(user.passwordHash)) {
      await this.users.updatePasswordHash(user._id, await this.hasher.hash(password));
    }
  }
}

function invalidCredentials(message = 'Incorrect email or password'): UnauthorizedException {
  return new UnauthorizedException({ message, code: AUTH_ERRORS.invalidCredentials });
}

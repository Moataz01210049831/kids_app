import { Body, Controller, Get, HttpCode, HttpStatus, Post, Req } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';

import { AuthService } from './auth.service';
import type { AccountPrincipal } from './auth.types';
import { AllowLockedParent, CurrentAccount, Public, Roles } from './decorators';
import {
  AcceptTermsDto,
  AuthResponseDto,
  LoginDto,
  PasswordDto,
  RefreshTokenDto,
  RegisterDto,
  UserDto,
} from './dto/auth.dto';

const MINUTE = 60_000;

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @Post('register')
  @Throttle({ default: { limit: 10, ttl: 60 * MINUTE } })
  @ApiCreatedResponse({ type: AuthResponseDto, description: 'Parent account created and signed in' })
  @ApiConflictResponse({ description: 'Email already registered (code: email_taken)' })
  @ApiForbiddenResponse({
    description: 'Under-18 birth year (code: adult_required) or closed beta code missing (code: beta_access_required)',
  })
  @ApiBadRequestResponse({
    description: 'Outdated legal documents (code: terms_outdated) or wrong invitation code (code: invalid_invite_code)',
  })
  @ApiTooManyRequestsResponse({ description: 'Too many wrong codes (code: invite_code_throttled)' })
  register(@Body() body: RegisterDto, @Req() request: Request): Promise<AuthResponseDto> {
    return this.auth.register(body, request.ip ?? 'unknown');
  }

  @Public()
  @Post('login')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 10, ttl: MINUTE } })
  @ApiOkResponse({ type: AuthResponseDto })
  @ApiUnauthorizedResponse({ description: 'Incorrect email or password (code: invalid_credentials)' })
  @ApiTooManyRequestsResponse({ description: 'Too many attempts (code: login_throttled / invite_code_throttled)' })
  @ApiForbiddenResponse({
    description: 'Closed beta: this account needs an invitation code (code: beta_access_required)',
  })
  login(@Body() body: LoginDto, @Req() request: Request): Promise<AuthResponseDto> {
    return this.auth.login(body, request.ip ?? 'unknown');
  }

  @Public()
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 30, ttl: MINUTE } })
  @ApiOkResponse({ type: AuthResponseDto, description: 'Parent-mode sessions only: new access and refresh tokens' })
  @ApiUnauthorizedResponse({ description: 'Invalid, expired, revoked or reused refresh token' })
  refresh(@Body() body: RefreshTokenDto): Promise<AuthResponseDto> {
    return this.auth.refresh(body.refreshToken);
  }

  /** Public so a device can always sign out, even with an expired access token. */
  @Public()
  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  @Throttle({ default: { limit: 30, ttl: MINUTE } })
  @ApiNoContentResponse({ description: 'Session revoked (idempotent)' })
  async logout(@Body() body: RefreshTokenDto): Promise<void> {
    await this.auth.logout(body.refreshToken);
  }

  /**
   * Unlocks the parent area after inactivity (server-side password check, shares the login throttle).
   * Issues new tokens; the earlier parent tokens of this session stop working.
   */
  @Post('reauthenticate')
  @Roles('parent', 'moderator')
  @AllowLockedParent()
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 5, ttl: MINUTE } })
  @ApiBearerAuth()
  @ApiOkResponse({ type: AuthResponseDto })
  @ApiUnauthorizedResponse({ description: 'Wrong password (code: invalid_credentials)' })
  @ApiTooManyRequestsResponse({ description: 'Too many attempts (code: login_throttled)' })
  @ApiConflictResponse({ description: 'The session changed concurrently (code: session_changed)' })
  reauthenticate(@CurrentAccount() principal: AccountPrincipal, @Body() body: PasswordDto): Promise<AuthResponseDto> {
    return this.auth.reauthenticate(principal, body.password);
  }

  /** Keeps the parent area unlocked while the parent is using the app (the guard records the activity). */
  @Post('activity')
  @Roles('parent', 'moderator')
  @HttpCode(HttpStatus.NO_CONTENT)
  @Throttle({ default: { limit: 30, ttl: MINUTE } })
  @ApiBearerAuth()
  @ApiNoContentResponse({ description: 'Activity recorded (401 parent_locked once locked)' })
  activity(): void {}

  /** Locks the parent area immediately (e.g. "back to child mode"); unlocking needs the password again. */
  @Post('lock')
  @Roles('parent', 'moderator')
  @AllowLockedParent()
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiBearerAuth()
  @ApiNoContentResponse({ description: 'Parent area locked' })
  async lock(@CurrentAccount() principal: AccountPrincipal): Promise<void> {
    await this.auth.lock(principal);
  }

  @Post('logout-all')
  @Roles('parent', 'moderator')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiBearerAuth()
  @ApiNoContentResponse({ description: 'Every session of this account revoked' })
  async logoutAll(@CurrentAccount() principal: AccountPrincipal): Promise<void> {
    await this.auth.logoutAll(principal);
  }

  /** One-time acceptance of the current Terms of Use / Privacy Policy (needs an unlocked parent area). */
  @Post('terms')
  @Roles('parent', 'moderator')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 10, ttl: MINUTE } })
  @ApiBearerAuth()
  @ApiOkResponse({ type: UserDto })
  @ApiBadRequestResponse({
    description: 'Outdated documents (terms_outdated) or birth year missing (birth_year_required)',
  })
  @ApiForbiddenResponse({ description: 'Under-18 birth year (code: adult_required)' })
  acceptTerms(@CurrentAccount() principal: AccountPrincipal, @Body() body: AcceptTermsDto): Promise<UserDto> {
    return this.auth.acceptTerms(principal, body);
  }

  @Get('me')
  @Roles('parent', 'moderator')
  @ApiBearerAuth()
  @ApiOkResponse({ type: UserDto })
  me(@CurrentAccount() principal: AccountPrincipal): Promise<UserDto> {
    return this.auth.me(principal);
  }
}

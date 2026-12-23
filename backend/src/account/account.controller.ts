import { Body, Controller, HttpCode, HttpStatus, Post, UseGuards } from '@nestjs/common';
import {
  ApiAcceptedResponse,
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiExcludeEndpoint,
  ApiNoContentResponse,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';

import { OperatorKeyGuard } from '../artworks/operator/operator-key.guard';
import { AuthService } from '../auth/auth.service';
import type { AccountPrincipal } from '../auth/auth.types';
import { CurrentAccount, Public, Roles } from '../auth/decorators';
import { PasswordDto } from '../auth/dto/auth.dto';
import { UsersService } from '../users/users.service';

import { AccountDeletionService } from './account-deletion.service';
import { ForgotPasswordDto, OperatorDeleteAccountDto, ResetPasswordDto } from './account.dto';
import { PasswordResetService } from './password-reset.service';

const MINUTE = 60_000;

@ApiTags('account')
@Controller()
export class AccountController {
  constructor(
    private readonly auth: AuthService,
    private readonly deletion: AccountDeletionService,
    private readonly resets: PasswordResetService,
    private readonly users: UsersService,
  ) {}

  /**
   * Deletes the parent account with every child profile, artwork and file, permanently. Needs the
   * unlocked parent area and the account password again (shares the login throttle).
   */
  @Post('account/delete')
  @Roles('parent')
  @HttpCode(HttpStatus.NO_CONTENT)
  @Throttle({ default: { limit: 5, ttl: 15 * MINUTE } })
  @ApiBearerAuth()
  @ApiNoContentResponse({ description: 'Account and all its data deleted; every session ended' })
  @ApiUnauthorizedResponse({ description: 'Wrong password (invalid_credentials) or parent area locked' })
  @ApiTooManyRequestsResponse({ description: 'Too many attempts (login_throttled)' })
  async deleteAccount(@CurrentAccount() principal: AccountPrincipal, @Body() body: PasswordDto): Promise<void> {
    const user = await this.auth.verifyPassword(principal.userId, body.password);
    await this.deletion.deleteAccount(principal.userId, user.email);
  }

  /** Sends an 8-digit code if the email belongs to an account. The answer is the same either way. */
  @Public()
  @Post('auth/password/forgot')
  @HttpCode(HttpStatus.ACCEPTED)
  @Throttle({ default: { limit: 5, ttl: 60 * MINUTE } })
  @ApiAcceptedResponse({ description: 'If the email is registered, a code is on its way (valid 30 minutes)' })
  @ApiServiceUnavailableResponse({ description: 'Email is not configured on the server (email_unavailable)' })
  async forgot(@Body() body: ForgotPasswordDto): Promise<void> {
    await this.resets.request(body.email);
  }

  /** Sets a new password with the emailed code; every session of the account ends. */
  @Public()
  @Post('auth/password/reset')
  @HttpCode(HttpStatus.NO_CONTENT)
  @Throttle({ default: { limit: 10, ttl: 15 * MINUTE } })
  @ApiNoContentResponse({ description: 'Password changed; sign in with the new password' })
  @ApiBadRequestResponse({ description: 'Wrong, used or expired code (invalid_reset_code)' })
  async reset(@Body() body: ResetPasswordDto): Promise<void> {
    await this.resets.reset(body.email, body.code, body.newPassword);
  }

  /** Operator: deletes an account on a request received by email (identity checked by the operator). */
  @Public()
  @UseGuards(OperatorKeyGuard)
  @Post('operator/accounts/delete')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 10, ttl: MINUTE } })
  @ApiExcludeEndpoint()
  async operatorDelete(@Body() body: OperatorDeleteAccountDto): Promise<{ deleted: boolean }> {
    const user = await this.users.findActiveByEmail(body.email);
    if (!user) return { deleted: false };
    await this.deletion.deleteAccount(user._id.toHexString(), user.email);
    return { deleted: true };
  }
}

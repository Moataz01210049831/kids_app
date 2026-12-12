import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';

import { ChildProfileListDto } from '../children/dto/child.dto';

import type { AccountPrincipal, ChildPrincipal } from './auth.types';
import { ChildSessionService } from './child-session.service';
import { AllowLockedParent, CurrentAccount, CurrentChild, Public, Roles } from './decorators';
import { AuthResponseDto, PasswordDto, RefreshTokenDto } from './dto/auth.dto';
import { ChildMeDto, ChildSessionResponseDto, SwitchChildDto } from './dto/child-session.dto';

const MINUTE = 60_000;

@ApiTags('child-session')
@Controller()
export class ChildSessionController {
  constructor(private readonly childSessions: ChildSessionService) {}

  /**
   * Parent → child mode. The parent tokens of this session stop working immediately (server-side);
   * restricted child tokens are returned. Works while the parent area is locked.
   */
  @Post('children/:id/session')
  @AllowLockedParent()
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 30, ttl: MINUTE } })
  @ApiBearerAuth()
  @ApiOkResponse({ type: ChildSessionResponseDto })
  @ApiNotFoundResponse({ description: 'Not found or not yours (code: child_not_found)' })
  @ApiConflictResponse({ description: 'Child deactivated (child_inactive) or session changed (session_changed)' })
  enter(@CurrentAccount() account: AccountPrincipal, @Param('id') id: string): Promise<ChildSessionResponseDto> {
    return this.childSessions.enter(account, id);
  }

  @Get('child-session/me')
  @Roles('child')
  @ApiBearerAuth()
  @ApiOkResponse({ type: ChildMeDto, description: 'The active child (age only, never the date of birth)' })
  me(@CurrentChild() child: ChildPrincipal): Promise<ChildMeDto> {
    return this.childSessions.me(child);
  }

  @Get('child-session/siblings')
  @Roles('child')
  @ApiBearerAuth()
  @ApiOkResponse({ type: ChildProfileListDto, description: 'Active children of the same parent (names, avatars)' })
  siblings(@CurrentChild() child: ChildPrincipal): Promise<ChildProfileListDto> {
    return this.childSessions.siblings(child);
  }

  @Post('child-session/switch')
  @Roles('child')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 30, ttl: MINUTE } })
  @ApiBearerAuth()
  @ApiOkResponse({ type: ChildSessionResponseDto, description: 'New child tokens; the old ones stop working' })
  @ApiNotFoundResponse({ description: 'Not a sibling (code: child_not_found)' })
  @ApiConflictResponse({ description: 'Sibling deactivated (child_inactive) or session changed (session_changed)' })
  switch(@CurrentChild() child: ChildPrincipal, @Body() body: SwitchChildDto): Promise<ChildSessionResponseDto> {
    return this.childSessions.switch(child, body.childId);
  }

  /** Child → parent mode with the parent's password (server-side check, shares the login throttle). */
  @Post('child-session/exit')
  @Roles('child')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 5, ttl: MINUTE } })
  @ApiBearerAuth()
  @ApiOkResponse({ type: AuthResponseDto, description: 'New parent tokens; the child tokens stop working' })
  @ApiUnauthorizedResponse({ description: 'Wrong password (code: invalid_credentials)' })
  @ApiTooManyRequestsResponse({ description: 'Too many attempts (code: login_throttled)' })
  exit(@CurrentChild() child: ChildPrincipal, @Body() body: PasswordDto): Promise<AuthResponseDto> {
    return this.childSessions.exit(child, body.password);
  }

  /** Child-mode refresh. Never returns parent tokens; a parent refresh token is rejected here. */
  @Public()
  @Post('child-session/refresh')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 30, ttl: MINUTE } })
  @ApiOkResponse({ type: ChildSessionResponseDto })
  @ApiUnauthorizedResponse({ description: 'Invalid, expired, revoked or reused refresh token' })
  refresh(@Body() body: RefreshTokenDto): Promise<ChildSessionResponseDto> {
    return this.childSessions.refresh(body.refreshToken);
  }
}

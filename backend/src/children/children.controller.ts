import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Patch, Post } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';

import type { AccountPrincipal } from '../auth/auth.types';
import { AllowLockedParent, CurrentAccount } from '../auth/decorators';

import { ChildrenService, toChildDto, toChildProfileDto } from './children.service';
import { ChildDto, ChildListDto, ChildProfileListDto, CreateChildDto, UpdateChildDto } from './dto/child.dto';

/**
 * Child profile management: parent accounts only (no @Roles = parent-only; child tokens get 403),
 * and except for the profile picker only while the parent area is unlocked (401 parent_locked).
 */
@ApiTags('children')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: 'Missing/invalid token, or parent area locked (code: parent_locked)' })
@Controller('children')
export class ChildrenController {
  constructor(private readonly children: ChildrenService) {}

  @Post()
  @ApiCreatedResponse({ type: ChildDto })
  @ApiConflictResponse({ description: 'Profile limit reached (code: children_limit_reached)' })
  async create(@CurrentAccount() account: AccountPrincipal, @Body() body: CreateChildDto): Promise<ChildDto> {
    return toChildDto(await this.children.create(account.userId, body));
  }

  @Get()
  @ApiOkResponse({ type: ChildListDto, description: 'All my child profiles, active and deactivated' })
  async list(@CurrentAccount() account: AccountPrincipal): Promise<ChildListDto> {
    const now = Date.now();
    return { items: (await this.children.listForParent(account.userId)).map((c) => toChildDto(c, now)) };
  }

  /** The "who is using the app?" picker. Works while locked; no dates of birth. */
  @Get('profiles')
  @AllowLockedParent()
  @ApiOkResponse({
    type: ChildProfileListDto,
    description: 'Active children: id, displayName, age, avatarId (never the date of birth)',
  })
  async profiles(@CurrentAccount() account: AccountPrincipal): Promise<ChildProfileListDto> {
    return { items: (await this.children.activeProfiles(account.userId)).map((c) => toChildProfileDto(c)) };
  }

  @Get(':id')
  @ApiOkResponse({ type: ChildDto })
  @ApiNotFoundResponse({ description: 'Not found or not yours (code: child_not_found)' })
  async get(@CurrentAccount() account: AccountPrincipal, @Param('id') id: string): Promise<ChildDto> {
    return toChildDto(await this.children.getForParent(account.userId, id));
  }

  @Patch(':id')
  @ApiOkResponse({ type: ChildDto })
  @ApiNotFoundResponse({ description: 'Not found or not yours (code: child_not_found)' })
  async update(
    @CurrentAccount() account: AccountPrincipal,
    @Param('id') id: string,
    @Body() body: UpdateChildDto,
  ): Promise<ChildDto> {
    return toChildDto(await this.children.update(account.userId, id, body));
  }

  @Post(':id/deactivate')
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({ type: ChildDto, description: 'Deactivated; every session of this child ends' })
  async deactivate(@CurrentAccount() account: AccountPrincipal, @Param('id') id: string): Promise<ChildDto> {
    return toChildDto(await this.children.setStatus(account.userId, id, 'inactive'));
  }

  @Post(':id/activate')
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({ type: ChildDto })
  async activate(@CurrentAccount() account: AccountPrincipal, @Param('id') id: string): Promise<ChildDto> {
    return toChildDto(await this.children.setStatus(account.userId, id, 'active'));
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse({ description: 'Permanently deleted; every session of this child ends' })
  async remove(@CurrentAccount() account: AccountPrincipal, @Param('id') id: string): Promise<void> {
    await this.children.remove(account.userId, id);
  }
}

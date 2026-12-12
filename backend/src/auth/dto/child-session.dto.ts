import { ApiProperty } from '@nestjs/swagger';
import { IsMongoId } from 'class-validator';

import { ChildSelfDto } from '../../children/dto/child.dto';

export class ParentNameDto {
  @ApiProperty({ example: 'أحمد محمد' }) name: string;
}

/** Tokens of a restricted child session. They only work on routes that allow the `child` role. */
export class ChildSessionResponseDto {
  @ApiProperty({ type: ChildSelfDto }) child: ChildSelfDto;
  @ApiProperty({ type: ParentNameDto }) parent: ParentNameDto;
  @ApiProperty() accessToken: string;
  @ApiProperty({ description: 'Access token lifetime in seconds' }) accessTokenExpiresIn: number;
  @ApiProperty({ description: 'Single-use child refresh token (POST /child-session/refresh)' }) refreshToken: string;
  @ApiProperty({ enum: ['child'] }) mode: 'child';
}

export class ChildMeDto {
  @ApiProperty({ type: ChildSelfDto }) child: ChildSelfDto;
  @ApiProperty({ type: ParentNameDto }) parent: ParentNameDto;
}

export class SwitchChildDto {
  @ApiProperty({ description: 'An active sibling (a child of the same parent)' })
  @IsMongoId()
  childId: string;
}

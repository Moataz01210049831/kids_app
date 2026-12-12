import { applyDecorators } from '@nestjs/common';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsIn,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
  registerDecorator,
  type ValidationOptions,
} from 'class-validator';

import {
  AVATAR_IDS,
  CHILD_STATUSES,
  DISPLAY_NAME_MAX,
  DISPLAY_NAME_MIN,
  INTEREST_IDS,
  type AvatarId,
  type ChildStatus,
  type InterestId,
} from '../child.schema';
import { dateOfBirthProblem } from '../date-of-birth';

/** Trims and collapses inner whitespace. */
const cleanName = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : value;

/** A real calendar date ('YYYY-MM-DD'), not in the future. No age policy is enforced. */
function IsDateOfBirth(options?: ValidationOptions) {
  return (target: object, propertyName: string) =>
    registerDecorator({
      name: 'isDateOfBirth',
      target: target.constructor,
      propertyName,
      options: {
        message: 'dateOfBirth must be a real calendar date (YYYY-MM-DD) that is not in the future',
        ...options,
      },
      validator: { validate: (value: unknown) => dateOfBirthProblem(value) === null },
    });
}

/** Shared rules for displayName. */
const DisplayNameRules = () =>
  applyDecorators(
    Transform(cleanName),
    IsString(),
    MinLength(DISPLAY_NAME_MIN),
    MaxLength(DISPLAY_NAME_MAX),
    // No control characters and no bidi overrides (text-direction spoofing).
    Matches(/^[^\p{Cc}\u202A-\u202E\u2066-\u2069]+$/u, { message: 'displayName contains invalid characters' }),
  );

export class CreateChildDto {
  @ApiProperty({ example: 'سلمى', minLength: DISPLAY_NAME_MIN, maxLength: DISPLAY_NAME_MAX })
  @DisplayNameRules()
  displayName: string;

  @ApiProperty({ example: '2018-03-14', description: 'Calendar date, not in the future. Private to the parent.' })
  @IsDateOfBirth()
  dateOfBirth: string;

  @ApiProperty({ enum: AVATAR_IDS })
  @IsIn(AVATAR_IDS)
  avatarId: AvatarId;

  @ApiPropertyOptional({ enum: INTEREST_IDS, isArray: true })
  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @ArrayMaxSize(INTEREST_IDS.length)
  @IsIn(INTEREST_IDS, { each: true })
  interests?: InterestId[];
}

export class UpdateChildDto {
  @ApiPropertyOptional({ example: 'سلمى', minLength: DISPLAY_NAME_MIN, maxLength: DISPLAY_NAME_MAX })
  @IsOptional()
  @DisplayNameRules()
  displayName?: string;

  @ApiPropertyOptional({ example: '2018-03-14' })
  @IsOptional()
  @IsDateOfBirth()
  dateOfBirth?: string;

  @ApiPropertyOptional({ enum: AVATAR_IDS })
  @IsOptional()
  @IsIn(AVATAR_IDS)
  avatarId?: AvatarId;

  @ApiPropertyOptional({ enum: INTEREST_IDS, isArray: true })
  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @ArrayMaxSize(INTEREST_IDS.length)
  @IsIn(INTEREST_IDS, { each: true })
  interests?: InterestId[];
}

/** Parent-only view: the only response that includes the full date of birth. */
export class ChildDto {
  @ApiProperty() id: string;
  @ApiProperty() displayName: string;
  @ApiProperty({ example: '2018-03-14' }) dateOfBirth: string;
  @ApiProperty({ description: 'Computed from dateOfBirth, never stored' }) age: number;
  @ApiProperty({ enum: AVATAR_IDS }) avatarId: AvatarId;
  @ApiProperty({ enum: INTEREST_IDS, isArray: true }) interests: InterestId[];
  @ApiProperty({ enum: CHILD_STATUSES }) status: ChildStatus;
  @ApiProperty() createdAt: string;
  @ApiProperty() updatedAt: string;
}

export class ChildListDto {
  @ApiProperty({ type: [ChildDto] }) items: ChildDto[];
}

/** Profile picker ("who is using the app?"): the computed age, never the date of birth. */
export class ChildProfileDto {
  @ApiProperty() id: string;
  @ApiProperty() displayName: string;
  @ApiProperty({ description: 'Computed from the date of birth' }) age: number;
  @ApiProperty({ enum: AVATAR_IDS }) avatarId: AvatarId;
}

export class ChildProfileListDto {
  @ApiProperty({ type: [ChildProfileDto] }) items: ChildProfileDto[];
}

/** What a child sees about itself: the age, never the date of birth. */
export class ChildSelfDto {
  @ApiProperty() id: string;
  @ApiProperty() displayName: string;
  @ApiProperty() age: number;
  @ApiProperty({ enum: AVATAR_IDS }) avatarId: AvatarId;
  @ApiProperty({ enum: INTEREST_IDS, isArray: true }) interests: InterestId[];
}

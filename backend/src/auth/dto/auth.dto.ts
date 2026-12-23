import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsEmail, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';

import type { UserRole } from '../../users/user.schema';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const normalizeEmail = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().toLowerCase() : value;

/** Public registration. There is deliberately no `role` field: unknown fields are rejected (400). */
export class RegisterDto {
  @ApiProperty({ example: 'أحمد محمد', minLength: 2, maxLength: 60 })
  @Transform(trim)
  @IsString()
  @MinLength(2)
  @MaxLength(60)
  name: string;

  @ApiProperty({ example: 'parent@example.com' })
  @Transform(normalizeEmail)
  @IsEmail({}, { message: 'email must be a valid email address' })
  @MaxLength(254)
  email: string;

  @ApiProperty({ minLength: 8, maxLength: 128 })
  @IsString()
  @MinLength(8)
  @MaxLength(128)
  @Matches(/\S/, { message: 'password must not be blank' })
  password: string;

  @ApiPropertyOptional({
    description: 'Closed beta invitation code (spaces, dashes and letter case are ignored)',
    example: 'ABCD-2345',
  })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  @Matches(/^[A-Za-z0-9 -]{4,40}$/, { message: 'inviteCode has an invalid format' })
  inviteCode?: string;

  @ApiProperty({ description: 'Version of the legal documents the user read and accepted', example: '2026-12-19' })
  @IsString()
  @MaxLength(20)
  termsVersion: string;

  @ApiProperty({
    description: 'Neutral age gate: birth year of the account holder (checked, never stored)',
    example: 1988,
  })
  @IsInt()
  @Min(1900)
  @Max(2100)
  birthYear: number;
}

export class LoginDto {
  @ApiProperty({ example: 'parent@example.com' })
  @Transform(normalizeEmail)
  @IsEmail({}, { message: 'email must be a valid email address' })
  @MaxLength(254)
  email: string;

  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  password: string;

  @ApiPropertyOptional({
    description: 'Closed beta invitation code (spaces, dashes and letter case are ignored)',
    example: 'ABCD-2345',
  })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  @Matches(/^[A-Za-z0-9 -]{4,40}$/, { message: 'inviteCode has an invalid format' })
  inviteCode?: string;
}

export class RefreshTokenDto {
  @ApiProperty({ description: 'The refresh token from the last login or refresh' })
  @IsString()
  @MaxLength(200)
  refreshToken: string;
}

export class UserDto {
  @ApiProperty() id: string;
  @ApiProperty() name: string;
  @ApiProperty() email: string;
  @ApiProperty({ enum: ['parent', 'moderator'] }) role: UserRole;
  @ApiProperty({ description: 'Always false until email verification exists' }) emailVerified: boolean;
  @ApiProperty() createdAt: string;
  @ApiProperty({ description: 'The account accepted the current Terms of Use / Privacy Policy' })
  termsAccepted: boolean;
  @ApiProperty({ description: 'The account holder confirmed being an adult' }) adultConfirmed: boolean;
}

export class AuthResponseDto {
  @ApiProperty({ type: UserDto }) user: UserDto;
  @ApiProperty() accessToken: string;
  @ApiProperty({ description: 'Access token lifetime in seconds' }) accessTokenExpiresIn: number;
  @ApiProperty({ description: 'Single-use: every refresh returns a new one' }) refreshToken: string;
  @ApiProperty({ enum: ['parent'] }) mode: 'parent';
  @ApiProperty({ description: 'Parent area locked for inactivity: unlock with POST /auth/reauthenticate' })
  locked: boolean;
  @ApiProperty({ description: 'The parent area locks after this many seconds without parent activity' })
  idleLockSeconds: number;
}

export class PasswordDto {
  @ApiProperty({ description: 'The parent account password' })
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  password: string;
}

/** Accepting the current legal documents (accounts created before them, or after a new version). */
export class AcceptTermsDto {
  @ApiProperty({ example: '2026-12-19' })
  @IsString()
  @MaxLength(20)
  termsVersion: string;

  @ApiPropertyOptional({ description: 'Needed once if the account never confirmed being an adult (never stored)' })
  @IsOptional()
  @IsInt()
  @Min(1900)
  @Max(2100)
  birthYear?: number;
}

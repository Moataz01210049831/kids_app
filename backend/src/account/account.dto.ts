import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsEmail, IsString, Matches, MaxLength, MinLength } from 'class-validator';

const normalizeEmail = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().toLowerCase() : value;
/** Codes are typed by people: spaces are ignored and Arabic-Indic digits are read as 0-9. */
const normalizeCode = ({ value }: { value: unknown }) =>
  typeof value === 'string'
    ? value.replace(/\s+/g, '').replace(/[\u0660-\u0669\u06f0-\u06f9]/g, (d) => String(d.charCodeAt(0) & 0xf))
    : value;

export class ForgotPasswordDto {
  @ApiProperty({ example: 'parent@example.com' })
  @Transform(normalizeEmail)
  @IsEmail({}, { message: 'email must be a valid email address' })
  @MaxLength(254)
  email: string;
}

export class ResetPasswordDto extends ForgotPasswordDto {
  @ApiProperty({ description: 'The 8-digit code from the email', example: '12345678' })
  @Transform(normalizeCode)
  @IsString()
  @Matches(/^\d{8}$/, { message: 'code must be 8 digits' })
  code: string;

  @ApiProperty({ minLength: 8, maxLength: 128 })
  @IsString()
  @MinLength(8)
  @MaxLength(128)
  @Matches(/\S/, { message: 'newPassword must not be blank' })
  newPassword: string;
}

export class OperatorDeleteAccountDto {
  @Transform(normalizeEmail)
  @IsEmail()
  @MaxLength(254)
  email: string;
}

export { normalizeCode, normalizeEmail };

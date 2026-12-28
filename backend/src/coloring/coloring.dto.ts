import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';

import { COLORING_SLUG, COLORING_TITLE_MAX } from './coloring.schema';
import {
  COLORING_CATEGORIES,
  COLORING_DIFFICULTIES,
  type ColoringCategory,
  type ColoringDifficulty,
} from './svg/convert-template';

/** No control characters, no bidi overrides, no markup characters. */
const SAFE_LINE = /^[^\p{Cc}\u202A-\u202E\u2066-\u2069<>]*$/u;

const toInt = ({ value }: { value: unknown }) =>
  typeof value === 'string' && /^-?\d+$/.test(value) ? Number(value) : value;
const toBool = ({ value }: { value: unknown }) => (value === 'true' ? true : value === 'false' ? false : value);
const clean = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : value;

// ---------- library (children and parents) ----------

export class ColoringLibraryQuery {
  @ApiPropertyOptional({ enum: COLORING_CATEGORIES })
  @IsOptional()
  @IsIn(COLORING_CATEGORIES)
  category?: ColoringCategory;

  @ApiPropertyOptional({ enum: COLORING_DIFFICULTIES })
  @IsOptional()
  @IsIn(COLORING_DIFFICULTIES)
  difficulty?: ColoringDifficulty;

  @ApiPropertyOptional({ description: 'nextCursor from the previous page' })
  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{1,100}$/)
  cursor?: string;

  @ApiPropertyOptional({ minimum: 1, maximum: 50, default: 24 })
  @IsOptional()
  @Transform(toInt)
  @IsInt()
  @Min(1)
  @Max(50)
  limit?: number;
}

export class ColoringTemplateSummaryDto {
  @ApiProperty({ description: 'The slug (stable id)' }) id: string;
  @ApiProperty() version: number;
  @ApiProperty() titleAr: string;
  @ApiProperty() titleEn: string;
  @ApiProperty({ enum: COLORING_CATEGORIES }) category: ColoringCategory;
  @ApiProperty({ enum: COLORING_DIFFICULTIES }) difficulty: ColoringDifficulty;
  @ApiProperty() regionCount: number;
  @ApiProperty({ description: 'A preview image exists for this version' }) hasPreview: boolean;
  @ApiProperty() updatedAt: string;
}

export class ColoringLibraryPageDto {
  @ApiProperty({ type: [ColoringTemplateSummaryDto] }) items: ColoringTemplateSummaryDto[];
  @ApiProperty({ type: String, nullable: true }) nextCursor: string | null;
}

// ---------- operator ----------

class TemplateFieldsDto {
  @ApiPropertyOptional({ maxLength: COLORING_TITLE_MAX })
  @IsOptional()
  @Transform(clean)
  @IsString()
  @MinLength(1)
  @MaxLength(COLORING_TITLE_MAX)
  @Matches(SAFE_LINE)
  titleAr?: string;

  @ApiPropertyOptional({ maxLength: COLORING_TITLE_MAX })
  @IsOptional()
  @Transform(clean)
  @IsString()
  @MinLength(1)
  @MaxLength(COLORING_TITLE_MAX)
  @Matches(SAFE_LINE)
  titleEn?: string;

  @ApiPropertyOptional({ enum: COLORING_CATEGORIES })
  @IsOptional()
  @IsIn(COLORING_CATEGORIES)
  category?: ColoringCategory;

  @ApiPropertyOptional({ enum: COLORING_DIFFICULTIES })
  @IsOptional()
  @IsIn(COLORING_DIFFICULTIES)
  difficulty?: ColoringDifficulty;

  @ApiPropertyOptional({ description: 'Smaller first in the library' })
  @IsOptional()
  @Transform(toInt)
  @IsInt()
  @Min(-100000)
  @Max(100000)
  sortOrder?: number;
}

/** Multipart fields of POST /operator/coloring/templates. Missing fields come from the SVG's data-* attributes. */
export class CreateColoringTemplateDto extends TemplateFieldsDto {
  @ApiPropertyOptional({ description: 'Stable id, e.g. teddy-bear (default: data-id of the SVG)' })
  @IsOptional()
  @IsString()
  @Matches(COLORING_SLUG, { message: 'slug must be 3-40 characters: a-z, 0-9 and -' })
  slug?: string;
}

export class UpdateColoringTemplateDto extends TemplateFieldsDto {}

export class CreateColoringVersionDto {
  @ApiPropertyOptional({ default: true, description: 'Make this the version the library shows' })
  @IsOptional()
  @Transform(toBool)
  @IsBoolean()
  makeCurrent?: boolean;
}

export class SetCurrentVersionDto {
  @ApiProperty()
  @IsInt()
  @Min(1)
  @Max(999999)
  version: number;
}

export class ValidateSvgQuery {
  @ApiPropertyOptional({ description: 'true = answer with the preview image (WebP) instead of the report' })
  @IsOptional()
  @Transform(toBool)
  @IsBoolean()
  preview?: boolean;
}

export class OperatorColoringListQuery {
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(toBool)
  @IsBoolean()
  active?: boolean;

  @ApiPropertyOptional({ enum: COLORING_CATEGORIES })
  @IsOptional()
  @IsIn(COLORING_CATEGORIES)
  category?: ColoringCategory;
}

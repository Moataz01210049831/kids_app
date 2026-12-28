import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { type HydratedDocument, SchemaTypes, Types } from 'mongoose';

import {
  COLORING_CATEGORIES,
  COLORING_DIFFICULTIES,
  type ColoringCategory,
  type ColoringDifficulty,
} from './svg/convert-template';

export const COLORING_SLUG = /^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/;
export const COLORING_TITLE_MAX = 40;

/** Summary of the version the library shows (copied from the version record when it becomes current). */
@Schema({ _id: false, versionKey: false })
export class CurrentColoringVersion {
  @Prop({ required: true, min: 1 })
  version: number;

  @Prop({ required: true, min: 1 })
  regionCount: number;

  @Prop({ required: true })
  sha256: string;

  @Prop({ required: true })
  hasPreview: boolean;
}
const CurrentColoringVersionSchema = SchemaFactory.createForClass(CurrentColoringVersion);

/**
 * A coloring template of the library (managed by the operator; never uploaded by users). The slug
 * never changes: drafts on devices refer to slug@version. Templates are never deleted, only hidden.
 */
@Schema({ collection: 'coloring_templates', timestamps: true, versionKey: false })
export class ColoringTemplate {
  _id: Types.ObjectId;

  @Prop({ required: true, unique: true, match: COLORING_SLUG })
  slug: string;

  @Prop({ required: true, maxlength: COLORING_TITLE_MAX })
  titleAr: string;

  @Prop({ required: true, maxlength: COLORING_TITLE_MAX })
  titleEn: string;

  @Prop({ type: String, required: true, enum: COLORING_CATEGORIES })
  category: ColoringCategory;

  @Prop({ type: String, required: true, enum: COLORING_DIFFICULTIES })
  difficulty: ColoringDifficulty;

  @Prop({ required: true, default: 0 })
  sortOrder: number;

  /** Visible in the library. New templates start hidden until the operator has looked at them. */
  @Prop({ required: true, default: false })
  active: boolean;

  /** Highest version number handed out (versions are numbered 1, 2, 3...; a failed upload may skip one). */
  @Prop({ required: true, default: 0 })
  lastVersion: number;

  @Prop({ type: CurrentColoringVersionSchema, default: null })
  current: CurrentColoringVersion | null;

  createdAt: Date;
  updatedAt: Date;
}
export type ColoringTemplateDocument = HydratedDocument<ColoringTemplate>;
export const ColoringTemplateSchema = SchemaFactory.createForClass(ColoringTemplate);
ColoringTemplateSchema.index({ active: 1, category: 1, difficulty: 1, sortOrder: 1, _id: 1 }, { name: 'library' });
ColoringTemplateSchema.index({ active: 1, sortOrder: 1, _id: 1 }, { name: 'library_all' });

/** One immutable version of a template. Never deleted, so drafts made on old versions keep working. */
@Schema({
  collection: 'coloring_template_versions',
  versionKey: false,
  timestamps: { createdAt: true, updatedAt: false },
})
export class ColoringTemplateVersion {
  _id: Types.ObjectId;

  @Prop({ type: SchemaTypes.ObjectId, required: true })
  templateId: Types.ObjectId;

  @Prop({ required: true, min: 1 })
  version: number;

  @Prop({ required: true })
  modelSchema: number;

  @Prop({ required: true, min: 1 })
  regionCount: number;

  @Prop({ type: [Number], required: true })
  viewBox: number[];

  @Prop({ required: true, min: 1 })
  modelBytes: number;

  @Prop({ required: true })
  sha256: string;

  @Prop({ required: true })
  hasPreview: boolean;

  @Prop({ type: [String], default: [] })
  warnings: string[];

  createdAt: Date;
}
export const ColoringTemplateVersionSchema = SchemaFactory.createForClass(ColoringTemplateVersion);
ColoringTemplateVersionSchema.index({ templateId: 1, version: 1 }, { unique: true, name: 'one_per_version' });

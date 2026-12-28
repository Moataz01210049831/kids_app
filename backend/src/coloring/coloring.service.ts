import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  type OnModuleInit,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { type Connection, type QueryFilter, type Model, Types } from 'mongoose';

import type {
  ColoringLibraryPageDto,
  ColoringLibraryQuery,
  ColoringTemplateSummaryDto,
  CreateColoringTemplateDto,
  OperatorColoringListQuery,
  UpdateColoringTemplateDto,
} from './coloring.dto';
import {
  COLORING_SLUG,
  COLORING_TITLE_MAX,
  ColoringTemplate,
  type ColoringTemplateDocument,
  ColoringTemplateVersion,
} from './coloring.schema';
import {
  ColoringFileMissing,
  ColoringStorage,
  ColoringStorageUnavailable,
  type ColoringFile,
} from './storage/coloring-storage';
import {
  COLORING_CATEGORIES,
  COLORING_DIFFICULTIES,
  type ColoringCategory,
  type ColoringDifficulty,
  type ConversionResult,
  convertTemplate,
  difficultyWarning,
  serializeModel,
} from './svg/convert-template';
import { renderPreview } from './svg/render-preview';
import { SvgRejected } from './svg/svg-error';

const SAFE_LINE = /^[^\p{Cc}\u202A-\u202E\u2066-\u2069<>]*$/u;
const DEFAULT_PAGE = 24;

export interface UploadedSvg {
  buffer: Buffer;
  size: number;
}

export const coloringNotFound = () =>
  new NotFoundException({ message: 'Coloring template not found', code: 'coloring_template_not_found' });

/** Operator view of a template. */
export interface OperatorTemplateDto {
  id: string;
  titleAr: string;
  titleEn: string;
  category: ColoringCategory;
  difficulty: ColoringDifficulty;
  sortOrder: number;
  active: boolean;
  currentVersion: number | null;
  regionCount: number | null;
  hasPreview: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface OperatorVersionDto {
  version: number;
  regionCount: number;
  modelBytes: number;
  sha256: string;
  hasPreview: boolean;
  warnings: string[];
  createdAt: string;
}

export interface ValidationReport {
  valid: true;
  regionCount: number;
  warnings: string[];
  smallRegions: string[];
  hints: ConversionResult['hints'];
  modelBytes: number;
  previewAvailable: boolean;
}

@Injectable()
export class ColoringService implements OnModuleInit {
  private readonly logger = new Logger('Coloring');

  constructor(
    @InjectModel(ColoringTemplate.name) private readonly templates: Model<ColoringTemplate>,
    @InjectModel(ColoringTemplateVersion.name) private readonly versions: Model<ColoringTemplateVersion>,
    private readonly storage: ColoringStorage,
    @InjectConnection() private readonly connection: Connection,
  ) {}

  /**
   * autoIndex is off in production: the unique slug and {templateId, version} indexes (and the library
   * indexes) are ensured explicitly once connected. Additive only; existing collections are not touched.
   */
  onModuleInit(): void {
    this.connection
      .asPromise()
      .then(() => Promise.all([this.templates.createIndexes(), this.versions.createIndexes()]))
      .catch((error: Error) => this.logger.warn(`Could not ensure coloring indexes: ${error.name}`));
  }

  // ---------- library ----------

  /** Visible templates with their current version, in sortOrder, page by page. */
  async library(query: ColoringLibraryQuery): Promise<ColoringLibraryPageDto> {
    const limit = query.limit ?? DEFAULT_PAGE;
    const filter: QueryFilter<ColoringTemplate> = { active: true, current: { $ne: null } };
    if (query.category) filter.category = query.category;
    if (query.difficulty) filter.difficulty = query.difficulty;
    if (query.cursor) {
      const after = decodeCursor(query.cursor);
      filter.$or = [{ sortOrder: { $gt: after.sortOrder } }, { sortOrder: after.sortOrder, _id: { $gt: after.id } }];
    }
    const rows = await this.templates
      .find(filter)
      .sort({ sortOrder: 1, _id: 1 })
      .limit(limit + 1)
      .lean()
      .exec();
    const page = rows.slice(0, limit);
    const last = page[page.length - 1];
    return {
      items: page.map(toSummary),
      nextCursor: rows.length > limit && last ? encodeCursor(last.sortOrder, last._id) : null,
    };
  }

  /**
   * The model of any existing version, even of a hidden template or an older version: drafts on
   * devices keep working after a template is updated or hidden.
   */
  async modelFile(slug: string, version: number): Promise<Buffer> {
    return this.readVersionFile(slug, version, 'model.json');
  }

  async previewFile(slug: string, version: number): Promise<Buffer> {
    return this.readVersionFile(slug, version, 'preview.webp');
  }

  // ---------- operator ----------

  /** Checks a file without saving anything. */
  async validate(file: UploadedSvg | undefined): Promise<{ report: ValidationReport; preview: Buffer | null }> {
    const result = this.convert(file);
    const preview = await renderPreview(result.body);
    const warnings = [...result.warnings];
    const difficulty = (COLORING_DIFFICULTIES as readonly string[]).includes(result.hints.difficulty ?? '')
      ? difficultyWarning(result.hints.difficulty as ColoringDifficulty, result.regionCount)
      : null;
    if (difficulty) warnings.push(difficulty);
    return {
      report: {
        valid: true,
        regionCount: result.regionCount,
        warnings,
        smallRegions: result.smallRegions,
        hints: result.hints,
        modelBytes: serializeModel(result.body, result.hints.slug ?? 'template', 1).json.length,
        previewAvailable: preview !== null,
      },
      preview,
    };
  }

  /** A new template with version 1, hidden until the operator activates it. */
  async create(
    file: UploadedSvg | undefined,
    dto: CreateColoringTemplateDto,
  ): Promise<OperatorTemplateDto & { warnings: string[]; smallRegions: string[] }> {
    const result = this.convert(file);
    const fields = resolveFields(dto, result.hints);
    this.assertStorage();
    let template: ColoringTemplateDocument;
    try {
      template = await this.templates.create({ ...fields, active: false, lastVersion: 1, current: null });
    } catch (error) {
      if ((error as { code?: number }).code === 11000) {
        throw new ConflictException({ message: 'A template with this slug already exists', code: 'slug_taken' });
      }
      throw error;
    }
    try {
      const saved = await this.saveVersion(template, 1, file!, result, true);
      this.logger.log(`Template ${fields.slug} created (version 1, hidden)`);
      return { ...toOperatorDto(saved.template), warnings: saved.warnings, smallRegions: result.smallRegions };
    } catch (error) {
      await this.templates.deleteOne({ _id: template._id }).exec();
      throw error;
    }
  }

  async addVersion(
    slug: string,
    file: UploadedSvg | undefined,
    makeCurrent: boolean,
  ): Promise<OperatorTemplateDto & { version: number; warnings: string[]; smallRegions: string[] }> {
    const result = this.convert(file);
    this.assertStorage();
    const template = await this.templates
      .findOneAndUpdate({ slug: checkSlug(slug) }, { $inc: { lastVersion: 1 } }, { new: true })
      .exec();
    if (!template) throw coloringNotFound();
    const version = template.lastVersion;
    const saved = await this.saveVersion(template, version, file!, result, makeCurrent);
    this.logger.log(`Template ${template.slug}: version ${version} added${makeCurrent ? ' (current)' : ''}`);
    return {
      ...toOperatorDto(saved.template),
      version,
      warnings: saved.warnings,
      smallRegions: result.smallRegions,
    };
  }

  /** Rollback (or forward) to an existing version. */
  async setCurrent(slug: string, version: number): Promise<OperatorTemplateDto> {
    const template = await this.findTemplate(slug);
    const record = await this.versions.findOne({ templateId: template._id, version }).lean().exec();
    if (!record) {
      throw new NotFoundException({ message: 'This version does not exist', code: 'coloring_version_not_found' });
    }
    const updated = await this.templates
      .findByIdAndUpdate(
        template._id,
        {
          $set: {
            current: {
              version,
              regionCount: record.regionCount,
              sha256: record.sha256,
              hasPreview: record.hasPreview,
            },
          },
        },
        { new: true },
      )
      .exec();
    this.logger.log(`Template ${template.slug}: current version set to ${version}`);
    return toOperatorDto(updated!);
  }

  async setActive(slug: string, active: boolean): Promise<OperatorTemplateDto> {
    const template = await this.findTemplate(slug);
    if (active && !template.current) {
      throw new ConflictException({ message: 'The template has no version yet', code: 'no_current_version' });
    }
    template.active = active;
    await template.save();
    this.logger.log(`Template ${template.slug} ${active ? 'activated' : 'deactivated'}`);
    return toOperatorDto(template);
  }

  async update(slug: string, dto: UpdateColoringTemplateDto): Promise<OperatorTemplateDto> {
    const template = await this.findTemplate(slug);
    const changes = Object.fromEntries(Object.entries(dto).filter(([, value]) => value !== undefined));
    if (Object.keys(changes).length === 0) return toOperatorDto(template);
    template.set(changes);
    await template.save();
    this.logger.log(`Template ${template.slug}: details updated`);
    return toOperatorDto(template);
  }

  async operatorList(query: OperatorColoringListQuery): Promise<OperatorTemplateDto[]> {
    const filter: QueryFilter<ColoringTemplate> = {};
    if (query.active !== undefined) filter.active = query.active;
    if (query.category) filter.category = query.category;
    const rows = await this.templates.find(filter).sort({ sortOrder: 1, _id: 1 }).limit(1000).exec();
    return rows.map(toOperatorDto);
  }

  async operatorGet(slug: string): Promise<OperatorTemplateDto & { versions: OperatorVersionDto[] }> {
    const template = await this.findTemplate(slug);
    const versions = await this.versions.find({ templateId: template._id }).sort({ version: -1 }).lean().exec();
    return {
      ...toOperatorDto(template),
      versions: versions.map((v) => ({
        version: v.version,
        regionCount: v.regionCount,
        modelBytes: v.modelBytes,
        sha256: v.sha256,
        hasPreview: v.hasPreview,
        warnings: v.warnings,
        createdAt: v.createdAt.toISOString(),
      })),
    };
  }

  // ---------- helpers ----------

  private convert(file: UploadedSvg | undefined): ConversionResult {
    if (!file?.buffer?.length) {
      throw new BadRequestException({ message: 'Attach the SVG file in the "svg" field', code: 'svg_missing' });
    }
    try {
      return convertTemplate(file.buffer);
    } catch (error) {
      if (error instanceof SvgRejected) {
        throw new BadRequestException({ message: error.detail, code: `svg_${error.code}` });
      }
      throw error;
    }
  }

  /**
   * Files first (model, preview, original), then the version record, then (optionally) the template's
   * current version. If anything fails, this version's files are removed again.
   */
  private async saveVersion(
    template: ColoringTemplateDocument,
    version: number,
    file: UploadedSvg,
    result: ConversionResult,
    makeCurrent: boolean,
  ): Promise<{ template: ColoringTemplateDocument; warnings: string[] }> {
    const id = template._id.toHexString();
    const { json, sha256 } = serializeModel(result.body, template.slug, version);
    const preview = await renderPreview(result.body);
    const warnings = [...result.warnings];
    const mismatch = difficultyWarning(template.difficulty, result.regionCount);
    if (mismatch) warnings.push(mismatch);
    try {
      await this.storage.put(id, version, 'model.json', json);
      if (preview) await this.storage.put(id, version, 'preview.webp', preview);
      await this.storage.put(id, version, 'source.svg', file.buffer);
      await this.versions.create({
        templateId: template._id,
        version,
        modelSchema: result.body.schema,
        regionCount: result.regionCount,
        viewBox: result.body.viewBox,
        modelBytes: json.length,
        sha256,
        hasPreview: preview !== null,
        warnings,
      });
    } catch (error) {
      await this.storage.removeVersion(id, version).catch(() => undefined);
      if (error instanceof ColoringStorageUnavailable) throw storageUnavailable();
      throw error;
    }
    if (!makeCurrent) return { template, warnings };
    const updated = await this.templates
      .findByIdAndUpdate(
        template._id,
        { $set: { current: { version, regionCount: result.regionCount, sha256, hasPreview: preview !== null } } },
        { new: true },
      )
      .exec();
    return { template: updated ?? template, warnings };
  }

  private async readVersionFile(slug: string, version: number, file: ColoringFile): Promise<Buffer> {
    if (!COLORING_SLUG.test(slug) || !Number.isInteger(version) || version < 1) throw coloringNotFound();
    const template = await this.templates.findOne({ slug }, { _id: 1 }).lean().exec();
    if (!template) throw coloringNotFound();
    const exists = await this.versions.exists({ templateId: template._id, version }).exec();
    if (!exists) throw coloringNotFound();
    try {
      return await this.storage.read(template._id.toHexString(), version, file);
    } catch (error) {
      if (error instanceof ColoringFileMissing) throw coloringNotFound();
      if (error instanceof ColoringStorageUnavailable) throw storageUnavailable();
      throw error;
    }
  }

  private async findTemplate(slug: string): Promise<ColoringTemplateDocument> {
    const template = await this.templates.findOne({ slug: checkSlug(slug) }).exec();
    if (!template) throw coloringNotFound();
    return template;
  }

  private assertStorage(): void {
    if (!this.storage.isReady()) throw storageUnavailable();
  }
}

function storageUnavailable() {
  return new ServiceUnavailableException({ message: 'Template storage is unavailable', code: 'storage_unavailable' });
}

function checkSlug(slug: string): string {
  if (!COLORING_SLUG.test(slug)) throw coloringNotFound();
  return slug;
}

/** Fields from the form, falling back to the SVG's data-* attributes, validated like the form. */
function resolveFields(dto: CreateColoringTemplateDto, hints: ConversionResult['hints']) {
  const pick = (value: string | undefined, hint: string | undefined) => value ?? hint?.trim().replace(/\s+/g, ' ');
  const slug = pick(dto.slug, hints.slug);
  const titleAr = pick(dto.titleAr, hints.titleAr);
  const titleEn = pick(dto.titleEn, hints.titleEn);
  const category = pick(dto.category, hints.category);
  const difficulty = pick(dto.difficulty, hints.difficulty);
  const invalid = (field: string) =>
    new BadRequestException({ message: `${field} is missing or invalid`, code: 'invalid_template_fields' });
  if (!slug || !COLORING_SLUG.test(slug)) throw invalid('slug');
  for (const [name, title] of [
    ['titleAr', titleAr],
    ['titleEn', titleEn],
  ] as const) {
    if (!title || title.length > COLORING_TITLE_MAX || !SAFE_LINE.test(title)) throw invalid(name);
  }
  if (!category || !(COLORING_CATEGORIES as readonly string[]).includes(category)) throw invalid('category');
  if (!difficulty || !(COLORING_DIFFICULTIES as readonly string[]).includes(difficulty)) throw invalid('difficulty');
  return {
    slug,
    titleAr: titleAr!,
    titleEn: titleEn!,
    category: category as ColoringCategory,
    difficulty: difficulty as ColoringDifficulty,
    sortOrder: dto.sortOrder ?? 0,
  };
}

type TemplateRow = Pick<
  ColoringTemplate,
  'slug' | 'titleAr' | 'titleEn' | 'category' | 'difficulty' | 'current' | 'updatedAt'
>;

function toSummary(row: TemplateRow): ColoringTemplateSummaryDto {
  return {
    id: row.slug,
    version: row.current!.version,
    titleAr: row.titleAr,
    titleEn: row.titleEn,
    category: row.category,
    difficulty: row.difficulty,
    regionCount: row.current!.regionCount,
    hasPreview: row.current!.hasPreview,
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toOperatorDto(t: ColoringTemplate): OperatorTemplateDto {
  return {
    id: t.slug,
    titleAr: t.titleAr,
    titleEn: t.titleEn,
    category: t.category,
    difficulty: t.difficulty,
    sortOrder: t.sortOrder,
    active: t.active,
    currentVersion: t.current?.version ?? null,
    regionCount: t.current?.regionCount ?? null,
    hasPreview: t.current?.hasPreview ?? false,
    createdAt: t.createdAt.toISOString(),
    updatedAt: t.updatedAt.toISOString(),
  };
}

function encodeCursor(sortOrder: number, id: Types.ObjectId): string {
  return Buffer.from(`${sortOrder}.${id.toHexString()}`, 'latin1').toString('base64url');
}

function decodeCursor(cursor: string): { sortOrder: number; id: Types.ObjectId } {
  const match = /^(-?\d{1,6})\.([a-f0-9]{24})$/.exec(Buffer.from(cursor, 'base64url').toString('latin1'));
  if (!match) throw new BadRequestException({ message: 'Invalid cursor', code: 'invalid_cursor' });
  return { sortOrder: Number(match[1]), id: new Types.ObjectId(match[2]) };
}

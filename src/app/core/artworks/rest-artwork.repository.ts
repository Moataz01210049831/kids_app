import { HttpClient, HttpErrorResponse, HttpEventType, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { catchError, filter, firstValueFrom, from, map, type Observable, switchMap, throwError } from 'rxjs';

import { API_BASE_URL } from '../api/api-config';
import type { PublicationState, ReactionId, RejectionReasonId, ReportReasonId } from '../models';
import {
  ArtworkError,
  type ArtworkAudience,
  type ArtworkChanges,
  type ArtworkImageVariant,
  type ArtworkRepository,
  type ArtworkUploadEvent,
  type ArtworkUploadInput,
  type ExploreQuery,
  type PublicationDecision,
} from '../repositories/artwork.repository';

import type {
  ApiArtwork,
  ApiArtworkPage,
  ApiArtworkUsage,
  ApiExploreArtwork,
  ApiExplorePage,
  ApiExploreReactions,
  ApiPublicationEvent,
  ApiPublicationSummary,
  ApiBlockedArtist,
  ApiReportResult,
} from './artwork-api.types';

const PUBLICATION_CONFLICTS: Record<string, ArtworkError['code']> = {
  invalid_state: 'invalid-state',
  content_changed: 'content-changed',
  stale_decision: 'stale-decision',
  publication_blocked: 'blocked',
  child_inactive: 'child-unavailable',
  hide_limit_reached: 'hide-limit',
  block_limit_reached: 'hide-limit',
};

interface ErrorFields {
  code?: string;
  scope?: string;
}

/** Reads the error body, which is a Blob for image requests. */
async function errorFields(error: HttpErrorResponse): Promise<ErrorFields> {
  const body: unknown = error.error;
  if (typeof Blob !== 'undefined' && body instanceof Blob) {
    try {
      return JSON.parse(await body.text()) as ErrorFields;
    } catch {
      return {};
    }
  }
  return (body as ErrorFields | null) ?? {};
}

export async function toArtworkError(error: unknown): Promise<ArtworkError> {
  if (error instanceof ArtworkError) return error;
  if (!(error instanceof HttpErrorResponse)) return new ArtworkError('unknown');
  const { code, scope } = await errorFields(error);
  switch (error.status) {
    case 0:
      return new ArtworkError('network');
    case 400:
      return new ArtworkError(code === 'notice_outdated' ? 'notice-outdated' : 'invalid-input');
    case 401:
      return new ArtworkError(code === 'parent_locked' ? 'parent-locked' : 'session-expired');
    case 403:
      if (code === 'terms_acceptance_required') return new ArtworkError('terms-required');
      return new ArtworkError(code === 'own_artwork' ? 'own-artwork' : 'session-expired');
    case 404:
      return new ArtworkError(code === 'child_not_found' ? 'child-unavailable' : 'not-found');
    case 409:
      if (code === 'quota_exceeded') {
        return new ArtworkError(
          scope === 'child' ? 'quota-child' : scope === 'storage' ? 'quota-storage' : 'quota-parent',
        );
      }
      return new ArtworkError(PUBLICATION_CONFLICTS[code ?? ''] ?? 'unknown');
    case 413:
      return new ArtworkError('too-large');
    case 415:
      return new ArtworkError('unsupported-type');
    case 422:
      return new ArtworkError(code === 'image_dimensions' ? 'dimensions' : 'corrupt');
    case 429:
      if (code === 'publication_rate_limited') return new ArtworkError('rate-limited');
      if (code === 'report_rate_limited') return new ArtworkError('report-limit');
      return new ArtworkError('busy');
    case 503:
      return new ArtworkError(code === 'server_busy' ? 'busy' : 'unavailable');
    default:
      return new ArtworkError(error.status >= 500 ? 'network' : 'unknown');
  }
}

/**
 * /v1/child-session/artworks (the active child's own) and /v1/artworks (the parent's view).
 * The auth interceptor adds the current mode's token; no owner id is ever sent.
 */
@Injectable()
export class RestArtworkRepository implements ArtworkRepository {
  private readonly http = inject(HttpClient);
  private readonly api = inject(API_BASE_URL);

  upload(input: ArtworkUploadInput): Observable<ArtworkUploadEvent> {
    const form = new FormData();
    form.append('title', input.title.trim());
    if (input.description.trim()) form.append('description', input.description.trim());
    form.append('category', input.category);
    form.append('clientUploadId', input.clientUploadId);
    // The server identifies the image from its content; the name is not used.
    form.append('image', input.image, 'artwork');
    return this.http
      .post<ApiArtwork>(`${this.api}/child-session/artworks`, form, { reportProgress: true, observe: 'events' })
      .pipe(
        map((event): ArtworkUploadEvent | null => {
          if (event.type === HttpEventType.UploadProgress) {
            return { type: 'progress', loaded: event.loaded, total: event.total ?? null };
          }
          if (event.type === HttpEventType.Response && event.body) return { type: 'done', artwork: event.body };
          return null;
        }),
        filter((event): event is ArtworkUploadEvent => event !== null),
        catchError((error: unknown) => from(toArtworkError(error)).pipe(switchMap((e) => throwError(() => e)))),
      );
  }

  listMine(cursor?: string | null, limit?: number): Promise<ApiArtworkPage> {
    return this.call(
      this.http.get<ApiArtworkPage>(`${this.api}/child-session/artworks`, { params: page(cursor, limit) }),
    );
  }

  getMine(id: string): Promise<ApiArtwork> {
    return this.call(this.http.get<ApiArtwork>(`${this.api}/child-session/artworks/${encodeURIComponent(id)}`));
  }

  updateMine(id: string, changes: ArtworkChanges): Promise<ApiArtwork> {
    const body: Record<string, string> = {};
    if (changes.title !== undefined) body['title'] = changes.title.trim();
    if (changes.description !== undefined) body['description'] = changes.description.trim();
    if (changes.category !== undefined) body['category'] = changes.category;
    return this.call(this.http.patch<ApiArtwork>(`${this.api}/child-session/artworks/${encodeURIComponent(id)}`, body));
  }

  async removeMine(id: string): Promise<void> {
    await this.call(this.http.delete<void>(`${this.api}/child-session/artworks/${encodeURIComponent(id)}`));
  }

  requestPublication(id: string): Promise<ApiArtwork> {
    return this.call(this.http.post<ApiArtwork>(`${this.mineUrl(id)}/publication-request`, null));
  }

  withdrawPublication(id: string): Promise<ApiArtwork> {
    return this.call(this.http.delete<ApiArtwork>(`${this.mineUrl(id)}/publication-request`));
  }

  listForParent(
    options: { childId?: string; state?: PublicationState; cursor?: string | null; limit?: number } = {},
  ): Promise<ApiArtworkPage> {
    let params = page(options.cursor, options.limit);
    if (options.childId) params = params.set('childId', options.childId);
    if (options.state) params = params.set('state', options.state);
    return this.call(this.http.get<ApiArtworkPage>(`${this.api}/artworks`, { params }));
  }

  getForParent(id: string): Promise<ApiArtwork> {
    return this.call(this.http.get<ApiArtwork>(`${this.api}/artworks/${encodeURIComponent(id)}`));
  }

  async removeForParent(id: string): Promise<void> {
    await this.call(this.http.delete<void>(`${this.api}/artworks/${encodeURIComponent(id)}`));
  }

  usage(): Promise<ApiArtworkUsage> {
    return this.call(this.http.get<ApiArtworkUsage>(`${this.api}/artworks/usage`));
  }

  approve(id: string, decision: PublicationDecision, noticeVersion: number): Promise<ApiArtwork> {
    return this.call(
      this.http.post<ApiArtwork>(`${this.parentUrl(id)}/approve`, {
        revision: decision.revision,
        contentVersion: decision.contentVersion,
        acknowledgedNotice: true,
        noticeVersion,
      }),
    );
  }

  reject(id: string, decision: PublicationDecision, reason: RejectionReasonId): Promise<ApiArtwork> {
    return this.call(
      this.http.post<ApiArtwork>(`${this.parentUrl(id)}/reject`, {
        revision: decision.revision,
        contentVersion: decision.contentVersion,
        reason,
      }),
    );
  }

  unpublish(id: string): Promise<ApiArtwork> {
    return this.call(this.http.post<ApiArtwork>(`${this.parentUrl(id)}/unpublish`, null));
  }

  history(id: string): Promise<ApiPublicationEvent[]> {
    return this.call(this.http.get<ApiPublicationEvent[]>(`${this.parentUrl(id)}/history`));
  }

  publicationSummary(): Promise<ApiPublicationSummary> {
    return this.call(this.http.get<ApiPublicationSummary>(`${this.api}/artworks/summary/publication`));
  }

  explore(query: ExploreQuery): Promise<ApiExplorePage> {
    let params = page(query.cursor, query.limit).set('sort', query.sort);
    if (query.category) params = params.set('category', query.category);
    const q = query.q?.trim().replace(/\s+/g, ' ');
    if (q) params = params.set('q', q);
    return this.call(this.http.get<ApiExplorePage>(`${this.api}/explore/artworks`, { params }));
  }

  exploreDetails(id: string): Promise<ApiExploreArtwork> {
    return this.call(this.http.get<ApiExploreArtwork>(this.exploreUrl(id)));
  }

  react(id: string, reaction: ReactionId): Promise<ApiExploreReactions> {
    const url = `${this.exploreUrl(id)}/reactions/${encodeURIComponent(reaction)}`;
    return this.call(this.http.put<ApiExploreReactions>(url, null));
  }

  unreact(id: string, reaction: ReactionId): Promise<ApiExploreReactions> {
    const url = `${this.exploreUrl(id)}/reactions/${encodeURIComponent(reaction)}`;
    return this.call(this.http.delete<ApiExploreReactions>(url));
  }

  report(id: string, reason: ReportReasonId): Promise<ApiReportResult> {
    return this.call(this.http.post<ApiReportResult>(`${this.exploreUrl(id)}/report`, { reason }));
  }

  async hide(id: string): Promise<void> {
    await this.call(this.http.post<void>(`${this.exploreUrl(id)}/hide`, null));
  }

  reportArtist(id: string, reason: ReportReasonId): Promise<ApiReportResult> {
    return this.call(this.http.post<ApiReportResult>(`${this.exploreUrl(id)}/report-artist`, { reason }));
  }

  async hideArtist(id: string): Promise<void> {
    await this.call(this.http.post<void>(`${this.exploreUrl(id)}/hide-artist`, null));
  }

  blockedArtists(): Promise<ApiBlockedArtist[]> {
    return this.call(this.http.get<ApiBlockedArtist[]>(`${this.api}/blocked-artists`));
  }

  async unblockArtist(blockId: string): Promise<void> {
    await this.call(this.http.delete<void>(`${this.api}/blocked-artists/${encodeURIComponent(blockId)}`));
  }

  fetchImage(audience: ArtworkAudience, id: string, variant: ArtworkImageVariant): Promise<Blob> {
    const base =
      audience === 'child' ? 'child-session/artworks' : audience === 'explore' ? 'explore/artworks' : 'artworks';
    return this.call(
      this.http.get(`${this.api}/${base}/${encodeURIComponent(id)}/${variant}`, { responseType: 'blob' }),
    );
  }

  private mineUrl(id: string): string {
    return `${this.api}/child-session/artworks/${encodeURIComponent(id)}`;
  }

  private parentUrl(id: string): string {
    return `${this.api}/artworks/${encodeURIComponent(id)}`;
  }

  private exploreUrl(id: string): string {
    return `${this.api}/explore/artworks/${encodeURIComponent(id)}`;
  }

  private async call<T>(request: Observable<T>): Promise<T> {
    try {
      return await firstValueFrom(request);
    } catch (error) {
      throw await toArtworkError(error);
    }
  }
}

function page(cursor?: string | null, limit?: number): HttpParams {
  let params = new HttpParams();
  if (cursor) params = params.set('cursor', cursor);
  if (limit) params = params.set('limit', String(limit));
  return params;
}

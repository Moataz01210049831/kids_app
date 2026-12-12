import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom, type Observable } from 'rxjs';

import { API_BASE_URL } from '../api/api-config';
import type { ApiChild, ApiChildProfile, ApiErrorBody } from '../auth/auth-api.types';
import type { ChildProfile, ChildProfileInput, ChildSummary } from '../models';
import { ChildrenError, type ChildrenRepository } from '../repositories/children.repository';

import { ageGroupForAge } from './age';

export function toChildProfile(child: ApiChild): ChildProfile {
  return {
    id: child.id,
    nickname: child.displayName,
    age: child.age,
    ageGroup: ageGroupForAge(child.age),
    avatarId: child.avatarId,
    interests: [...child.interests],
    status: child.status,
    dateOfBirth: child.dateOfBirth,
  };
}

export function toChildSummary(child: ApiChildProfile): ChildSummary {
  return {
    id: child.id,
    nickname: child.displayName,
    age: child.age,
    ageGroup: ageGroupForAge(child.age),
    avatarId: child.avatarId,
  };
}

export function toChildrenError(error: unknown): ChildrenError {
  if (error instanceof ChildrenError) return error;
  if (!(error instanceof HttpErrorResponse)) return new ChildrenError('unknown');
  const code = (error.error as Partial<ApiErrorBody> | null)?.code;
  switch (error.status) {
    case 0:
      return new ChildrenError('network');
    case 400:
      return new ChildrenError('invalid-input');
    case 401:
      return new ChildrenError(code === 'parent_locked' ? 'parent-locked' : 'session-expired');
    case 404:
      return new ChildrenError('not-found');
    case 409:
      if (code === 'children_limit_reached') return new ChildrenError('limit-reached');
      if (code === 'child_inactive') return new ChildrenError('inactive');
      return new ChildrenError('unknown');
    default:
      return new ChildrenError(error.status >= 500 ? 'network' : 'unknown');
  }
}

function toBody(input: Partial<ChildProfileInput>): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  if (input.nickname !== undefined) body['displayName'] = input.nickname.trim();
  if (input.dateOfBirth !== undefined) body['dateOfBirth'] = input.dateOfBirth;
  if (input.avatarId !== undefined) body['avatarId'] = input.avatarId;
  if (input.interests !== undefined) body['interests'] = [...input.interests];
  return body;
}

/** /v1/children and /v1/child-session/siblings. The auth interceptor adds the token of the current mode. */
@Injectable()
export class RestChildrenRepository implements ChildrenRepository {
  private readonly http = inject(HttpClient);
  private readonly api = inject(API_BASE_URL);

  async list(): Promise<ChildProfile[]> {
    const { items } = await this.call(this.http.get<{ items: ApiChild[] }>(`${this.api}/children`));
    return items.map(toChildProfile);
  }

  async profiles(): Promise<ChildSummary[]> {
    const { items } = await this.call(this.http.get<{ items: ApiChildProfile[] }>(`${this.api}/children/profiles`));
    return items.map(toChildSummary);
  }

  async siblings(): Promise<ChildSummary[]> {
    const url = `${this.api}/child-session/siblings`;
    const { items } = await this.call(this.http.get<{ items: ApiChildProfile[] }>(url));
    return items.map(toChildSummary);
  }

  async create(input: ChildProfileInput): Promise<ChildProfile> {
    return toChildProfile(await this.call(this.http.post<ApiChild>(`${this.api}/children`, toBody(input))));
  }

  async update(id: string, changes: Partial<ChildProfileInput>): Promise<ChildProfile> {
    return toChildProfile(await this.call(this.http.patch<ApiChild>(this.url(id), toBody(changes))));
  }

  async setActive(id: string, active: boolean): Promise<ChildProfile> {
    const url = `${this.url(id)}/${active ? 'activate' : 'deactivate'}`;
    return toChildProfile(await this.call(this.http.post<ApiChild>(url, {})));
  }

  async remove(id: string): Promise<void> {
    await this.call(this.http.delete<void>(this.url(id)));
  }

  private url(id: string): string {
    return `${this.api}/children/${encodeURIComponent(id)}`;
  }

  private async call<T>(request: Observable<T>): Promise<T> {
    try {
      return await firstValueFrom(request);
    } catch (error) {
      throw toChildrenError(error);
    }
  }
}

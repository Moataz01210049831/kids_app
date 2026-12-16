import type { Provider } from '@angular/core';

import { environment } from '../../../environments/environment';
import { RestArtworkRepository } from '../artworks/rest-artwork.repository';
import { ACCESS_TOKEN_SOURCE } from '../auth/access-token-source';
import { RestAuthRepository } from '../auth/rest-auth.repository';
import { RestChildrenRepository } from '../children/rest-children.repository';

import { ARTWORK_REPOSITORY } from './artwork.repository';
import { AUTH_REPOSITORY } from './auth.repository';
import { CHILDREN_REPOSITORY } from './children.repository';
import { DEVICE_SESSION } from './device-session';

/**
 * Binds repository interfaces to their implementations: the NestJS REST API is the only backend
 * (authentication, child profiles, server-enforced child sessions, artworks). There is no fallback to mock data.
 *
 * The Firebase code is kept in core/firebase but can't be selected any more: it has no child sessions
 * (Phase 3), so running it would silently drop the server-side protections.
 */
export function provideRepositories(): Provider[] {
  if (environment.authBackend !== 'rest') {
    throw new Error(
      `authBackend '${environment.authBackend}' is not supported: child profiles and child sessions need the REST API.`,
    );
  }
  return [
    RestAuthRepository,
    { provide: AUTH_REPOSITORY, useExisting: RestAuthRepository },
    { provide: ACCESS_TOKEN_SOURCE, useExisting: RestAuthRepository },
    { provide: DEVICE_SESSION, useExisting: RestAuthRepository },
    { provide: CHILDREN_REPOSITORY, useClass: RestChildrenRepository },
    { provide: ARTWORK_REPOSITORY, useClass: RestArtworkRepository },
  ];
}

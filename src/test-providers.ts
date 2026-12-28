import type { Provider } from '@angular/core';

import { MemoryColoringDb } from './app/coloring/storage/coloring-db';
import { COLORING_DB_FACTORY } from './app/coloring/storage/coloring-db.provider';
import { ARTWORK_REPOSITORY } from './app/core/repositories/artwork.repository';
import { MockArtworkRepository } from './app/core/testing/mock-artwork.repository';
import { provideMockAuth } from './app/core/testing/mock-auth.repository';

// Providers for every unit test (angular.json → test → providersFile). Specs can override them.
const providers: Provider[] = [
  ...provideMockAuth(),
  MockArtworkRepository,
  { provide: ARTWORK_REPOSITORY, useExisting: MockArtworkRepository },
  // Coloring drafts and cache: a fresh in-memory database for every test (never the browser's IndexedDB).
  { provide: COLORING_DB_FACTORY, useValue: () => Promise.resolve(new MemoryColoringDb()) },
];
export default providers;

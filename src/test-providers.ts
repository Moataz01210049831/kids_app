import type { Provider } from '@angular/core';

import { ARTWORK_REPOSITORY } from './app/core/repositories/artwork.repository';
import { MockArtworkRepository } from './app/core/testing/mock-artwork.repository';
import { provideMockAuth } from './app/core/testing/mock-auth.repository';

// Providers for every unit test (angular.json → test → providersFile). Specs can override them.
const providers: Provider[] = [
  ...provideMockAuth(),
  MockArtworkRepository,
  { provide: ARTWORK_REPOSITORY, useExisting: MockArtworkRepository },
];
export default providers;

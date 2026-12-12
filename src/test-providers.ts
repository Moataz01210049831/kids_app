import type { Provider } from '@angular/core';

import { provideMockAuth } from './app/core/testing/mock-auth.repository';

// Providers for every unit test (angular.json → test → providersFile). Specs can override them.
const providers: Provider[] = [...provideMockAuth()];
export default providers;

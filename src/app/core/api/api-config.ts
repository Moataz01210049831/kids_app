import { InjectionToken } from '@angular/core';

import { environment } from '../../../environments/environment';

/** Base URL of the REST API including the version, e.g. https://moatazhelwa.com/creativity-api/v1. */
export const API_BASE_URL = new InjectionToken<string>('API_BASE_URL', {
  providedIn: 'root',
  factory: () => environment.apiBaseUrl.replace(/\/+$/, ''),
});

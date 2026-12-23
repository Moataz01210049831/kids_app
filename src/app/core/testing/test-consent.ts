import { LEGAL_VERSION } from '../legal/legal-documents.generated';

/** What the sign-up form sends: the accepted legal documents and an adult birth year (age gate). */
export const TEST_CONSENT = { termsVersion: LEGAL_VERSION, birthYear: 1985 } as const;

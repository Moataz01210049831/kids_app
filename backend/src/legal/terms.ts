import { BadRequestException, ForbiddenException } from '@nestjs/common';

import { TERMS_VERSION } from './terms-version.generated';

export { TERMS_VERSION };

/** Account holders must be adults: the age gate only asks for the birth year, which is never stored. */
export const ADULT_AGE = 18;

export const TERMS_ERRORS = {
  /** The app shows an older version of the documents: it must load the current ones first. */
  termsOutdated: 'terms_outdated',
  /** The age gate said the person is under 18 (the message stays neutral). */
  adultRequired: 'adult_required',
  /** The account has not confirmed being an adult yet: the birth year is needed once. */
  birthYearRequired: 'birth_year_required',
  /** Sharing needs the parent account to have accepted the current documents. */
  termsAcceptanceRequired: 'terms_acceptance_required',
} as const;

/** Year-based (neutral) check: no day or month is ever asked. */
export function isAdultBirthYear(birthYear: number, now = new Date()): boolean {
  return now.getUTCFullYear() - birthYear >= ADULT_AGE;
}

export function hasCurrentTerms(user: { termsVersion?: string | null }): boolean {
  return user.termsVersion === TERMS_VERSION;
}

export function assertCurrentTermsVersion(termsVersion: string): void {
  if (termsVersion !== TERMS_VERSION) {
    throw new BadRequestException({
      message: 'Please read the current Terms of Use and Privacy Policy',
      code: TERMS_ERRORS.termsOutdated,
    });
  }
}

/** Neutral: says nothing about which age would pass. */
export function assertAdult(birthYear: number): void {
  if (!isAdultBirthYear(birthYear)) {
    throw new ForbiddenException({
      message: 'An adult (parent or guardian) must create and manage this account',
      code: TERMS_ERRORS.adultRequired,
    });
  }
}

export function termsAcceptanceRequired(): ForbiddenException {
  return new ForbiddenException({
    message: 'The parent account must accept the current Terms of Use before sharing',
    code: TERMS_ERRORS.termsAcceptanceRequired,
  });
}

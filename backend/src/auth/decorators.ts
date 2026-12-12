import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';

import type { AppRequestWithPrincipal } from './guards/access.guard';
import type { AccountPrincipal, AppRole, ChildPrincipal, Principal } from './auth.types';

export const IS_PUBLIC = 'auth:isPublic';
export const ROLES = 'auth:roles';
export const ALLOW_LOCKED_PARENT = 'auth:allowLockedParent';

/** Route needs no access token (health, register, login, refresh, logout). */
export const Public = () => SetMetadata(IS_PUBLIC, true);

/**
 * Roles allowed on a route. Without @Roles a route allows parents only, so a child token can
 * reach nothing unless a route opts in explicitly with @Roles('child').
 */
export const Roles = (...roles: AppRole[]) => SetMetadata(ROLES, roles);

/**
 * The route also works while the parent area is locked for inactivity: only routes that grant no
 * parent-only data (profile picker, starting a child session, password unlock).
 */
export const AllowLockedParent = () => SetMetadata(ALLOW_LOCKED_PARENT, true);

function principalOf(context: ExecutionContext): Principal {
  const principal = context.switchToHttp().getRequest<AppRequestWithPrincipal>().principal;
  if (!principal) throw new Error('Principal decorator used on a public route');
  return principal;
}

export const CurrentPrincipal = createParamDecorator((_: unknown, context: ExecutionContext): Principal =>
  principalOf(context),
);

/** The parent/moderator account. Throws (500, a programming error) if the route admitted a child. */
export const CurrentAccount = createParamDecorator((_: unknown, context: ExecutionContext): AccountPrincipal => {
  const principal = principalOf(context);
  if (principal.kind !== 'account') throw new Error('CurrentAccount used on a route that admits children');
  return principal;
});

/** The child. Throws (500, a programming error) if the route admitted an account. */
export const CurrentChild = createParamDecorator((_: unknown, context: ExecutionContext): ChildPrincipal => {
  const principal = principalOf(context);
  if (principal.kind !== 'child') throw new Error('CurrentChild used on a route that admits accounts');
  return principal;
});

import { Injectable, inject, signal } from '@angular/core';
import {
  Auth,
  EmailAuthProvider,
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  reauthenticateWithCredential,
  reload,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
} from '@angular/fire/auth';
import type { User } from '@angular/fire/auth';

import { AuthError } from '../repositories/auth.repository';
import type { AuthLoginInput, AuthRegisterInput, AuthRepository, AuthUser } from '../repositories/auth.repository';

import { toAuthErrorCode } from './auth-errors';

function toAuthUser(user: User | null): AuthUser | null {
  return user
    ? { uid: user.uid, email: user.email, displayName: user.displayName, emailVerified: user.emailVerified }
    : null;
}

/** Parent authentication with Firebase Auth (email and password). */
@Injectable()
export class FirebaseAuthRepository implements AuthRepository {
  private readonly auth = inject(Auth);
  private readonly current = signal<AuthUser | null | undefined>(undefined);

  readonly user = this.current.asReadonly();

  constructor() {
    this.auth.languageCode = 'ar';
    onAuthStateChanged(this.auth, (user) => this.current.set(toAuthUser(user)));
  }

  /** Resolves once Firebase has restored (or not) the saved session. */
  restore(): Promise<void> {
    return new Promise((resolve) => {
      const stop = onAuthStateChanged(this.auth, () => {
        stop();
        resolve();
      });
    });
  }

  register(input: AuthRegisterInput): Promise<AuthUser> {
    return this.run(async () => {
      const { user } = await createUserWithEmailAndPassword(this.auth, input.email.trim(), input.password);
      await updateProfile(user, { displayName: input.name.trim() });
      await sendEmailVerification(user);
      return this.refresh(user);
    });
  }

  login(input: AuthLoginInput): Promise<AuthUser> {
    return this.run(async () => {
      const { user } = await signInWithEmailAndPassword(this.auth, input.email.trim(), input.password);
      return this.refresh(user);
    });
  }

  logout(): Promise<void> {
    return this.run(() => signOut(this.auth));
  }

  sendEmailVerification(): Promise<void> {
    return this.run(async () => sendEmailVerification(this.requireUser()));
  }

  reloadUser(): Promise<AuthUser | null> {
    return this.run(async () => {
      const user = this.auth.currentUser;
      if (!user) return null;
      await reload(user);
      return this.refresh(user);
    });
  }

  sendPasswordReset(email: string): Promise<void> {
    return this.run(() => sendPasswordResetEmail(this.auth, email.trim()));
  }

  reauthenticate(password: string): Promise<void> {
    return this.run(async () => {
      const user = this.requireUser();
      if (!user.email) throw new AuthError('invalid-credentials');
      await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, password));
    });
  }

  private requireUser(): User {
    const user = this.auth.currentUser;
    if (!user) throw new AuthError('requires-recent-login');
    return user;
  }

  /** Profile changes don't fire onAuthStateChanged, so push the latest values to the signal. */
  private refresh(user: User): AuthUser {
    const value = toAuthUser(user)!;
    this.current.set(value);
    return value;
  }

  private async run<T>(action: () => Promise<T>): Promise<T> {
    try {
      return await action();
    } catch (error) {
      throw error instanceof AuthError ? error : new AuthError(toAuthErrorCode(error));
    }
  }
}

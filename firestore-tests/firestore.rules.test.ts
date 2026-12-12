import { readFileSync } from 'node:fs';

import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';

const PARENT = 'parent-a';
const OTHER = 'parent-b';

let env: RulesTestEnvironment;

const verified = (uid: string) => env.authenticatedContext(uid, { email_verified: true }).firestore();
const unverified = (uid: string) => env.authenticatedContext(uid, { email_verified: false }).firestore();
const anonymous = () => env.unauthenticatedContext().firestore();

const child = (parentId: string) => ({
  parentId,
  nickname: 'بطل',
  ageGroup: '7-9',
  avatarId: 'boy',
  interests: ['drawing'],
  createdAt: serverTimestamp(),
});

const artwork = (parentId: string, overrides: Record<string, unknown> = {}) => ({
  parentId,
  childId: 'child-a',
  title: 'قطتي',
  publication: 'draft',
  parentApproval: 'pending',
  moderation: 'pending',
  ...overrides,
});

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-rules-test',
    firestore: { rules: readFileSync('firestore.rules', 'utf8') },
  });
});

afterAll(async () => {
  await env?.cleanup();
});

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'children/child-a'), { ...child(PARENT), createdAt: new Date() });
    await setDoc(doc(db, 'children/child-b'), { ...child(OTHER), createdAt: new Date() });
    await setDoc(doc(db, 'artworks/pending-a'), artwork(PARENT));
    await setDoc(
      doc(db, 'artworks/published-b'),
      artwork(OTHER, { publication: 'published', parentApproval: 'approved', moderation: 'passed' }),
    );
    await setDoc(
      doc(db, 'artworks/approved-unmoderated-b'),
      artwork(OTHER, { publication: 'published', parentApproval: 'approved', moderation: 'pending' }),
    );
    await setDoc(doc(db, 'moderators/mod-1'), { addedAt: new Date() });
  });
});

describe('deny by default', () => {
  it('closes collections that have no rules yet', async () => {
    await assertFails(getDoc(doc(verified(PARENT), 'notifications/x')));
    await assertFails(setDoc(doc(verified(PARENT), 'reactions/x'), { a: 1 }));
    await assertFails(getDocs(collection(verified(PARENT), 'auditLogs')));
  });

  it('gives signed-out users nothing', async () => {
    await assertFails(getDoc(doc(anonymous(), 'children/child-a')));
    await assertFails(getDoc(doc(anonymous(), 'artworks/published-b')));
  });
});

describe('parents', () => {
  it('lets a parent create and read only their own account', async () => {
    const db = verified(PARENT);
    await assertSucceeds(setDoc(doc(db, `parents/${PARENT}`), { displayName: 'أحمد', createdAt: serverTimestamp() }));
    await assertSucceeds(getDoc(doc(db, `parents/${PARENT}`)));
    await assertFails(getDoc(doc(db, `parents/${OTHER}`)));
    await assertFails(setDoc(doc(db, `parents/${OTHER}`), { displayName: 'x', createdAt: serverTimestamp() }));
  });

  it('rejects extra fields such as roles or email', async () => {
    const db = verified(PARENT);
    await assertFails(
      setDoc(doc(db, `parents/${PARENT}`), { displayName: 'أحمد', role: 'moderator', createdAt: serverTimestamp() }),
    );
    await assertFails(
      setDoc(doc(db, `parents/${PARENT}`), { displayName: 'أحمد', email: 'a@b.c', createdAt: serverTimestamp() }),
    );
  });

  it('does not allow deleting the account document from the client', async () => {
    const db = verified(PARENT);
    await setDoc(doc(db, `parents/${PARENT}`), { displayName: 'أحمد', createdAt: serverTimestamp() });
    await assertFails(deleteDoc(doc(db, `parents/${PARENT}`)));
  });
});

describe('children', () => {
  it('lets a verified parent add a child for themselves only', async () => {
    await assertSucceeds(setDoc(doc(verified(PARENT), 'children/new'), child(PARENT)));
    await assertFails(setDoc(doc(verified(PARENT), 'children/new2'), child(OTHER)));
  });

  it('requires a verified email to create', async () => {
    await assertFails(setDoc(doc(unverified(PARENT), 'children/new'), child(PARENT)));
  });

  it('validates the profile fields', async () => {
    const db = verified(PARENT);
    await assertFails(setDoc(doc(db, 'children/n1'), { ...child(PARENT), nickname: '' }));
    await assertFails(setDoc(doc(db, 'children/n2'), { ...child(PARENT), nickname: 'x'.repeat(21) }));
    await assertFails(setDoc(doc(db, 'children/n3'), { ...child(PARENT), ageGroup: '99' }));
    await assertFails(setDoc(doc(db, 'children/n4'), { ...child(PARENT), interests: ['hacking'] }));
    await assertFails(setDoc(doc(db, 'children/n5'), { ...child(PARENT), realName: 'محمد أحمد' }));
    await assertFails(setDoc(doc(db, 'children/n6'), { ...child(PARENT), createdAt: new Date(0) }));
  });

  it('only returns the parent own children', async () => {
    const db = verified(PARENT);
    await assertSucceeds(getDocs(query(collection(db, 'children'), where('parentId', '==', PARENT))));
    await assertFails(getDocs(collection(db, 'children')));
    await assertFails(getDocs(query(collection(db, 'children'), where('parentId', '==', OTHER))));
    await assertFails(getDoc(doc(db, 'children/child-b')));
  });

  it('allows editing profile fields but never moving a child to another parent', async () => {
    const db = verified(PARENT);
    await assertSucceeds(updateDoc(doc(db, 'children/child-a'), { nickname: 'فنان' }));
    await assertFails(updateDoc(doc(db, 'children/child-a'), { parentId: OTHER }));
    await assertFails(updateDoc(doc(db, 'children/child-b'), { nickname: 'x' }));
  });

  it('lets only the owner delete a child', async () => {
    await assertFails(deleteDoc(doc(verified(OTHER), 'children/child-a')));
    await assertSucceeds(deleteDoc(doc(verified(PARENT), 'children/child-a')));
  });
});

describe('artworks', () => {
  it('shows published artworks only when approved by the parent and moderation', async () => {
    const db = verified(PARENT);
    await assertSucceeds(getDoc(doc(db, 'artworks/published-b')));
    await assertFails(getDoc(doc(db, 'artworks/approved-unmoderated-b')));
  });

  it('lets a parent see their own pending artwork but not other parents ones', async () => {
    await assertSucceeds(getDoc(doc(verified(PARENT), 'artworks/pending-a')));
    await assertFails(getDoc(doc(verified(OTHER), 'artworks/pending-a')));
  });

  it('lets moderators read any artwork', async () => {
    await assertSucceeds(getDoc(doc(verified('mod-1'), 'artworks/pending-a')));
  });

  it('blocks every client write, including approving or publishing', async () => {
    const db = verified(PARENT);
    await assertFails(setDoc(doc(db, 'artworks/new'), artwork(PARENT)));
    await assertFails(updateDoc(doc(db, 'artworks/pending-a'), { parentApproval: 'approved' }));
    await assertFails(updateDoc(doc(db, 'artworks/pending-a'), { publication: 'published' }));
    await assertFails(updateDoc(doc(verified('mod-1'), 'artworks/pending-a'), { moderation: 'passed' }));
  });
});

describe('moderators', () => {
  it('lets a user check only their own role and nobody grant one', async () => {
    await assertSucceeds(getDoc(doc(verified('mod-1'), 'moderators/mod-1')));
    await assertFails(getDoc(doc(verified(PARENT), 'moderators/mod-1')));
    await assertFails(setDoc(doc(verified(PARENT), `moderators/${PARENT}`), { addedAt: new Date() }));
  });
});

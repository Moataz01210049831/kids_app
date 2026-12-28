import { TestBed } from '@angular/core/testing';

import { ChildrenStore } from '../../core/state/children.store';
import { SessionStore } from '../../core/state/session.store';
import { TEST_CONSENT } from '../../core/testing/test-consent';
import { COLORING_REPOSITORY } from '../data/coloring.repository';
import { type MemoryColoringDb } from '../storage/coloring-db';
import { ColoringDbProvider } from '../storage/coloring-db.provider';
import { FakeColoringRepository } from '../testing/coloring-fixtures';

import { ColoringDraftsStore, DRAFT_TTL_MS, DRAFTS_PER_CHILD, type DraftInput } from './coloring-drafts.store';

const draft = (slug: string, fills: Record<string, string> = { 'r-bg': '#ff0000' }, version = 1): DraftInput => ({
  slug,
  version,
  title: `رسمة ${slug}`,
  fills,
  recent: ['#ff0000'],
  regionCount: 3,
});

describe('ColoringDraftsStore', () => {
  let store: ColoringDraftsStore;
  let session: SessionStore;
  let children: ChildrenStore;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [FakeColoringRepository, { provide: COLORING_REPOSITORY, useExisting: FakeColoringRepository }],
    });
    store = TestBed.inject(ColoringDraftsStore);
    session = TestBed.inject(SessionStore);
    children = TestBed.inject(ChildrenStore);
  });

  const db = async () => (await TestBed.inject(ColoringDbProvider).db()) as MemoryColoringDb;
  const child = (nickname: string) =>
    children.add({ nickname, dateOfBirth: '2018-03-14', avatarId: 'cat', interests: ['drawing'] });
  async function family(email = 'a@b.co') {
    await session.register({ name: 'أب', email, password: 'secret123', ...TEST_CONSENT });
    const a = await child('أحمد');
    const b = await child('ليلى');
    return { a, b };
  }

  it('needs child mode: nothing is saved or read in parent mode or signed out', async () => {
    expect(await store.save(draft('teddy-bear'))).toBe('no-scope');
    await family();
    expect(store.owner()).toBe('');
    expect(await store.save(draft('teddy-bear'))).toBe('no-scope');
    expect(await store.load()).toEqual([]);
  });

  it('saves and restores the active child’s draft', async () => {
    const { a } = await family();
    await children.select(a.id);
    expect(await store.save(draft('teddy-bear', { 'r-bg': '#ff0000', 'r-box-1': '#00ff00' }))).toBe('saved');
    const restored = await store.get('teddy-bear', 1);
    expect(restored).toMatchObject({ slug: 'teddy-bear', version: 1, filled: 2, childId: a.id });
    expect(restored?.fills).toEqual({ 'r-bg': '#ff0000', 'r-box-1': '#00ff00' });
    await store.load();
    expect(store.drafts().map((d) => d.slug)).toEqual(['teddy-bear']);
    await store.save(draft('happy-car'));
    expect(store.drafts().map((d) => d.slug)).toEqual(['happy-car', 'teddy-bear']);
    // Another version of the same template is a separate draft.
    expect(await store.get('teddy-bear', 2)).toBeNull();
  });

  it('isolates drafts between siblings and between accounts', async () => {
    const { a, b } = await family();
    await children.select(a.id);
    await store.save(draft('teddy-bear'));
    await children.select(b.id);
    expect(await store.load()).toEqual([]);
    expect(await store.get('teddy-bear', 1)).toBeNull();
    await store.save(draft('happy-car'));
    expect((await store.load()).map((d) => d.slug)).toEqual(['happy-car']);

    await session.signOut();
    expect(store.drafts()).toEqual([]);
    await session.register({ name: 'أم', email: 'other@b.co', password: 'secret123', ...TEST_CONSENT });
    const c = await child('سلمى');
    await children.select(c.id);
    expect(await store.load()).toEqual([]);
    expect(await store.get('teddy-bear', 1)).toBeNull();
  });

  it(`limits each child to ${DRAFTS_PER_CHILD} drafts without deleting any by itself`, async () => {
    const { a } = await family();
    await children.select(a.id);
    for (let i = 0; i < DRAFTS_PER_CHILD; i++) expect(await store.save(draft(`tpl-${i}`))).toBe('saved');
    expect(await store.save(draft('one-more'))).toBe('limit');
    // Updating an existing draft still works.
    expect(await store.save(draft('tpl-3', { 'r-bg': '#000000' }))).toBe('saved');
    expect((await store.load()).length).toBe(DRAFTS_PER_CHILD);
  });

  it('on a full device: frees the template cache and retries; reports quota without losing anything', async () => {
    const { a } = await family();
    await children.select(a.id);
    const memory = await db();
    memory.failWrites = 1;
    expect(await store.save(draft('teddy-bear'))).toBe('saved');
    memory.failWrites = 2;
    expect(await store.save(draft('happy-car'))).toBe('quota');
    expect(await store.get('happy-car', 1)).toBeNull();
    expect(await store.get('teddy-bear', 1)).not.toBeNull();
    expect(await store.save(draft('happy-car'))).toBe('saved');
  });

  it('removes drafts untouched for 120 days', async () => {
    const { a } = await family();
    await children.select(a.id);
    await store.save(draft('old-one'));
    await store.save(draft('new-one'));
    const memory = await db();
    const old = (await memory.draftsOf(store.owner())).find((d) => d.slug === 'old-one')!;
    await memory.putDraft({ ...old, updatedAt: Date.now() - DRAFT_TTL_MS - 1000 });
    const fresh = TestBed.inject(ColoringDraftsStore);
    expect((await fresh.load()).map((d) => d.slug)).toEqual(['new-one']);
  });

  it('deleting a child, an account, or the clear button removes their drafts', async () => {
    const { a, b } = await family();
    const uid = TestBed.inject(SessionStore).isSignedIn() ? (await db(), store.owner()) : '';
    expect(uid).toBe('');
    await children.select(a.id);
    await store.save(draft('teddy-bear'));
    await children.select(b.id);
    await store.save(draft('happy-car'));
    const owner = store.owner();
    const accountId = owner.split('|')[0];
    const memory = await db();

    await store.clearChild(accountId, a.id);
    expect(await memory.draftChildrenOf(accountId)).toEqual(new Set([b.id]));

    await store.save(draft('smiling-flower'));
    await store.pruneChildren(accountId, [a.id]);
    expect(await memory.draftChildrenOf(accountId)).toEqual(new Set());

    await store.save(draft('teddy-bear'));
    expect(await store.clearForCurrentAccount()).toBe(1);
    expect(store.drafts()).toEqual([]);
    expect(await memory.draftTemplateKeys()).toEqual(new Set());
  });
});

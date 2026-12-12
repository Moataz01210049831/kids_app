import { TestBed } from '@angular/core/testing';

import { ArtworkStore } from '../state/artwork.store';
import { ChildrenStore } from '../state/children.store';
import { NotificationsStore } from '../state/notifications.store';
import { SessionStore } from '../state/session.store';

import { NotOwnArtworkError, ParentReviewService } from './parent-review.service';

describe('ParentReviewService', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers();
  });
  afterEach(() => vi.useRealTimers());

  async function setup() {
    // The parent area: an unlocked parent session with one child profile.
    await TestBed.inject(SessionStore).register({ name: 'أب', email: 'a@b.co', password: 'secret123' });
    const children = TestBed.inject(ChildrenStore);
    const child = await children.add({
      nickname: 'ليان',
      dateOfBirth: '2018-05-01',
      avatarId: 'girl-2',
      interests: [],
    });
    const service = TestBed.inject(ParentReviewService);
    const loading = service.load();
    await vi.runAllTimersAsync();
    await loading;
    return { service, child, store: TestBed.inject(ArtworkStore), notifications: TestBed.inject(NotificationsStore) };
  }

  async function settle<T>(promise: Promise<T>): Promise<T> {
    await vi.runAllTimersAsync();
    return promise;
  }

  it('lists only the parent own children artworks', async () => {
    const { service } = await setup();
    expect(service.ownArtworks().length).toBeGreaterThan(0);
    expect(service.ownArtworks().every((a) => a.artist.childId !== null)).toBe(true);
    // Public mock artworks of other children are never part of the review.
    expect(service.ownArtworks().some((a) => a.id === 'rainbow-house')).toBe(false);
  });

  it('refuses to review artworks of other children', async () => {
    const { service } = await setup();
    await expect(service.approve('rainbow-house')).rejects.toBeInstanceOf(NotOwnArtworkError);
  });

  it('approves, updates stats and notifies the child; public only after moderation', async () => {
    const { service, store, notifications, child } = await setup();
    const art = service.pending().find((a) => a.review.moderation === 'pending')!;
    const pendingBefore = service.stats().pending;

    await settle(service.approve(art.id));

    expect(service.stats().pending).toBe(pendingBefore - 1);
    expect(store.find(art.id)?.status).toBe('pending_review');
    // The child sees the notification in child mode.
    await TestBed.inject(ChildrenStore).select(child.id);
    expect(notifications.forActiveChild()[0]).toMatchObject({ kind: 'artwork-approved', artworkId: art.id });

    store.applyModeration(art.id, 'passed');
    expect(store.published().some((a) => a.id === art.id)).toBe(true);
  });

  it('rejects with a reason that the child receives', async () => {
    const { service, notifications, child } = await setup();
    const art = service.pending()[0];

    await expect(service.reject(art.id, '   ')).rejects.toThrow('reason-required');
    await settle(service.reject(art.id, 'الصورة غير واضحة'));

    expect(service.rejected().map((a) => a.id)).toContain(art.id);
    expect(service.rejected()[0].review.rejectionReason).toBe('الصورة غير واضحة');
    await TestBed.inject(ChildrenStore).select(child.id);
    expect(notifications.unreadCount()).toBe(1);
    expect(notifications.forActiveChild()[0]).toMatchObject({ kind: 'artwork-rejected', reason: 'الصورة غير واضحة' });
  });
});

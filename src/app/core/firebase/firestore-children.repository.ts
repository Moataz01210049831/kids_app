import { Injectable, inject } from '@angular/core';
import {
  Firestore,
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from '@angular/fire/firestore';
import type { CollectionReference } from '@angular/fire/firestore';

import { fromChildProfileDoc, toChildProfileDoc } from './child-profile.mapper';
import type { ChildProfileDoc } from './child-profile.mapper';
import { MAX_CHILDREN_PER_PARENT } from './legacy-children.types';
import type {
  ChildProfileChanges,
  FirestoreChildrenApi,
  LegacyChildProfile,
  NewChildProfile,
} from './legacy-children.types';

/** Child profiles in the `children` collection. Ownership is enforced by firestore.rules. */
@Injectable()
export class FirestoreChildrenRepository implements FirestoreChildrenApi {
  private readonly firestore = inject(Firestore);
  private readonly children = collection(this.firestore, 'children') as CollectionReference<ChildProfileDoc>;

  async listForParent(parentId: string): Promise<LegacyChildProfile[]> {
    // The parentId filter is required: the rules reject any query that could return other parents' children.
    const snapshot = await getDocs(
      query(this.children, where('parentId', '==', parentId), orderBy('createdAt'), limit(MAX_CHILDREN_PER_PARENT)),
    );
    return snapshot.docs.map((d) => fromChildProfileDoc(d.id, d.data()));
  }

  async create(parentId: string, input: NewChildProfile): Promise<LegacyChildProfile> {
    const ref = doc(this.children);
    const data = toChildProfileDoc(parentId, input, serverTimestamp());
    await setDoc(ref, data);
    return fromChildProfileDoc(ref.id, data);
  }

  async update(childId: string, changes: ChildProfileChanges): Promise<void> {
    const allowed: ChildProfileChanges = {};
    if (changes.nickname !== undefined) allowed.nickname = changes.nickname.trim();
    if (changes.ageGroup !== undefined) allowed.ageGroup = changes.ageGroup;
    if (changes.avatarId !== undefined) allowed.avatarId = changes.avatarId;
    if (changes.interests !== undefined) allowed.interests = [...changes.interests];
    await updateDoc(doc(this.children, childId), allowed);
  }

  async remove(childId: string): Promise<void> {
    // TODO(Phase 3): also delete the child's artworks, reactions and notifications (trusted backend).
    await deleteDoc(doc(this.children, childId));
  }
}

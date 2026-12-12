import { InjectionToken } from '@angular/core';

/**
 * Trusted artwork status transitions (submit → parent approval → moderation → published).
 *
 * In the target design these run in Cloud Functions so no client can change approval or publication
 * fields itself. Cloud Functions need the Blaze plan, so on the Spark plan this stays an interface:
 * the app keeps using the local mock workflow (ArtworkStore / ParentReviewService) until a trusted
 * backend (Cloud Functions or ASP.NET Core) is chosen. Firestore rules deny all artwork writes meanwhile.
 */
export interface ArtworkWorkflowGateway {
  submit(artworkId: string): Promise<void>;
  approve(artworkId: string): Promise<void>;
  reject(artworkId: string, reason: string): Promise<void>;
  moderate(artworkId: string, result: 'passed' | 'flagged'): Promise<void>;
  unpublish(artworkId: string): Promise<void>;
}

export const ARTWORK_WORKFLOW = new InjectionToken<ArtworkWorkflowGateway>('ArtworkWorkflowGateway');

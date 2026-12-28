import type { AlertInput } from '@ionic/angular';

/** The sign-out confirmation's extra option: drafts stay on the device unless the parent ticks this. */
export const DELETE_DRAFTS_INPUT: AlertInput = {
  type: 'checkbox',
  label: 'احذف مسودات التلوين من هذا الجهاز',
  value: 'delete-coloring-drafts',
  checked: false,
};

export const wantsDraftsDeleted = (values: unknown): boolean =>
  Array.isArray(values) && values.includes(DELETE_DRAFTS_INPUT.value);

import type { QueueStatus } from '../types/content';

export type PackAction = 'approve' | 'schedule' | 'markPosted' | 'unmarkPosted' | 'reject';

export interface PackActionState {
  action: PackAction;
  disabled?: boolean;
}

// The queue's action bar, in order. Schedule stays visible but disabled before approval so the tooltip explains why.
export function packActions(status: QueueStatus): PackActionState[] {
  switch (status) {
    case 'draft':
      return [{ action: 'approve' }, { action: 'schedule', disabled: true }, { action: 'reject' }];
    case 'rejected':
      return [{ action: 'approve' }, { action: 'schedule', disabled: true }];
    case 'approved':
    case 'scheduled':
      return [{ action: 'schedule' }, { action: 'markPosted' }, { action: 'reject' }];
    case 'posted':
      return [{ action: 'unmarkPosted' }];
  }
}

export type ActionBarItem = PackActionState | { action: 'autoPostInfo'; disabled: true };

export interface ActionBarModel {
  primary?: PackActionState;
  menu: ActionBarItem[];
  secondary: PackActionState[];
}

// The same actions, laid out as one primary button with a menu (the "Plan ▾" split button) and the quiet ones beside it.
// Without Zernio the menu also says why nothing posts on its own.
export function actionBarModel(status: QueueStatus, zernioConfigured?: boolean): ActionBarModel {
  const actions = packActions(status);
  const primary = actions.find((a) => (a.action === 'approve' || a.action === 'schedule') && !a.disabled);
  const secondary = actions.filter((a) => a.action === 'reject' || a.action === 'unmarkPosted');
  const menu: ActionBarItem[] = actions.filter((a) => a !== primary && !secondary.includes(a));
  if (zernioConfigured === false && actions.some((a) => a.action === 'schedule')) {
    menu.push({ action: 'autoPostInfo', disabled: true });
  }
  return { primary, menu, secondary };
}

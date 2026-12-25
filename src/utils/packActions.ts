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

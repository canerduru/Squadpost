import type { ReactNode } from 'react';
import { useLanguage } from '../i18n/LanguageContext';
import type { QueueStatus } from '../types/content';

export const STATUS_CHIP_CLASS: Record<QueueStatus, string> = {
  draft: 'border-dashed border-[#64748B] text-[#CBD5E1]',
  approved: 'border-[#1E5133] bg-[#0F2A1A] text-[#86EFAC]',
  scheduled: 'border-[#1E3F73] bg-[#0F1F3A] text-[#93C5FD]',
  posted: 'border-[#3D2F6E] bg-[#1F1838] text-[#C4B5FD]',
  rejected: 'border-[#6B2125] bg-[#2E1214] text-[#FCA5A5]',
};

export function Chip({ className, children }: { className: string; children: ReactNode }) {
  return (
    <span className={`inline-flex h-[22px] items-center whitespace-nowrap rounded-full border px-2 text-xs font-semibold ${className}`}>
      {children}
    </span>
  );
}

export function StatusChip({ status }: { status: QueueStatus }) {
  const { t } = useLanguage();
  const labels: Record<QueueStatus, string> = {
    draft: t.queue.statusDraft,
    approved: t.queue.statusApproved,
    scheduled: t.queue.statusScheduled,
    posted: t.queue.statusPosted,
    rejected: t.queue.statusRejected,
  };
  return <Chip className={STATUS_CHIP_CLASS[status]}>{labels[status]}</Chip>;
}

export const NEUTRAL_CHIP_CLASS = 'border-[#232C3F] bg-[#181F2E] text-[#CBD5E1]';

import type { ReactNode } from 'react';
import { useLanguage } from '../i18n/LanguageContext';

interface ConfirmBoxProps {
  message: ReactNode;
  confirmLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
}

// Inline confirmation in the style of the risk gate's "schedule anyway" box. Focus starts on Cancel.
export function ConfirmBox({ message, confirmLabel, onConfirm, onCancel }: ConfirmBoxProps) {
  const { t } = useLanguage();
  return (
    <div role="alert" className="flex flex-wrap items-center gap-2 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2">
      <div className="text-xs font-medium text-[#B91C1C]">{message}</div>
      <div className="flex items-center gap-2">
        <button
          type="button"
          autoFocus
          onClick={onCancel}
          className="rounded-md border border-[#EAEAEA] bg-white px-2.5 py-1.5 text-xs font-medium text-[#666666] hover:text-[#111111] transition-colors"
        >
          {t.common.cancel}
        </button>
        <button
          type="button"
          onClick={onConfirm}
          className="rounded-md bg-[#B91C1C] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#991B1B] transition-colors"
        >
          {confirmLabel}
        </button>
      </div>
    </div>
  );
}

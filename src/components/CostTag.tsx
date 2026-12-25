import { useLanguage } from '../i18n/LanguageContext';

// Marks buttons that make a billed Gemini call, and the local render that costs nothing.
export function PaidTag() {
  const { t } = useLanguage();
  return (
    <span title={t.common.paidHint} className="rounded bg-[#3A2C08] px-1.5 text-xs font-semibold text-[#FCD34D]">
      {t.common.paidTag}
    </span>
  );
}

export function FreeLocalTag() {
  const { t } = useLanguage();
  return <span className="font-mono text-xs text-[#86EFAC]">{t.common.freeLocalTag}</span>;
}

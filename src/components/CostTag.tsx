import { useLanguage } from '../i18n/LanguageContext';

// Marks buttons that make a billed Gemini call, and the local render that costs nothing.
// usd only where the code already has an estimate (GEMINI_IMAGE_USD_ESTIMATE per image).
export function PaidTag({ usd }: { usd?: number }) {
  const { t, fmt } = useLanguage();
  const amount = usd === undefined ? '' : usd.toFixed(usd < 0.01 ? 3 : 2);
  const hint = usd === undefined ? t.common.paidHint : fmt(t.common.paidHintUsd, { usd: amount });
  return (
    <span title={hint} className="font-mono text-xs font-normal opacity-70">
      · {usd === undefined ? '$' : `~$${amount}`}
      <span className="sr-only"> {t.common.paidTag}</span>
    </span>
  );
}

export function FreeLocalTag() {
  const { t } = useLanguage();
  return <span className="font-mono text-xs text-[#86EFAC]">{t.common.freeLocalTag}</span>;
}

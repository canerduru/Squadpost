import { Check, Loader2, Sparkles } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useLanguage } from '../i18n/LanguageContext';
import { reviewPack } from '../services/geminiService';
import type { BrandProfile, ContentPack } from '../types/content';
import { buildPackReviewText, type ReviewIssue } from '../utils/publishReview';
import { PaidTag } from './CostTag';

interface PublishReviewProps {
  pack: ContentPack;
  brand: BrandProfile;
}

export function PublishReview({ pack, brand }: PublishReviewProps) {
  const { t, fmt } = useLanguage();
  const [issues, setIssues] = useState<ReviewIssue[] | null>(null);
  const [checkedText, setCheckedText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const currentText = useMemo(() => buildPackReviewText(pack), [pack]);
  const isStale = issues !== null && checkedText !== currentText;

  const runCheck = async () => {
    setBusy(true);
    setError(null);
    try {
      const result = await reviewPack(brand, pack);
      setIssues(result);
      setCheckedText(currentText);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-2" data-testid="publish-review">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => void runCheck()}
          disabled={busy}
          title={t.queue.reviewHint}
          className="inline-flex items-center gap-1.5 rounded-md border border-[#DCDCDC] bg-white px-2.5 py-1.5 text-xs font-medium text-[#111111] transition-colors hover:border-[#111111] disabled:opacity-50 whitespace-nowrap"
        >
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
          <span>{busy ? t.queue.reviewWorking : t.queue.reviewButton}</span>
          <PaidTag />
        </button>
        {issues !== null && issues.length === 0 && !isStale && (
          <span className="inline-flex items-center gap-1 text-[13px] text-[#15803D]">
            <Check className="h-3 w-3" />
            <span>{t.queue.reviewClean}</span>
          </span>
        )}
        {isStale && <span className="text-[13px] text-[#B45309]">{t.queue.reviewStale}</span>}
      </div>

      {error && <p className="text-xs text-[#DC2626]">{error}</p>}

      {issues !== null && issues.length > 0 && (
        <div className="space-y-2 rounded-lg border border-[#FDE68A] bg-[#FFFBEB] px-3 py-2.5">
          <p className="text-xs font-medium text-[#92400E]">{fmt(t.queue.reviewFound, { count: issues.length })}</p>
          <ul className="space-y-2">
            {issues.map((issue, idx) => (
              <li key={`${issue.location}-${idx}`} className="text-xs text-[#111111]">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="rounded border border-[#FDE68A] bg-white px-1.5 py-0.5 text-xs text-[#B45309]">
                    {issue.kind === 'typo' ? t.queue.reviewKindTypo : t.queue.reviewKindUnsupported}
                  </span>
                  <span className="font-mono text-xs text-[#666666]">{issue.location}</span>
                </div>
                <p className="mt-1">&ldquo;{issue.quote}&rdquo;</p>
                {issue.suggestion && (
                  <p className="mt-0.5 text-[#15803D]">
                    {t.queue.reviewSuggestion}: {issue.suggestion}
                  </p>
                )}
              </li>
            ))}
          </ul>
          <p className="text-xs text-[#92400E]/80">{t.queue.reviewDisclaimer}</p>
        </div>
      )}
    </div>
  );
}

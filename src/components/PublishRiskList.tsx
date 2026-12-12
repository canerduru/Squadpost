import { AlertTriangle, XCircle } from 'lucide-react';
import { useLanguage } from '../i18n/LanguageContext';
import type { PublishRisk } from '../utils/publishRisk';

export function PublishRiskList({ risks }: { risks: PublishRisk[] }) {
  const { t, fmt } = useLanguage();

  const describe = (risk: PublishRisk): string => {
    switch (risk.rule) {
      case 'duplicate':
        return fmt(t.queue.riskDuplicate, {
          title: risk.otherTitle ?? '',
          percent: Math.round((risk.similarity ?? 0) * 100),
        });
      case 'cadence':
        return fmt(t.queue.riskCadence, {
          count: risk.count ?? 0,
          platform: risk.platform === 'x' ? 'X' : 'Instagram',
          limit: risk.limit ?? 0,
        });
      case 'hashtags':
        return risk.platform === 'x'
          ? fmt(t.queue.riskHashtagsX, { items: risk.match ?? '' })
          : fmt(t.queue.riskHashtagsIg, { count: risk.count ?? 0, limit: risk.limit ?? 0 });
      case 'engagementBait':
        return fmt(t.queue.riskEngagementBait, { match: risk.match ?? '' });
      case 'promptLeak':
        return fmt(t.queue.riskPromptLeak, { match: risk.match ?? '' });
    }
  };

  return (
    <ul data-testid="publish-risk-list" className="space-y-1">
      {risks.map((risk, idx) => (
        <li
          key={`${risk.rule}-${risk.platform}-${idx}`}
          className={`flex items-start gap-1.5 text-xs font-medium ${
            risk.severity === 'red' ? 'text-[#B91C1C]' : 'text-[#B45309]'
          }`}
        >
          {risk.severity === 'red' ? (
            <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          ) : (
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          )}
          <span>{describe(risk)}</span>
        </li>
      ))}
    </ul>
  );
}

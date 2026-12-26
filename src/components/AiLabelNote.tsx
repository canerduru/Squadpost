import { ArrowUpRight, Tag } from 'lucide-react';
import { useLanguage } from '../i18n/LanguageContext';
import { AI_LABEL_POST_SOURCE, AI_LABEL_PROFILE_SOURCE } from '../utils/aiLabel';

// The reminder lines shown on the Overview tab and in the "mark posted" confirmation.
export function AiLabelNote({ post, profile }: { post: boolean; profile: boolean }) {
  const { t } = useLanguage();
  if (!post && !profile) return null;
  const source = (href: string, label: string) => (
    <a href={href} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-0.5 text-[#93C5FD] hover:underline">
      {label}
      <ArrowUpRight className="h-3 w-3" />
    </a>
  );
  return (
    <div className="space-y-1.5 text-[13px] leading-relaxed text-[#CBD5E1]">
      {post && (
        <p className="flex gap-2">
          <Tag className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#FCD34D]" />
          <span>
            {t.journal.aiLabelPost} {source(AI_LABEL_POST_SOURCE, t.journal.aiLabelSourcePost)}
          </span>
        </p>
      )}
      {profile && (
        <p className="flex gap-2">
          <Tag className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#FCD34D]" />
          <span>
            {t.journal.aiLabelProfile} {source(AI_LABEL_PROFILE_SOURCE, t.journal.aiLabelSourceProfile)}
          </span>
        </p>
      )}
    </div>
  );
}

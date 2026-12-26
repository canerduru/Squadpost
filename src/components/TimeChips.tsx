import type { BrandProfile, PlanPlatform } from '../types/content';
import { useLanguage } from '../i18n/LanguageContext';
import { brandTimeZone, dayInZone, suggestPostTimes } from '../utils/postingTimes';

interface TimeChipsProps {
  brand?: BrandProfile;
  platform: PlanPlatform;
  // The date already in the field (YYYY-MM-DD); empty means today, or tomorrow once today's times have passed.
  day?: string;
  onPick: (iso: string) => void;
}

// Clicking a chip only fills the time field; nothing is scheduled from here.
export function TimeChips({ brand, platform, day, onPick }: TimeChipsProps) {
  const { t, fmt } = useLanguage();
  if (!brand) return null;
  const now = new Date();
  const tz = brandTimeZone(brand);
  let options = suggestPostTimes(brand, platform, day || dayInZone(now, tz), now);
  if (!day && options.length === 0) options = suggestPostTimes(brand, platform, dayInZone(new Date(now.getTime() + 86_400_000), tz), now);
  if (options.length === 0) return null;
  const localTz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return (
    <div className="flex flex-wrap items-center gap-1.5 pt-1" title={options[0].source === 'general' ? t.timing.sourcesHint : undefined}>
      <span className="text-xs text-[#94A3B8]">{t.timing.chipsLabel}:</span>
      {options.map((o) => (
        <button
          key={o.iso}
          type="button"
          onClick={() => onPick(o.iso)}
          className="rounded-full border border-[#232C3F] bg-[#121722] px-2 py-0.5 text-xs text-[#CBD5E1] hover:border-[#3B82F6] hover:text-[#F1F5F9]"
        >
          <span className="font-mono">{o.label}</span> · {o.source === 'yours' ? t.timing.yours : t.timing.general}
        </button>
      ))}
      {tz !== localTz && <span className="text-xs text-[#7C8EA6]">{fmt(t.timing.zone, { zone: tz })}</span>}
    </div>
  );
}

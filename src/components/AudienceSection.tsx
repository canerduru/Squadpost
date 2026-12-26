import { Loader2, Sparkles } from 'lucide-react';
import { useState } from 'react';
import { useLanguage } from '../i18n/LanguageContext';
import { suggestionsAdapter } from '../services/suggestionsAdapter';
import type { BrandProfile } from '../types/content';
import { parseActiveHours } from '../utils/activeHours';
import { brandTimeZone } from '../utils/postingTimes';
import { isHttpUrl } from '../utils/posting';
import { AUDIENCE_DRAFT_USD_ESTIMATE, DAILY_SUGGESTION_USD_ESTIMATE } from '../utils/studioHelpers';
import { ConfirmBox } from './ConfirmBox';
import { PaidTag } from './CostTag';

interface AudienceSectionProps {
  draft: BrandProfile;
  setDraft: (next: BrandProfile) => void;
  commitDraft: (next: BrandProfile) => void;
}

const FIELD = 'w-full rounded-lg border border-[#EAEAEA] bg-white px-3 py-2 text-sm text-[#111111] focus:border-[#111111] focus:outline-none';
const LABEL = 'block font-display text-sm font-semibold text-[#111111]';
const ZONES: string[] = typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : [];

export function AudienceSection({ draft, setDraft, commitDraft }: AudienceSectionProps) {
  const { t, fmt } = useLanguage();
  const meta = draft.customMetadata ?? {};
  const withMeta = (patch: Record<string, string>) => {
    const next = { ...meta, ...patch };
    for (const [k, v] of Object.entries(patch)) if (!v) delete next[k];
    return { ...draft, customMetadata: next };
  };
  const [url, setUrl] = useState(meta.website ?? '');
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [proposal, setProposal] = useState<string | null>(null);

  const zone = brandTimeZone(draft);
  const errorText = (code?: string) => (t.audience.errors as Record<string, string>)[code ?? ''] ?? t.audience.errors.generic;

  const runDraft = async () => {
    setConfirm(false);
    setBusy(true);
    setError(null);
    try {
      const r = await suggestionsAdapter.draftAudience(draft.id, url.trim() || undefined);
      setProposal(r.summary);
    } catch (err) {
      setError(errorText((err as { code?: string }).code));
    } finally {
      setBusy(false);
    }
  };

  const hoursField = (field: 'activeHoursX' | 'activeHoursInstagram', label: string, hint: string) => {
    const value = meta[field] ?? '';
    const parsed = parseActiveHours(value);
    const problem = 'error' in parsed ? t.audience.activeErrors[parsed.error] : null;
    return (
      <label className="block space-y-1">
        <span className={LABEL}>{label}</span>
        <span className="block text-xs text-[#666666]">{hint}</span>
        <input
          value={value}
          maxLength={60}
          placeholder={t.audience.activePlaceholder}
          onChange={(e) => setDraft(withMeta({ [field]: e.target.value }))}
          onBlur={() => {
            if (!problem) commitDraft(draft);
          }}
          className={`${FIELD} font-mono`}
        />
        {problem && (
          <span role="alert" className="block text-xs text-[#B91C1C]">
            {problem}
          </span>
        )}
      </label>
    );
  };

  return (
    <section className="space-y-4 p-6">
      <h3 className="font-display text-sm font-semibold text-[#111111]">{t.audience.heading}</h3>

      <div className="space-y-1">
        <label htmlFor="brand-audience-summary" className={LABEL}>
          {t.audience.summaryLabel}
        </label>
        <p className="text-xs text-[#666666]">{t.audience.summaryHint}</p>
        <textarea
          id="brand-audience-summary"
          rows={4}
          maxLength={2000}
          value={meta.audienceSummary ?? ''}
          onChange={(e) => setDraft(withMeta({ audienceSummary: e.target.value }))}
          onBlur={() => commitDraft(draft)}
          className={FIELD}
        />
        <div className="flex flex-wrap items-end gap-2 pt-1">
          <label className="min-w-[14rem] flex-1 space-y-1">
            <span className="block text-xs font-medium text-[#666666]">{t.audience.urlLabel}</span>
            <input value={url} maxLength={500} placeholder="https://" onChange={(e) => setUrl(e.target.value)} className={`${FIELD} font-mono`} />
          </label>
          <button
            type="button"
            disabled={busy || (url.trim() !== '' && !isHttpUrl(url.trim()))}
            onClick={() => setConfirm(true)}
            className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#EAEAEA] bg-white px-3 text-sm font-medium text-[#111111] hover:bg-[#FAFAFA] disabled:opacity-50"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
            {t.audience.draftButton}
            <PaidTag usd={AUDIENCE_DRAFT_USD_ESTIMATE} />
          </button>
        </div>
        {confirm && (
          <ConfirmBox
            message={
              url.trim()
                ? fmt(t.audience.draftConfirmSite, { url: url.trim(), usd: AUDIENCE_DRAFT_USD_ESTIMATE.toFixed(3) })
                : fmt(t.audience.draftConfirm, { usd: AUDIENCE_DRAFT_USD_ESTIMATE.toFixed(3) })
            }
            confirmLabel={t.audience.draftButton}
            onConfirm={() => void runDraft()}
            onCancel={() => setConfirm(false)}
          />
        )}
        {error && (
          <p role="alert" className="text-xs text-[#B91C1C]">
            {error}
          </p>
        )}
        {proposal !== null && (
          <div className="space-y-2 rounded-lg border border-[#EAEAEA] bg-[#FAFAFA] p-3">
            <p className="text-xs text-[#666666]">{t.audience.draftReady}</p>
            <textarea rows={6} maxLength={2000} value={proposal} onChange={(e) => setProposal(e.target.value)} className={FIELD} aria-label={t.audience.summaryLabel} />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  commitDraft(withMeta({ audienceSummary: proposal.trim() }));
                  setProposal(null);
                }}
                className="rounded-lg bg-[#2563EB] px-3 py-1.5 text-sm font-semibold text-white hover:bg-[#1D4ED8]"
              >
                {t.audience.draftKeep}
              </button>
              <button type="button" onClick={() => setProposal(null)} className="rounded-lg px-3 py-1.5 text-sm text-[#666666] hover:text-[#111111]">
                {t.audience.draftDiscard}
              </button>
            </div>
          </div>
        )}
      </div>

      <label className="block space-y-1">
        <span className={LABEL}>{t.audience.timeZoneLabel}</span>
        <span className="block text-xs text-[#666666]">{t.audience.timeZoneHint}</span>
        <select value={zone} onChange={(e) => commitDraft(withMeta({ timeZone: e.target.value }))} className={`${FIELD} font-mono`}>
          {(ZONES.includes(zone) ? ZONES : [zone, ...ZONES]).map((z) => (
            <option key={z} value={z}>
              {z}
            </option>
          ))}
        </select>
      </label>

      <div className="grid gap-4 md:grid-cols-2">
        {hoursField('activeHoursInstagram', t.audience.activeIgLabel, t.audience.activeIgHint)}
        {hoursField('activeHoursX', t.audience.activeXLabel, t.audience.activeXHint)}
      </div>
      <p className="text-xs text-[#666666]">{t.audience.activeRule}</p>

      <label className="flex items-start gap-2">
        <input
          type="checkbox"
          className="mt-1"
          checked={meta.dailySuggestions === 'on'}
          onChange={(e) => commitDraft(withMeta({ dailySuggestions: e.target.checked ? 'on' : '' }))}
        />
        <span>
          <span className={LABEL}>{t.audience.dailyLabel}</span>
          <span className="block text-xs text-[#666666]">{fmt(t.audience.dailyHint, { usd: (DAILY_SUGGESTION_USD_ESTIMATE * 30).toFixed(2) })}</span>
        </span>
      </label>
    </section>
  );
}

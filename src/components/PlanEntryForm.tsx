import { X } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useLanguage } from '../i18n/LanguageContext';
import type { BrandProfile, PlanEntry, PlanEntryStatus, PlanPlatform } from '../types/content';
import { aiLabelReminder } from '../utils/aiLabel';
import {
  canChangeEntryStatus,
  fromLocalInputValue,
  PLAN_PLATFORMS,
  sanitizePlanEntry,
  toLocalInputValue,
  type PlanEntryError,
} from '../utils/planEntries';
import { AiLabelNote } from './AiLabelNote';
import { ConfirmBox } from './ConfirmBox';

export type PlanEntryFormMode = 'plan' | 'log' | 'edit';

interface PlanEntryFormProps {
  mode: PlanEntryFormMode;
  brands: BrandProfile[];
  defaultBrandId: string;
  initial?: Partial<PlanEntry>;
  // Extra controls under the time field (the posting time suggestions of slice c).
  timeHelper?: (brandId: string, platform: PlanPlatform, setTime: (iso: string) => void) => ReactNode;
  onSubmit: (entry: Partial<PlanEntry>) => Promise<PlanEntry>;
  onDelete?: (id: string) => Promise<void>;
  onClose: () => void;
}

const FIELD = 'w-full rounded-lg border border-[#232C3F] bg-[#0B0E14] px-3 py-2 text-sm text-[#F1F5F9] focus:border-[#3B82F6] focus:outline-none';
const LABEL = 'block text-[13px] font-medium text-[#CBD5E1]';

export function PlanEntryForm({ mode, brands, defaultBrandId, initial, timeHelper, onSubmit, onDelete, onClose }: PlanEntryFormProps) {
  const { t } = useLanguage();
  const [brandId, setBrandId] = useState(initial?.brandId ?? defaultBrandId ?? brands[0]?.id ?? '');
  const [platform, setPlatform] = useState<PlanPlatform>(initial?.platform ?? 'x');
  const [plannedFor, setPlannedFor] = useState(toLocalInputValue(initial?.plannedFor));
  const [postedAt, setPostedAt] = useState(toLocalInputValue(initial?.postedAt ?? (mode === 'log' ? new Date().toISOString() : undefined)));
  const [title, setTitle] = useState(initial?.title ?? '');
  const [note, setNote] = useState(initial?.note ?? '');
  const [link, setLink] = useState(initial?.link ?? '');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmPosted, setConfirmPosted] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const status: PlanEntryStatus = initial?.status ?? (mode === 'log' ? 'posted' : 'planned');
  const brand = brands.find((b) => b.id === brandId);
  const reminder = aiLabelReminder({}, brand);
  const platformLabels: Record<PlanPlatform, string> = {
    x: t.journal.platformX,
    carousel: t.journal.platformCarousel,
    reels: t.journal.platformReels,
    other: t.journal.platformOther,
  };
  const heading = mode === 'plan' ? t.journal.formPlanTitle : mode === 'log' ? t.journal.formLogTitle : t.journal.formEditTitle;

  const errorText = (code: string) => (t.journal.errors as Record<string, string>)[code] ?? t.journal.errors.generic;

  const submit = async (nextStatus: PlanEntryStatus) => {
    const draft: Partial<PlanEntry> = {
      ...(initial?.id ? { id: initial.id, createdAt: initial.createdAt } : {}),
      brandId,
      platform,
      status: nextStatus,
      plannedFor: fromLocalInputValue(plannedFor),
      postedAt: nextStatus === 'posted' ? fromLocalInputValue(postedAt) : undefined,
      title,
      note,
      link: link.trim() || undefined,
      source: initial?.source ?? (mode === 'log' ? 'log' : 'plan'),
    };
    const checked = sanitizePlanEntry({ ...draft, id: draft.id ?? 'new' }, new Date().toISOString());
    if ('error' in checked) {
      setError(errorText(checked.error as PlanEntryError));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onSubmit(draft);
      onClose();
    } catch (err) {
      setError(errorText((err as { code?: string }).code ?? 'generic'));
    } finally {
      setBusy(false);
    }
  };

  const markPosted = () => {
    if (reminder.post || reminder.profile) setConfirmPosted(true);
    else void submit('posted');
  };

  const showPostedFields = mode === 'log' || status === 'posted';
  const showPlannedField = mode !== 'log';

  return (
    <section
      role="dialog"
      aria-label={heading}
      className="rounded-xl border border-[#374561] bg-[#121722] p-4 shadow-[0_16px_40px_rgba(0,0,0,0.45)]"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-base font-semibold text-[#F1F5F9]">{heading}</h2>
          <p className="mt-0.5 text-[13px] text-[#94A3B8]">{mode === 'log' ? t.journal.formLogHint : t.journal.formPlanHint}</p>
        </div>
        <button type="button" onClick={onClose} aria-label={t.common.close} className="rounded-md p-1.5 text-[#94A3B8] hover:bg-[#181F2E] hover:text-[#F1F5F9]">
          <X className="h-4 w-4" />
        </button>
      </div>

      <form
        className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          void submit(status);
        }}
      >
        <label className="space-y-1">
          <span className={LABEL}>{t.journal.fieldBrand}</span>
          <select value={brandId} onChange={(e) => setBrandId(e.target.value)} className={FIELD}>
            {brands.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1">
          <span className={LABEL}>{t.journal.fieldPlatform}</span>
          <select value={platform} onChange={(e) => setPlatform(e.target.value as PlanPlatform)} className={FIELD}>
            {PLAN_PLATFORMS.map((p) => (
              <option key={p} value={p}>
                {platformLabels[p]}
              </option>
            ))}
          </select>
        </label>
        {showPlannedField && (
          <label className="space-y-1">
            <span className={LABEL}>{t.journal.fieldPlannedFor}</span>
            <input type="datetime-local" value={plannedFor} onChange={(e) => setPlannedFor(e.target.value)} className={`${FIELD} font-mono`} />
            {timeHelper?.(brandId, platform, (iso) => setPlannedFor(toLocalInputValue(iso)))}
          </label>
        )}
        {showPostedFields && (
          <label className="space-y-1">
            <span className={LABEL}>{t.journal.fieldPostedAt}</span>
            <input type="datetime-local" value={postedAt} onChange={(e) => setPostedAt(e.target.value)} className={`${FIELD} font-mono`} />
          </label>
        )}
        <label className="space-y-1 sm:col-span-2">
          <span className={LABEL}>{t.journal.fieldTitle}</span>
          <input value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} className={FIELD} />
        </label>
        <label className="space-y-1 sm:col-span-2">
          <span className={LABEL}>{t.journal.fieldNote}</span>
          <textarea value={note} maxLength={2000} rows={2} onChange={(e) => setNote(e.target.value)} className={FIELD} />
        </label>
        {(showPostedFields || mode === 'edit') && (
          <label className="space-y-1 sm:col-span-2">
            <span className={LABEL}>{t.journal.fieldLink}</span>
            <input value={link} type="url" inputMode="url" maxLength={500} placeholder="https://" onChange={(e) => setLink(e.target.value)} className={`${FIELD} font-mono`} />
            <span className="block text-xs text-[#7C8EA6]">{t.journal.linkHint}</span>
          </label>
        )}

        {error && (
          <p role="alert" className="sm:col-span-2 text-[13px] text-[#FCA5A5]">
            {error}
          </p>
        )}

        {confirmPosted && (
          <div className="sm:col-span-2">
            <ConfirmBox
              message={
                <div className="space-y-1.5">
                  <span className="block">{t.journal.markPostedConfirm}</span>
                  <AiLabelNote {...reminder} />
                </div>
              }
              confirmLabel={t.journal.markPostedConfirmButton}
              onCancel={() => setConfirmPosted(false)}
              onConfirm={() => {
                setConfirmPosted(false);
                void submit('posted');
              }}
            />
          </div>
        )}
        {confirmDelete && initial?.id && onDelete && (
          <div className="sm:col-span-2">
            <ConfirmBox
              message={t.journal.deleteConfirm}
              confirmLabel={t.journal.deleteConfirmButton}
              onCancel={() => setConfirmDelete(false)}
              onConfirm={() => {
                setConfirmDelete(false);
                void onDelete(initial.id!).then(onClose, (err: { code?: string }) => setError(errorText(err.code ?? 'generic')));
              }}
            />
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
          <button
            type="submit"
            disabled={busy}
            className="inline-flex h-9 items-center rounded-lg bg-[#2563EB] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#1D4ED8] disabled:opacity-60"
          >
            {mode === 'plan' ? t.journal.create : mode === 'log' ? t.journal.logCreate : t.journal.save}
          </button>
          {mode === 'edit' && canChangeEntryStatus(status, 'posted') && status !== 'posted' && (
            <button type="button" disabled={busy} onClick={markPosted} className="inline-flex h-9 items-center rounded-lg border border-[#374561] bg-[#181F2E] px-3.5 text-sm font-medium text-[#F1F5F9] hover:border-[#4B5B7C]">
              {t.journal.markPosted}
            </button>
          )}
          {mode === 'edit' && status === 'planned' && (
            <button type="button" disabled={busy} onClick={() => void submit('skipped')} className="inline-flex h-9 items-center rounded-lg border border-[#374561] bg-[#181F2E] px-3.5 text-sm font-medium text-[#F1F5F9] hover:border-[#4B5B7C]">
              {t.journal.markSkipped}
            </button>
          )}
          {mode === 'edit' && status !== 'planned' && (
            <button type="button" disabled={busy} onClick={() => void submit('planned')} className="inline-flex h-9 items-center rounded-lg border border-[#374561] bg-[#181F2E] px-3.5 text-sm font-medium text-[#F1F5F9] hover:border-[#4B5B7C]">
              {t.journal.backToPlanned}
            </button>
          )}
          {mode === 'edit' && onDelete && (
            <button type="button" disabled={busy} onClick={() => setConfirmDelete(true)} className="ml-auto text-[13px] font-medium text-[#FCA5A5] hover:underline">
              {t.journal.deleteEntry}
            </button>
          )}
        </div>
      </form>
    </section>
  );
}

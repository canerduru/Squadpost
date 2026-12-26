import { AlertCircle, Check, Copy, Download, Loader2, Plus, Sparkles, Trash2, Upload, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState, type SetStateAction } from 'react';
import { DEFAULT_FORBIDDEN_WORDS } from '../data/seedData';
import { useLanguage } from '../i18n/LanguageContext';
import { publishAdapter, type ZernioAccountView } from '../services/publishAdapter';
import { renderAdapter } from '../services/renderAdapter';
import { CastEditor } from './CastEditor';
import VisualWorldPanel from './VisualWorldPanel';
import { AudienceSection } from './AudienceSection';
import { ConfirmBox } from './ConfirmBox';
import { isBrandDraftDirty } from '../utils/brandDraft';
import type {
  BrandLogoPlacement,
  BrandProfile,
  BrandProjectType,
  BrandStoryPersona,
  CarouselTemplate,
  FontStyle,
  FormatSelection,
  NarratorMode,
  OutputLanguage,
} from '../types/content';
import { slugifyFilename } from '../utils/contentGuardrails';
import { publishErrorText } from '../utils/publishErrors';
import {
  DEFAULT_LOGO_PLACEMENT,
  duplicateBrandProfile,
  safeColorInputValue,
  validateAndParseBrandJson,
} from '../utils/studioHelpers';
import { PageHeader } from './PageHeader';

interface BrandManagerProps {
  brands: BrandProfile[];
  activeBrandId: string;
  onSelectActiveBrand: (brandId: string) => void;
  onSaveBrand: (brand: BrandProfile) => void | Promise<void>;
  onDeleteBrand: (brandId: string) => Promise<void>;
  packCounts: Record<string, number>;
  onDirtyChange: (dirty: boolean) => void;
}

const ACCENT_PRESETS = ['#2563EB', '#D97706', '#059669', '#7C3AED', '#DC2626', '#0F172A'];

export function BrandManager({
  brands,
  activeBrandId,
  onSelectActiveBrand,
  onSaveBrand,
  onDeleteBrand,
  packCounts,
  onDirtyChange,
}: BrandManagerProps) {
  const { t, fmt } = useLanguage();
  const [selectedId, setSelectedId] = useState<string>(activeBrandId || brands[0]?.id || '');
  // The sidebar picker, Create or the Map moving the active brand opens it here too. Fields save on blur,
  // so clicking the picker has already saved what was typed.
  useEffect(() => {
    if (activeBrandId && brands.some((b) => b.id === activeBrandId)) setSelectedId(activeBrandId);
  }, [activeBrandId]);
  const [draft, setDraftState] = useState<BrandProfile | null>(null);
  const draftRef = useRef<BrandProfile | null>(null);
  const [committed, setCommitted] = useState<BrandProfile | null>(null);
  const setDraft = (next: SetStateAction<BrandProfile | null>) => {
    const value = typeof next === 'function' ? next(draftRef.current) : next;
    draftRef.current = value;
    setDraftState(value);
  };
  const [zernioAccounts, setZernioAccounts] = useState<ZernioAccountView[] | null>(null);
  const [socialMessage, setSocialMessage] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [newForbiddenWord, setNewForbiddenWord] = useState('');
  const [saveNotice, setSaveNotice] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [logoUploadError, setLogoUploadError] = useState<string | null>(null);
  const [tab, setTab] = useState<'projects' | 'characters'>(() =>
    brands.find((b) => b.id === (activeBrandId || brands[0]?.id))?.projectType === 'ai_influencer'
      ? 'characters'
      : 'projects',
  );
  const [mascotOpenId, setMascotOpenId] = useState<string | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const logoInputRef = useRef<HTMLInputElement | null>(null);

  const ensurePersona = (profile: BrandProfile): BrandStoryPersona =>
    profile.storyPersona ?? {
      enabled: false,
      storyWorld: '',
      narratorMode: 'character_speaks',
      narratorPersona: '',
      ttsVoiceId: '',
      ttsVoiceLabel: '',
    };

  const withArchetype = (draft: BrandProfile, preset: BrandProjectType): BrandProfile => {
    const presetFormats: Record<BrandProjectType, FormatSelection> = {
      ai_influencer: { xPost: false, carousel: true, reels: true },
      founder_ig: { xPost: false, carousel: true, reels: true },
      x_only: { xPost: true, carousel: false, reels: false },
      multi_channel: { xPost: true, carousel: true, reels: true },
      custom: draft.defaultFormats ?? { xPost: true, carousel: true, reels: true },
    };
    const existingPersona = ensurePersona(draft);
    return {
      ...draft,
      projectType: preset,
      defaultFormats: presetFormats[preset],
      storyPersona:
        preset === 'ai_influencer'
          ? { ...existingPersona, enabled: true }
          : preset === 'x_only'
            ? { ...existingPersona, enabled: false }
            : existingPersona,
    };
  };

  const applyArchetypePreset = (preset: BrandProjectType) => {
    if (!draft) return;
    commitDraft(withArchetype(draft, preset));
  };

  const updatePersona = (patch: Partial<BrandStoryPersona>, commitNow = false) => {
    if (!draft) return;
    const next: BrandProfile = {
      ...draft,
      storyPersona: { ...ensurePersona(draft), ...patch },
    };
    if (commitNow) commitDraft(next);
    else setDraft(next);
  };

  const handleUploadLogo = async (file: File) => {
    if (!draft) return;
    setUploadingLogo(true);
    setLogoUploadError(null);
    try {
      const uploaded = await renderAdapter.uploadSceneMedia(file);
      commitDraft({
        ...draft,
        visualKit: {
          ...draft.visualKit,
          logoPath: uploaded.mediaPath,
          logoPublicUrl: uploaded.mediaPublicUrl,
          logoPlacement: draft.visualKit.logoPlacement ?? { ...DEFAULT_LOGO_PLACEMENT },
        },
      });
    } catch (err) {
      setLogoUploadError(err instanceof Error ? err.message : t.brands.logoUploadError);
    } finally {
      setUploadingLogo(false);
    }
  };

  const handleRemoveLogo = () => {
    if (!draft) return;
    const { logoPath: _lp, logoPublicUrl: _lpu, ...restKit } = draft.visualKit;
    commitDraft({
      ...draft,
      visualKit: restKit,
    });
  };

  const toggleLogoPlacement = (key: keyof BrandLogoPlacement) => {
    if (!draft) return;
    const current = draft.visualKit.logoPlacement ?? { ...DEFAULT_LOGO_PLACEMENT };
    commitDraft({
      ...draft,
      visualKit: {
        ...draft.visualKit,
        logoPlacement: {
          ...current,
          [key]: !current[key],
        },
      },
    });
  };

  const selectedBrand = brands.find((b) => b.id === selectedId) ?? brands[0] ?? null;

  useEffect(() => {
    if (selectedBrand) {
      setCommitted(selectedBrand);
      setDraft(selectedBrand);
    }
  }, [selectedBrand]);

  // Fields save on blur, so unsaved typing exists only while a field still has focus (or the tab is closing).
  const dirty = isBrandDraftDirty(draft, committed);
  useLayoutEffect(() => {
    onDirtyChange(dirty);
  }, [dirty, onDirtyChange]);
  useEffect(() => () => onDirtyChange(false), [onDirtyChange]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  useEffect(() => {
    setConfirmDelete(false);
  }, [selectedBrand?.id]);

  const selectedKind = selectedBrand?.projectType === 'ai_influencer' ? 'characters' : 'projects';
  useEffect(() => {
    setTab(selectedKind);
  }, [selectedBrand?.id, selectedKind]);

  const tabBrands = brands.filter(
    (b) => (b.projectType === 'ai_influencer' ? 'characters' : 'projects') === tab,
  );

  const selectTab = (next: 'projects' | 'characters') => {
    setTab(next);
    if (next !== selectedKind) {
      const first = brands.find(
        (b) => (b.projectType === 'ai_influencer' ? 'characters' : 'projects') === next,
      );
      if (first) setSelectedId(first.id);
    }
  };

  const triggerNotice = (text: string) => {
    setSaveNotice(text);
    window.setTimeout(() => {
      setSaveNotice((current) => (current === text ? null : current));
    }, 2600);
  };

  const commitDraft = (next: BrandProfile, notice?: string) => {
    setCommitted(next);
    setDraft(next);
    const saved = onSaveBrand(next);
    if (notice) triggerNotice(notice);
    return saved;
  };

  const handleLoadAccounts = async () => {
    setSocialMessage(null);
    try {
      const accounts = await publishAdapter.listAccounts();
      setZernioAccounts(accounts);
      setSocialMessage(fmt(t.publish.accountsLoaded, { count: accounts.length }));
    } catch (err) {
      setZernioAccounts(null);
      setSocialMessage(fmt(t.publish.accountsLoadFailed, { error: publishErrorText(t, err, String(err)) }));
    }
  };

  // A dropdown of connected Zernio accounts once they are loaded; a plain ID field before that.
  const renderAccountField = (
    field: 'zernioXAccountId' | 'zernioIgAccountId',
    id: string,
    label: string,
    platforms: string[],
  ) => {
    if (!draft) return null;
    const value = draft.socialAccounts[field];
    const withValue = (nextValue: string): BrandProfile => ({
      ...draft,
      socialAccounts: { ...draft.socialAccounts, [field]: nextValue },
    });
    const options = zernioAccounts?.filter((account) => platforms.includes(account.platform)) ?? null;
    const fieldClass =
      'w-full rounded-lg border border-[#EAEAEA] bg-[#FAFAFA] px-3 py-2 font-mono text-xs text-[#111111] placeholder:text-[#999999] focus:border-[#111111] focus:bg-white focus:outline-none';
    return (
      <div>
        <label htmlFor={id} className="block text-xs font-medium text-[#666666] mb-1">
          {label}
        </label>
        {options ? (
          <select id={id} value={value} onChange={(e) => commitDraft(withValue(e.target.value))} className={fieldClass}>
            <option value="">{t.publish.accountNone}</option>
            {value && !options.some((account) => account.id === value) && <option value={value}>{value}</option>}
            {options.map((account) => (
              <option key={account.id} value={account.id}>
                {`@${account.username}${account.displayName ? ` (${account.displayName})` : ''}${
                  account.status !== 'connected' ? ` · ${account.status}` : ''
                }`}
              </option>
            ))}
          </select>
        ) : (
          <input
            id={id}
            type="text"
            placeholder={t.brands.connectAfterExportPlaceholder}
            value={value}
            onChange={(e) => setDraft(withValue(e.target.value))}
            onBlur={() => commitDraft(draft)}
            className={fieldClass}
          />
        )}
      </div>
    );
  };

  const handleAddBrand = () => {
    const nextNum = String(brands.length + 1).padStart(2, '0');
    const accent = ACCENT_PRESETS[brands.length % ACCENT_PRESETS.length];
    const created: BrandProfile = {
      id: `brand-project-${Date.now()}`,
      name: `Project ${nextNum} — New Brand`,
      niche: 'Independent Product',
      targetAudience: 'Define the exact reader or buyer for this brand',
      accentColor: accent,
      outputLanguage: 'EN',
      voiceMarkdown: `# Voice & Editorial Rules\n\n## Tone\n- Clear, specific, zero hype.\n\n## Structure\n- Lead with a real constraint or metric.\n- Short, scannable paragraphs.`,
      forbiddenWords: [...DEFAULT_FORBIDDEN_WORDS],
      examplePosts: [
        'Write a real reference post that captures the cadence you want Gemini to match.',
        'Add a second concrete post showing how you frame lessons or product updates.',
      ],
      visualKit: {
        bgColor: '#FAFAFA',
        surfaceColor: '#FFFFFF',
        textColor: '#111111',
        accentColor: accent,
        fontStyle: 'modern-sans',
        carouselTemplate: 'minimal-quote',
      },
      socialAccounts: {
        xHandle: '',
        instagramHandle: '',
        zernioXAccountId: '',
        zernioIgAccountId: '',
      },
      updatedAt: new Date().toISOString(),
    };
    onSaveBrand(tab === 'characters' ? withArchetype(created, 'ai_influencer') : created);
    setSelectedId(created.id);
    onSelectActiveBrand(created.id);
    triggerNotice(fmt(t.brands.noticeCreated, { name: created.name }));
  };

  // The delete is refused while a scheduled Zernio post of this brand cannot be cancelled.
  const handleDeleteCurrent = async () => {
    if (!draft || brands.length <= 1) return;
    const remaining = brands.filter((b) => b.id !== draft.id);
    setDeleteError(null);
    try {
      await onDeleteBrand(draft.id);
    } catch (err) {
      setDeleteError(fmt(t.publish.deleteFailed, { error: publishErrorText(t, err, String(err)) }));
      return;
    }
    if (remaining[0]) {
      setSelectedId(remaining[0].id);
      if (activeBrandId === draft.id) {
        onSelectActiveBrand(remaining[0].id);
      }
    }
  };

  const handleExportJson = () => {
    if (!draft) return;
    const blob = new Blob([JSON.stringify(draft, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${slugifyFilename(draft.name)}-brand-as-code.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    triggerNotice(t.brands.noticeExported);
  };

  const handleImportJson = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setImportError(null);
    try {
      const rawText = await file.text();
      const result = validateAndParseBrandJson(
        rawText,
        brands.map((b) => b.id),
      );
      if (!result.ok) {
        setImportError(
          result.errorCode === 'invalid_json'
            ? t.brands.importErrorInvalidJson
            : t.brands.importErrorInvalidSchema,
        );
        return;
      }
      onSaveBrand(result.brand);
      setSelectedId(result.brand.id);
      triggerNotice(fmt(t.brands.noticeImported, { name: result.brand.name }));
    } catch {
      setImportError(t.brands.importErrorInvalidJson);
    }
  };

  const handleDuplicateBrand = () => {
    if (!draft) return;
    const cloned = duplicateBrandProfile(draft, t.brands.duplicateSuffix);
    onSaveBrand(cloned);
    setSelectedId(cloned.id);
    triggerNotice(fmt(t.brands.noticeDuplicated, { name: cloned.name }));
  };

  const handleAddForbiddenWord = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft) return;
    const trimmed = newForbiddenWord.trim();
    if (!trimmed) return;
    if (draft.forbiddenWords.some((w) => w.toLowerCase() === trimmed.toLowerCase())) {
      setNewForbiddenWord('');
      return;
    }
    const next = { ...draft, forbiddenWords: [...draft.forbiddenWords, trimmed] };
    commitDraft(next);
    setNewForbiddenWord('');
  };

  const removeForbiddenWord = (word: string) => {
    if (!draft) return;
    commitDraft({
      ...draft,
      forbiddenWords: draft.forbiddenWords.filter((w) => w !== word),
    });
  };

  const updateExamplePost = (index: number, value: string) => {
    if (!draft) return;
    const nextPosts = draft.examplePosts.map((p, idx) => (idx === index ? value : p));
    setDraft({ ...draft, examplePosts: nextPosts });
  };

  const addExamplePost = () => {
    if (!draft || draft.examplePosts.length >= 5) return;
    commitDraft({ ...draft, examplePosts: [...draft.examplePosts, ''] });
  };

  const removeExamplePost = (index: number) => {
    if (!draft || draft.examplePosts.length <= 1) return;
    commitDraft({
      ...draft,
      examplePosts: draft.examplePosts.filter((_, idx) => idx !== index),
    });
  };

  return (
    <div className="space-y-6 pb-16">
      <PageHeader
        title={t.brands.heading}
        subtitle={t.brands.subtitle}
        actions={
          <button
            type="button"
            onClick={handleAddBrand}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#2563EB] px-3.5 text-sm font-semibold text-white transition-colors hover:bg-[#1D4ED8] whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            <span>{t.brands.addBrandButton}</span>
          </button>
        }
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Project List */}
        <div className="lg:col-span-4 space-y-2 lg:sticky lg:top-6">
          <div role="group" aria-label={`${t.brands.tabProjects} / ${t.brands.tabCharacters}`} className="grid grid-cols-2 rounded-lg bg-[#F4F4F5] p-1">
            {(
              [
                { id: 'projects' as const, label: t.brands.tabProjects },
                { id: 'characters' as const, label: t.brands.tabCharacters },
              ] as const
            ).map((item) => {
              const count = brands.filter(
                (b) => (b.projectType === 'ai_influencer' ? 'characters' : 'projects') === item.id,
              ).length;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={tab === item.id}
                  onClick={() => selectTab(item.id)}
                  className={`rounded-md px-2 py-1.5 text-xs font-medium transition-colors ${
                    tab === item.id
                      ? 'bg-white text-[#111111] shadow-xs'
                      : 'text-[#666666] hover:text-[#111111]'
                  }`}
                >
                  {item.label} ({count})
                </button>
              );
            })}
          </div>
          {tabBrands.length === 0 && (
            <p className="px-1 py-3 text-xs text-[#666666]">{t.brands.tabEmpty}</p>
          )}
          {tabBrands.map((brand) => {
            const isSelected = brand.id === draft?.id;
            const isActiveContext = brand.id === activeBrandId;
            return (
              <button
                key={brand.id}
                type="button"
                onClick={() => setSelectedId(brand.id)}
                className={`w-full rounded-xl border p-4 text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#111111] ${
                  isSelected
                    ? 'border-[#111111] bg-white shadow-[0_2px_10px_rgba(0,0,0,0.04)]'
                    : 'border-[#EAEAEA] bg-white hover:border-[#D4D4D4]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2 min-w-0">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: brand.accentColor }}
                      aria-hidden="true"
                    />
                    <span className="truncate font-display text-[14px] font-semibold text-[#111111]">
                      {brand.name}
                    </span>
                  </span>
                  <span className="font-mono text-xs text-[#666666] shrink-0">
                    {brand.outputLanguage}
                  </span>
                </div>

                <div className="mt-1.5 flex items-center justify-between text-xs text-[#666666]">
                  <span className="truncate">{brand.niche}</span>
                  {isActiveContext && (
                    <span className="font-mono text-xs text-[#111111] shrink-0">
                      {t.common.active}
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </div>

        {/* Right Brand-as-Code Editor */}
        {draft && (
          <div className="lg:col-span-8 rounded-xl border border-[#EAEAEA] bg-white shadow-[0_1px_3px_rgba(0,0,0,0.03)] divide-y divide-[#EAEAEA]">
            {/* Editor Header */}
            <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-4">
              <div className="flex items-center gap-2.5 min-w-0">
                <span
                  className="h-3 w-3 shrink-0 rounded-full"
                  style={{ backgroundColor: draft.accentColor }}
                  aria-hidden="true"
                />
                <span className="font-display text-base font-semibold text-[#111111] truncate">
                  {draft.name}
                </span>
                {saveNotice && (
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-[#15803D]">
                    <Check className="h-3.5 w-3.5" />
                    <span>{saveNotice}</span>
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {draft.id !== activeBrandId && (
                  <button
                    type="button"
                    onClick={() => onSelectActiveBrand(draft.id)}
                    className="rounded-lg border border-[#EAEAEA] bg-white px-3 py-1.5 text-xs font-medium text-[#111111] hover:border-[#111111] transition-colors whitespace-nowrap"
                  >
                    {t.brands.setActiveButton}
                  </button>
                )}

                <input
                  ref={importInputRef}
                  type="file"
                  accept=".json,application/json"
                  onChange={handleImportJson}
                  className="hidden"
                  aria-label={t.brands.importJsonButton}
                />
                <button
                  type="button"
                  onClick={() => {
                    setImportError(null);
                    importInputRef.current?.click();
                  }}
                  title={t.brands.importJsonTooltip}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#EAEAEA] bg-white px-3 py-1.5 text-xs font-medium text-[#111111] hover:border-[#111111] transition-colors whitespace-nowrap"
                >
                  <Upload className="h-3.5 w-3.5" />
                  <span>{t.brands.importJsonButton}</span>
                </button>

                <button
                  type="button"
                  onClick={handleExportJson}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#EAEAEA] bg-[#FAFAFA] px-3 py-1.5 text-xs font-medium text-[#111111] hover:border-[#111111] hover:bg-white transition-colors whitespace-nowrap"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>{t.brands.exportJsonButton}</span>
                </button>

                <button
                  type="button"
                  onClick={handleDuplicateBrand}
                  title={t.brands.duplicateTooltip}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#EAEAEA] bg-white px-3 py-1.5 text-xs font-medium text-[#111111] hover:border-[#111111] transition-colors whitespace-nowrap"
                >
                  <Copy className="h-3.5 w-3.5 text-[#666666]" />
                  <span>{t.brands.duplicateButton}</span>
                </button>

                <button
                  type="button"
                  onClick={() => commitDraft(draft, t.brands.noticeSaved)}
                  className="rounded-lg bg-[#111111] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#262626] transition-colors whitespace-nowrap"
                >
                  {t.brands.saveProfileButton}
                </button>

                {brands.length > 1 &&
                  (confirmDelete ? (
                    <ConfirmBox
                      message={fmt(t.brands.deleteBrandConfirm, { name: draft.name, count: packCounts[draft.id] ?? 0 })}
                      confirmLabel={t.brands.deleteBrandConfirmButton}
                      onCancel={() => setConfirmDelete(false)}
                      onConfirm={() => {
                        setConfirmDelete(false);
                        void handleDeleteCurrent();
                      }}
                    />
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(true)}
                      aria-label={fmt(t.brands.deleteBrandAria, { name: draft.name })}
                      className="rounded-md p-1.5 text-[#999999] hover:text-[#DC2626] transition-colors"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  ))}
                {deleteError && (
                  <span role="alert" className="text-xs text-[#B91C1C]">
                    {deleteError}
                  </span>
                )}
              </div>
            </div>

            {importError && (
              <div
                role="alert"
                className="flex items-center justify-between gap-2 bg-[#FEF2F2] px-6 py-2.5 text-xs text-[#B91C1C]"
              >
                <span className="inline-flex items-center gap-2">
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                  <span>{importError}</span>
                </span>
                <button
                  type="button"
                  onClick={() => setImportError(null)}
                  aria-label={t.common.cancel}
                  className="rounded p-0.5 text-[#B91C1C] hover:bg-[#FEE2E2]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {/* Identity & Language */}
            <section className="p-6 space-y-4">
              <h3 className="font-display text-sm font-semibold text-[#111111]">
                {t.brands.sectionIdentity}
              </h3>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="brand-name-input"
                    className="block text-xs font-medium text-[#666666] mb-1.5"
                  >
                    {t.brands.projectNameLabel}
                  </label>
                  <input
                    id="brand-name-input"
                    type="text"
                    value={draft.name}
                    onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                    onBlur={() => commitDraft(draft)}
                    className="w-full rounded-lg border border-[#EAEAEA] bg-white px-3 py-2 text-sm text-[#111111] focus:border-[#111111] focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="brand-niche-input"
                    className="block text-xs font-medium text-[#666666] mb-1.5"
                  >
                    {t.brands.nicheLabel}
                  </label>
                  <input
                    id="brand-niche-input"
                    type="text"
                    value={draft.niche}
                    onChange={(e) => setDraft({ ...draft, niche: e.target.value })}
                    onBlur={() => commitDraft(draft)}
                    className="w-full rounded-lg border border-[#EAEAEA] bg-white px-3 py-2 text-sm text-[#111111] focus:border-[#111111] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="brand-audience-input"
                  className="block text-xs font-medium text-[#666666] mb-1.5"
                >
                  {t.brands.audienceLabel}
                </label>
                <input
                  id="brand-audience-input"
                  type="text"
                  value={draft.targetAudience}
                  onChange={(e) => setDraft({ ...draft, targetAudience: e.target.value })}
                  onBlur={() => commitDraft(draft)}
                  className="w-full rounded-lg border border-[#EAEAEA] bg-white px-3 py-2 text-sm text-[#111111] focus:border-[#111111] focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <span className="block text-xs font-medium text-[#666666] mb-1.5">
                    {t.brands.outputLanguageLabel}
                  </span>
                  <div className="inline-flex rounded-lg bg-[#F4F4F5] p-1">
                    {(['EN', 'TR'] as OutputLanguage[]).map((lang) => (
                      <button
                        key={lang}
                        type="button"
                        onClick={() => commitDraft({ ...draft, outputLanguage: lang })}
                        className={`rounded-md px-4 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                          draft.outputLanguage === lang
                            ? 'bg-white text-[#111111] shadow-xs'
                            : 'text-[#666666] hover:text-[#111111]'
                        }`}
                      >
                        {lang === 'EN' ? t.brands.outputLangEn : t.brands.outputLangTr}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <span className="block text-xs font-medium text-[#666666] mb-1.5">
                    {t.brands.accentColorLabel}
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    {ACCENT_PRESETS.map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        aria-label={fmt(t.brands.accentSwatchAria, { hex })}
                        onClick={() =>
                          commitDraft({
                            ...draft,
                            accentColor: hex,
                            visualKit: { ...draft.visualKit, accentColor: hex },
                          })
                        }
                        className={`h-7 w-7 rounded-full border-2 transition-transform ${
                          draft.accentColor.toLowerCase() === hex.toLowerCase()
                            ? 'border-[#111111] scale-110'
                            : 'border-transparent'
                        }`}
                        style={{ backgroundColor: hex }}
                      />
                    ))}
                    <input
                      aria-label={t.brands.accentCustomAria}
                      type="text"
                      value={draft.accentColor}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          accentColor: e.target.value,
                          visualKit: { ...draft.visualKit, accentColor: e.target.value },
                        })
                      }
                      onBlur={() => commitDraft(draft)}
                      className="w-24 rounded-md border border-[#EAEAEA] px-2.5 py-1 font-mono text-xs text-[#111111] focus:border-[#111111] focus:outline-none"
                    />
                  </div>
                </div>
              </div>
            </section>

            {/* Extensible Project Archetype, Default Channels & Character / Voice Persona */}
            <section className="p-6 space-y-5">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-[#60A5FA]" />
                  <h4 className="font-display text-sm font-semibold text-[#111111]">
                    {t.brands.archetypeSectionTitle}
                  </h4>
                </div>
                <p className="text-xs text-[#666666]">{t.brands.archetypeSectionHint}</p>
              </div>

              {/* Archetype Presets */}
              <div className="flex flex-wrap gap-2">
                {(
                  [
                    { id: 'ai_influencer' as const, label: t.brands.archetypeAiInfluencer },
                    { id: 'founder_ig' as const, label: t.brands.archetypeFounderIg },
                    { id: 'x_only' as const, label: t.brands.archetypeXOnly },
                    { id: 'multi_channel' as const, label: t.brands.archetypeMulti },
                    { id: 'custom' as const, label: t.brands.archetypeCustom },
                  ] as const
                ).map((preset) => {
                  const active = (draft.projectType ?? 'multi_channel') === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => applyArchetypePreset(preset.id)}
                      className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                        active
                          ? 'border-[#111111] bg-[#111111] text-white'
                          : 'border-[#EAEAEA] bg-[#FAFAFA] text-[#666666] hover:border-[#111111] hover:text-[#111111]'
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>

              {/* Composable Default Output Channels */}
              <div className="space-y-2">
                <div className="text-xs font-medium text-[#666666]">
                  {t.brands.defaultChannelsLabel}
                </div>
                <div className="flex flex-wrap gap-2">
                  {(
                    [
                      { key: 'xPost' as const, label: 'X (Twitter)' },
                      { key: 'carousel' as const, label: 'IG Carousel (4:5)' },
                      { key: 'reels' as const, label: 'IG Reels (9:16)' },
                    ] as const
                  ).map((ch) => {
                    const currentFormats = draft.defaultFormats ?? {
                      xPost: true,
                      carousel: true,
                      reels: true,
                    };
                    const enabled = currentFormats[ch.key];
                    return (
                      <button
                        key={ch.key}
                        type="button"
                        role="checkbox"
                        aria-checked={enabled}
                        onClick={() =>
                          commitDraft({
                            ...draft,
                            defaultFormats: {
                              ...currentFormats,
                              [ch.key]: !enabled,
                            },
                          })
                        }
                        className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors ${
                          enabled
                            ? 'border-[#111111] bg-[#FAFAFA] text-[#111111]'
                            : 'border-[#EAEAEA] bg-white text-[#666666]'
                        }`}
                      >
                        <span
                          className={`flex h-3.5 w-3.5 items-center justify-center rounded border ${
                            enabled
                              ? 'border-[#111111] bg-[#111111] text-white'
                              : 'border-[#CCCCCC]'
                          }`}
                        >
                          {enabled && <Check className="h-2.5 w-2.5" />}
                        </span>
                        <span>{ch.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Character, Story World & Separate Voiceover Toggle */}
              <div className="rounded-xl border border-[#EAEAEA] bg-[#FAFAFA] p-4 space-y-4">
                <label className="flex items-center justify-between gap-3 cursor-pointer">
                  <span className="text-xs font-semibold text-[#111111]">
                    {t.brands.personaToggleLabel}
                  </span>
                  <input
                    type="checkbox"
                    checked={Boolean(draft.storyPersona?.enabled)}
                    onChange={(e) => updatePersona({ enabled: e.target.checked }, true)}
                    className="h-4 w-4 accent-[#2563EB]"
                  />
                </label>

                {draft.storyPersona?.enabled && (
                  <div className="space-y-4 border-t border-[#EAEAEA] pt-4">
                    <div>
                      <label className="block text-xs font-medium text-[#666666] mb-1">
                        {t.brands.storyWorldLabel}
                      </label>
                      <textarea
                        rows={2}
                        value={draft.storyPersona.storyWorld}
                        onChange={(e) => updatePersona({ storyWorld: e.target.value })}
                        onBlur={() => commitDraft(draft)}
                        placeholder={t.brands.storyWorldPlaceholder}
                        className="w-full rounded-lg border border-[#EAEAEA] bg-white px-3 py-2 text-sm text-[#111111] focus:border-[#111111] focus:outline-none"
                      />
                    </div>

                    {/* Separate Narrator vs Character Speaks + Dedicated TTS Voice ID */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                      <div>
                        <label className="block text-xs font-medium text-[#666666] mb-1.5">
                          {t.brands.narratorModeLabel}
                        </label>
                        <div className="grid grid-cols-2 rounded-lg bg-[#F4F4F5] p-1">
                          {(
                            [
                              { id: 'character_speaks' as NarratorMode, label: t.brands.narratorModeSame },
                              { id: 'separate_narrator' as NarratorMode, label: t.brands.narratorModeSeparate },
                            ] as const
                          ).map((mode) => (
                            <button
                              key={mode.id}
                              type="button"
                              aria-pressed={draft.storyPersona?.narratorMode === mode.id}
                              onClick={() => updatePersona({ narratorMode: mode.id }, true)}
                              className={`rounded-md px-2 py-1.5 text-[13px] font-medium transition-colors ${
                                draft.storyPersona?.narratorMode === mode.id
                                  ? 'bg-white text-[#111111] shadow-xs'
                                  : 'text-[#666666] hover:text-[#111111]'
                              }`}
                            >
                              {mode.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-[#666666] mb-1.5">
                          {t.brands.ttsVoiceIdLabel}
                        </label>
                        <input
                          type="text"
                          value={draft.storyPersona.ttsVoiceId}
                          onChange={(e) => updatePersona({ ttsVoiceId: e.target.value })}
                          onBlur={() => commitDraft(draft)}
                          placeholder={t.brands.ttsVoiceIdPlaceholder}
                          className="w-full rounded-lg border border-[#EAEAEA] bg-white px-3 py-1.5 font-mono text-xs text-[#111111] focus:border-[#111111] focus:outline-none"
                        />
                      </div>
                    </div>

                    {draft.storyPersona.narratorMode === 'separate_narrator' && (
                      <div>
                        <label className="block text-xs font-medium text-[#666666] mb-1">
                          {t.brands.narratorPersonaLabel}
                        </label>
                        <input
                          type="text"
                          value={draft.storyPersona.narratorPersona}
                          onChange={(e) => updatePersona({ narratorPersona: e.target.value })}
                          onBlur={() => commitDraft(draft)}
                          placeholder={t.brands.narratorPersonaPlaceholder}
                          className="w-full rounded-lg border border-[#EAEAEA] bg-white px-3 py-2 text-sm text-[#111111] focus:border-[#111111] focus:outline-none"
                        />
                      </div>
                    )}
                  </div>
                )}
              </div>

              {(draft.projectType === 'ai_influencer' ||
                (draft.cast?.length ?? 0) > 0 ||
                mascotOpenId === draft.id) ? (
                <CastEditor
                  key={draft.id}
                  brandId={draft.id}
                  cast={draft.cast ?? []}
                  onChange={(update) =>
                    setDraft((current) =>
                      current?.id === draft.id ? { ...current, cast: update(current.cast ?? []) } : current,
                    )
                  }
                  onCommit={(update) => {
                    const current = draftRef.current;
                    if (current?.id === draft.id) return commitDraft({ ...current, cast: update(current.cast ?? []) });
                  }}
                />
              ) : (
                <button
                  type="button"
                  onClick={() => setMascotOpenId(draft.id)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#EAEAEA] bg-[#FAFAFA] px-3 py-1.5 text-xs font-medium text-[#111111] hover:border-[#111111]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>{t.brands.castMascotToggle}</span>
                </button>
              )}

              {(draft.cast?.length ?? 0) > 0 && (
                <div className="space-y-1.5">
                  <div id="production-path-label" className="text-xs font-medium text-[#666666]">
                    {t.brands.productionPathLabel}
                  </div>
                  <div
                    role="group"
                    aria-labelledby="production-path-label"
                    className="grid grid-cols-2 max-w-xs rounded-lg bg-[#F4F4F5] p-1"
                  >
                    {(
                      [
                        { id: 'flow' as const, label: t.brands.productionPathFlow },
                        { id: 'blender' as const, label: t.brands.productionPathBlender },
                      ] as const
                    ).map((path) => {
                      const active = (draft.productionPath ?? 'flow') === path.id;
                      return (
                        <button
                          key={path.id}
                          type="button"
                          aria-pressed={active}
                          onClick={() => commitDraft({ ...draft, productionPath: path.id })}
                          className={`rounded-md px-2 py-1.5 text-[13px] font-medium transition-colors ${
                            active ? 'bg-white text-[#111111] shadow-xs' : 'text-[#666666] hover:text-[#111111]'
                          }`}
                        >
                          {path.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </section>

            <section className="p-6 space-y-2">
              <label
                htmlFor="brand-current-focus"
                className="font-display text-sm font-semibold text-[#111111]"
              >
                {t.brands.currentFocusLabel}
              </label>
              <p className="text-xs text-[#666666]">{t.brands.currentFocusHint}</p>
              <input
                id="brand-current-focus"
                type="text"
                maxLength={300}
                value={draft.customMetadata?.currentFocus ?? ''}
                placeholder={t.brands.currentFocusPlaceholder}
                onChange={(e) =>
                  setDraft({ ...draft, customMetadata: { ...draft.customMetadata, currentFocus: e.target.value } })
                }
                onBlur={() => commitDraft(draft)}
                className="w-full rounded-lg border border-[#EAEAEA] bg-white px-3 py-2 text-sm text-[#111111] focus:border-[#111111] focus:outline-none"
              />
              <label
                htmlFor="brand-trend-keywords"
                className="block pt-3 font-display text-sm font-semibold text-[#111111]"
              >
                {t.brands.trendKeywordsLabel}
              </label>
              <p className="text-xs text-[#666666]">{t.brands.trendKeywordsHint}</p>
              {(draft.projectType === 'ai_influencer' || (draft.cast?.length ?? 0) > 0) && (
                <p className="text-xs text-[#666666]">{t.brands.trendKeywordsEpisodeHint}</p>
              )}
              <input
                id="brand-trend-keywords"
                type="text"
                maxLength={500}
                value={draft.customMetadata?.trendKeywords ?? ''}
                placeholder={t.brands.trendKeywordsPlaceholder}
                onChange={(e) =>
                  setDraft({ ...draft, customMetadata: { ...draft.customMetadata, trendKeywords: e.target.value } })
                }
                onBlur={() => commitDraft(draft)}
                className="w-full rounded-lg border border-[#EAEAEA] bg-white px-3 py-2 text-sm text-[#111111] focus:border-[#111111] focus:outline-none"
              />
            </section>

            <AudienceSection key={`audience-${draft.id}`} draft={draft} setDraft={setDraft} commitDraft={commitDraft} />

            {/* voice.md Editor */}
            <section className="p-6 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label
                  htmlFor="brand-voice-md"
                  className="font-display text-sm font-semibold text-[#111111]"
                >
                  {t.brands.voiceGuideTitle} (<span className="font-mono text-xs font-normal">voice.md</span>)
                </label>
                <span className="font-mono text-xs text-[#999999]">
                  {t.brands.voiceGuideHint}
                </span>
              </div>
              <textarea
                id="brand-voice-md"
                rows={8}
                value={draft.voiceMarkdown}
                onChange={(e) => setDraft({ ...draft, voiceMarkdown: e.target.value })}
                onBlur={() => commitDraft(draft)}
                className="w-full rounded-lg border border-[#EAEAEA] bg-[#FAFAFA] px-4 py-3 font-mono text-xs leading-relaxed text-[#111111] focus:border-[#111111] focus:bg-white focus:outline-none"
              />
            </section>

            {/* Forbidden Words Tag Input */}
            <section className="p-6 space-y-3">
              <div>
                <h3 className="font-display text-sm font-semibold text-[#111111]">
                  {t.brands.forbiddenTitle}
                </h3>
                <p className="mt-0.5 text-xs text-[#666666]">{t.brands.forbiddenSubtitle}</p>
              </div>

              <div className="flex flex-wrap gap-2">
                {draft.forbiddenWords.map((word) => (
                  <span
                    key={word}
                    className="inline-flex items-center gap-1.5 rounded-md border border-[#EAEAEA] bg-[#FAFAFA] px-2.5 py-1 text-xs text-[#111111]"
                  >
                    <span>{word}</span>
                    <button
                      type="button"
                      onClick={() => removeForbiddenWord(word)}
                      aria-label={fmt(t.brands.removeForbiddenAria, { word })}
                      className="text-[#999999] hover:text-[#DC2626]"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ))}
              </div>

              <form onSubmit={handleAddForbiddenWord} className="flex items-center gap-2 max-w-md">
                <label htmlFor="add-forbidden-word" className="sr-only">
                  {t.brands.addForbiddenSr}
                </label>
                <input
                  id="add-forbidden-word"
                  type="text"
                  value={newForbiddenWord}
                  onChange={(e) => setNewForbiddenWord(e.target.value)}
                  placeholder={t.brands.addForbiddenPlaceholder}
                  className="flex-1 rounded-lg border border-[#EAEAEA] bg-white px-3 py-1.5 text-xs text-[#111111] focus:border-[#111111] focus:outline-none"
                />
                <button
                  type="submit"
                  className="rounded-lg border border-[#EAEAEA] bg-[#FAFAFA] px-3 py-1.5 text-xs font-medium text-[#111111] hover:border-[#111111] hover:bg-white transition-colors"
                >
                  {t.common.add}
                </button>
              </form>
            </section>

            {/* Few-Shot Example Posts */}
            <section className="p-6 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="font-display text-sm font-semibold text-[#111111]">
                    {fmt(t.brands.examplesTitle, { count: draft.examplePosts.length })}
                  </h3>
                  <p className="mt-0.5 text-xs text-[#666666]">{t.brands.examplesSubtitle}</p>
                </div>
                {draft.examplePosts.length < 5 && (
                  <button
                    type="button"
                    onClick={addExamplePost}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#111111] hover:underline whitespace-nowrap"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>{t.brands.addExampleButton}</span>
                  </button>
                )}
              </div>

              <div className="space-y-2.5">
                {draft.examplePosts.map((post, idx) => (
                  <div key={idx} className="flex items-start gap-2">
                    <span className="font-mono text-xs text-[#999999] pt-2.5 w-6 shrink-0">
                      0{idx + 1}
                    </span>
                    <textarea
                      aria-label={fmt(t.brands.exampleAria, { num: idx + 1 })}
                      rows={2}
                      value={post}
                      onChange={(e) => updateExamplePost(idx, e.target.value)}
                      onBlur={() => commitDraft(draft)}
                      className="flex-1 rounded-lg border border-[#EAEAEA] bg-white px-3 py-2 text-sm leading-relaxed text-[#111111] focus:border-[#111111] focus:outline-none"
                    />
                    {draft.examplePosts.length > 1 && (
                      <button
                        type="button"
                        onClick={() => removeExamplePost(idx)}
                        aria-label={fmt(t.brands.removeExampleAria, { num: idx + 1 })}
                        className="mt-1.5 p-1.5 text-[#999999] hover:text-[#DC2626]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </section>

            <VisualWorldPanel
              key={draft.id}
              brand={draft}
              onCommit={(next) => {
                onSaveBrand(next);
                if (draftRef.current?.id === next.id) setCommitted(next);
                setDraft((current) => (current?.id === next.id ? next : current));
              }}
            />

            {/* Visual Kit */}
            <section className="p-6 space-y-4">
              <h3 className="font-display text-sm font-semibold text-[#111111]">
                {t.brands.visualKitTitle}
              </h3>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-3">
                  <div className="grid grid-cols-2 gap-3">
                    {(
                      [
                        { key: 'bgColor' as const, label: t.brands.vkitBg },
                        { key: 'surfaceColor' as const, label: t.brands.vkitSurface },
                        { key: 'textColor' as const, label: t.brands.vkitText },
                        { key: 'accentColor' as const, label: t.brands.vkitAccent },
                      ] as const
                    ).map((field) => (
                      <div key={field.key}>
                        <label
                          htmlFor={`vkit-${field.key}`}
                          className="block text-xs font-medium text-[#666666] mb-1"
                        >
                          {field.label}
                        </label>
                        <div className="flex items-center gap-2 rounded-lg border border-[#EAEAEA] bg-white px-2 py-1.5 focus-within:border-[#111111]">
                          <input
                            id={`vkit-${field.key}`}
                            type="color"
                            value={safeColorInputValue(draft.visualKit[field.key])}
                            onChange={(e) =>
                              commitDraft({
                                ...draft,
                                visualKit: {
                                  ...draft.visualKit,
                                  [field.key]: e.target.value,
                                },
                              })
                            }
                            className="h-5 w-5 shrink-0 cursor-pointer border-0 bg-transparent p-0"
                          />
                          <input
                            type="text"
                            aria-label={fmt(t.brands.vkitHexAria, { label: field.label })}
                            value={draft.visualKit[field.key]}
                            onChange={(e) =>
                              setDraft({
                                ...draft,
                                visualKit: {
                                  ...draft.visualKit,
                                  [field.key]: e.target.value,
                                },
                              })
                            }
                            onBlur={() => commitDraft(draft)}
                            className="w-full min-w-0 bg-transparent font-mono text-xs text-[#111111] focus:outline-none"
                          />
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label
                        htmlFor="vkit-font-style"
                        className="block text-xs font-medium text-[#666666] mb-1"
                      >
                        {t.brands.vkitFontLabel}
                      </label>
                      <select
                        id="vkit-font-style"
                        value={draft.visualKit.fontStyle}
                        onChange={(e) =>
                          commitDraft({
                            ...draft,
                            visualKit: {
                              ...draft.visualKit,
                              fontStyle: e.target.value as FontStyle,
                            },
                          })
                        }
                        className="w-full rounded-lg border border-[#EAEAEA] bg-white px-2.5 py-2 text-xs text-[#111111] focus:border-[#111111] focus:outline-none"
                      >
                        <option value="editorial">{t.brands.vkitFontEditorial}</option>
                        <option value="modern-sans">{t.brands.vkitFontModern}</option>
                        <option value="tech-mono">{t.brands.vkitFontMono}</option>
                      </select>
                    </div>

                    <div>
                      <label
                        htmlFor="vkit-carousel-template"
                        className="block text-xs font-medium text-[#666666] mb-1"
                      >
                        {t.brands.vkitTemplateLabel}
                      </label>
                      <select
                        id="vkit-carousel-template"
                        value={draft.visualKit.carouselTemplate}
                        onChange={(e) =>
                          commitDraft({
                            ...draft,
                            visualKit: {
                              ...draft.visualKit,
                              carouselTemplate: e.target.value as CarouselTemplate,
                            },
                          })
                        }
                        className="w-full rounded-lg border border-[#EAEAEA] bg-white px-2.5 py-2 text-xs text-[#111111] focus:border-[#111111] focus:outline-none"
                      >
                        <option value="minimal-quote">{t.brands.vkitTemplateQuote}</option>
                        <option value="data-card">{t.brands.vkitTemplateData}</option>
                        <option value="step-guide">{t.brands.vkitTemplateStep}</option>
                      </select>
                    </div>
                  </div>
                </div>

                {/* Live Mini Visual Kit Swatch Preview */}
                <div
                  className="rounded-xl border border-[#EAEAEA] p-5 flex flex-col justify-between min-h-[168px]"
                  style={{
                    backgroundColor: draft.visualKit.bgColor,
                    color: draft.visualKit.textColor,
                  }}
                >
                  <div className="flex items-center justify-between font-mono text-[10px] opacity-75">
                    <span className="flex items-center gap-1.5 min-w-0">
                      {draft.visualKit.logoPublicUrl &&
                        (draft.visualKit.logoPlacement?.carousel ?? DEFAULT_LOGO_PLACEMENT.carousel) && (
                          <img
                            src={draft.visualKit.logoPublicUrl}
                            alt={draft.name}
                            className="h-4 max-w-[56px] w-auto object-contain rounded-[3px]"
                          />
                        )}
                      <span className="truncate">{draft.visualKit.carouselTemplate}</span>
                    </span>
                    <span>01 / 05</span>
                  </div>
                  <div
                    className="my-3 rounded-lg p-3"
                    style={{
                      backgroundColor:
                        draft.visualKit.carouselTemplate === 'data-card'
                          ? draft.visualKit.surfaceColor
                          : 'transparent',
                    }}
                  >
                    <div
                      className={`text-base font-semibold leading-snug ${
                        draft.visualKit.fontStyle === 'editorial'
                          ? 'font-serif'
                          : draft.visualKit.fontStyle === 'tech-mono'
                            ? 'font-mono'
                            : 'font-display'
                      }`}
                    >
                      {t.brands.vkitPreviewHeadline}
                    </div>
                    <p className="mt-1 text-xs opacity-75">{t.brands.vkitPreviewBody}</p>
                  </div>
                  <div
                    className="font-mono text-xs font-medium"
                    style={{ color: draft.visualKit.accentColor }}
                  >
                    {draft.name}
                  </div>
                </div>
              </div>

              {/* Optional Brand Logo Upload + Per-Platform Defaults */}
              <div className="rounded-lg border border-[#EAEAEA] bg-[#FAFAFA] p-4 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold text-[#111111]">
                      {t.brands.vkitLogoTitle}
                    </div>
                    <p className="mt-0.5 text-[13px] text-[#666666]">
                      {t.brands.vkitLogoSubtitle}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <input
                      ref={logoInputRef}
                      type="file"
                      accept=".png,.jpg,.jpeg,.webp,.svg,image/png,image/jpeg,image/webp,image/svg+xml"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        if (file) void handleUploadLogo(file);
                      }}
                    />
                    <button
                      type="button"
                      disabled={uploadingLogo}
                      onClick={() => logoInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 rounded-md border border-[#EAEAEA] bg-white px-2.5 py-1.5 text-xs font-medium text-[#111111] hover:border-[#111111] disabled:opacity-50 transition-colors"
                    >
                      {uploadingLogo ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Upload className="h-3.5 w-3.5" />
                      )}
                      <span>
                        {uploadingLogo ? t.brands.vkitLogoUploading : t.brands.vkitLogoUpload}
                      </span>
                    </button>
                    {draft.visualKit.logoPublicUrl && (
                      <button
                        type="button"
                        onClick={handleRemoveLogo}
                        className="inline-flex items-center gap-1 rounded-md border border-[#EAEAEA] bg-white px-2.5 py-1.5 text-xs font-medium text-[#DC2626] hover:border-[#DC2626] transition-colors"
                      >
                        <Trash2 className="h-3 w-3" />
                        <span>{t.brands.vkitLogoRemove}</span>
                      </button>
                    )}
                  </div>
                </div>

                {logoUploadError && (
                  <p role="alert" className="text-xs text-[#DC2626]">
                    {logoUploadError}
                  </p>
                )}

                {draft.visualKit.logoPublicUrl && (
                  <div className="flex flex-wrap items-center justify-between gap-4 border-t border-[#EAEAEA] pt-3">
                    <div className="flex items-center gap-2.5">
                      <div className="flex h-10 w-16 items-center justify-center rounded-md border border-[#EAEAEA] bg-white p-1.5">
                        <img
                          src={draft.visualKit.logoPublicUrl}
                          alt={draft.name}
                          className="max-h-full max-w-full object-contain"
                        />
                      </div>
                      <span className="text-xs text-[#666666]">
                        {t.brands.vkitLogoDefaultsLabel}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {(
                        [
                          { key: 'carousel' as const, label: t.brands.vkitLogoCarousel },
                          { key: 'reels' as const, label: t.brands.vkitLogoReels },
                          { key: 'xCard' as const, label: t.brands.vkitLogoXCard },
                        ] as const
                      ).map((opt) => {
                        const placement = draft.visualKit.logoPlacement ?? DEFAULT_LOGO_PLACEMENT;
                        const active = placement[opt.key];
                        return (
                          <button
                            key={opt.key}
                            type="button"
                            role="checkbox"
                            aria-checked={active}
                            onClick={() => toggleLogoPlacement(opt.key)}
                            className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[13px] font-medium transition-colors ${
                              active
                                ? 'border-[#111111] bg-white text-[#111111]'
                                : 'border-[#EAEAEA] bg-transparent text-[#666666] hover:border-[#CCCCCC]'
                            }`}
                          >
                            <span
                              className={`flex h-3.5 w-3.5 items-center justify-center rounded border ${
                                active
                                  ? 'border-[#111111] bg-[#111111] text-white'
                                  : 'border-[#CCCCCC]'
                              }`}
                            >
                              {active && <Check className="h-2.5 w-2.5" />}
                            </span>
                            <span>{opt.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            </section>

            {/* Social Accounts Placeholder (Optional / Blank by Default) */}
            <section className="p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-display text-sm font-semibold text-[#111111]">
                  {t.brands.socialTitle}
                </h3>
                <span className="text-xs text-[#999999]">{t.brands.socialHelper}</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleLoadAccounts()}
                  className="rounded-md border border-[#EAEAEA] bg-white px-3 py-1.5 text-xs font-medium text-[#111111] hover:bg-[#FAFAFA] transition-colors"
                >
                  {t.publish.loadAccountsButton}
                </button>
                {socialMessage && <span className="text-xs text-[#666666]">{socialMessage}</span>}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="social-x-handle"
                    className="block text-xs font-medium text-[#666666] mb-1"
                  >
                    {t.brands.xHandleLabel}
                  </label>
                  <input
                    id="social-x-handle"
                    type="text"
                    placeholder="@handle"
                    value={draft.socialAccounts.xHandle}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        socialAccounts: { ...draft.socialAccounts, xHandle: e.target.value },
                      })
                    }
                    onBlur={() => commitDraft(draft)}
                    className="w-full rounded-lg border border-[#EAEAEA] bg-[#FAFAFA] px-3 py-2 font-mono text-xs text-[#111111] placeholder:text-[#999999] focus:border-[#111111] focus:bg-white focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="social-ig-handle"
                    className="block text-xs font-medium text-[#666666] mb-1"
                  >
                    {t.brands.igHandleLabel}
                  </label>
                  <input
                    id="social-ig-handle"
                    type="text"
                    placeholder="@handle"
                    value={draft.socialAccounts.instagramHandle}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        socialAccounts: {
                          ...draft.socialAccounts,
                          instagramHandle: e.target.value,
                        },
                      })
                    }
                    onBlur={() => commitDraft(draft)}
                    className="w-full rounded-lg border border-[#EAEAEA] bg-[#FAFAFA] px-3 py-2 font-mono text-xs text-[#111111] placeholder:text-[#999999] focus:border-[#111111] focus:bg-white focus:outline-none"
                  />
                </div>

                {renderAccountField('zernioXAccountId', 'social-zernio-x', t.brands.zernioXLabel, ['twitter', 'x'])}
                {renderAccountField('zernioIgAccountId', 'social-zernio-ig', t.brands.zernioIgLabel, ['instagram'])}
              </div>
            </section>
          </div>
        )}
      </div>
    </div>
  );
}

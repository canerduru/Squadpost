import { AlertCircle, Check, Loader2, RefreshCw, Sparkles } from 'lucide-react';
import { useState } from 'react';
import { useLanguage } from '../i18n/LanguageContext';
import {
  approveVisualWorld,
  completeWorldPlates,
  draftVisualWorld,
  regenerateWorldSamples,
} from '../services/geminiService';
import type { BrandProfile, VisualFamily, VisualWorld, WorldPeopleRule } from '../types/content';
import { estimateImageBatchUsd } from '../utils/studioHelpers';
import { PaidTag } from './CostTag';

interface VisualWorldPanelProps {
  brand: BrandProfile;
  onCommit: (brand: BrandProfile) => void;
}

type WorldAction = 'draft' | 'samples' | 'approve' | 'complete';

const PLATE_TARGET = 8;

const TEXT_FIELDS = ['motif', 'materials', 'lighting', 'palette'] as const;

export default function VisualWorldPanel({ brand, onCommit }: VisualWorldPanelProps) {
  const { t, fmt } = useLanguage();
  const [busy, setBusy] = useState<WorldAction | null>(null);
  const [error, setError] = useState<string | null>(null);
  const world = brand.visualWorld;
  const missingPlates = Math.max(0, PLATE_TARGET - (world?.library.filter((a) => a.kind === 'plate').length ?? 0));

  const run = async (action: WorldAction, request: (brandId: string) => Promise<{ brand: BrandProfile }>) => {
    setBusy(action);
    setError(null);
    try {
      const result = await request(brand.id);
      onCommit(result.brand);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  };

  const updateWorld = (patch: Partial<VisualWorld>) => {
    if (!world) return;
    onCommit({ ...brand, visualWorld: { ...world, ...patch, status: 'draft' } });
  };

  const familyLabels: Record<VisualFamily, string> = {
    'cinematic-3d': t.brands.worldFamilyCinematic,
    'tactile-craft': t.brands.worldFamilyCraft,
    'editorial-photo': t.brands.worldFamilyPhoto,
    typographic: t.brands.worldFamilyType,
  };
  const peopleLabels: Record<WorldPeopleRule, string> = {
    none: t.brands.worldPeopleNone,
    'no-faces': t.brands.worldPeopleNoFaces,
    allowed: t.brands.worldPeopleAllowed,
  };
  const fieldLabels: Record<(typeof TEXT_FIELDS)[number], string> = {
    motif: t.brands.worldMotifLabel,
    materials: t.brands.worldMaterialsLabel,
    lighting: t.brands.worldLightingLabel,
    palette: t.brands.worldPaletteLabel,
  };

  const usesImages = world && world.family !== 'typographic';
  const samples = world?.library.filter((asset) => asset.kind === 'sample') ?? [];
  const hasPlates = world?.library.some((asset) => asset.kind === 'plate') ?? false;
  const needsSamples = Boolean(usesImages) && samples.length === 0;
  const segmentClass = (active: boolean) =>
    `rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
      active ? 'bg-white text-[#111111] shadow-xs' : 'text-[#666666] hover:text-[#111111]'
    }`;

  return (
    <section className="p-6 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h3 className="font-display text-sm font-semibold text-[#111111]">{t.brands.worldTitle}</h3>
          <p className="text-xs text-[#666666]">{t.brands.worldIntro}</p>
          <p className="text-xs text-[#999999]">{t.brands.worldCostHint}</p>
        </div>
        <button
          type="button"
          disabled={busy !== null}
          onClick={() => run('draft', draftVisualWorld)}
          className="inline-flex items-center gap-1.5 rounded-md border border-[#EAEAEA] bg-[#FAFAFA] px-2.5 py-1.5 text-xs font-medium text-[#111111] hover:border-[#111111] disabled:cursor-not-allowed disabled:opacity-50"
        >
          {busy === 'draft' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
          <span>
            {busy === 'draft' ? t.brands.worldCreating : world ? t.brands.worldRecreate : t.brands.worldCreate}
          </span>
          <PaidTag />
        </button>
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs text-[#DC2626]">
          <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {world && (
        <div className="space-y-4">
          <div>
            <span className="block text-xs font-medium text-[#666666] mb-1">{t.brands.worldFamilyLabel}</span>
            <div className="inline-flex flex-wrap rounded-lg bg-[#F4F4F5] p-1">
              {(Object.keys(familyLabels) as VisualFamily[]).map((family) => (
                <button
                  key={family}
                  type="button"
                  aria-pressed={world.family === family}
                  disabled={busy !== null}
                  onClick={() => world.family !== family && updateWorld({ family })}
                  className={segmentClass(world.family === family)}
                >
                  {familyLabels[family]}
                </button>
              ))}
            </div>
          </div>

          {usesImages && (
            <>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {TEXT_FIELDS.map((field) => (
                  <div key={field}>
                    <label
                      htmlFor={`world-${field}`}
                      className="block text-xs font-medium text-[#666666] mb-1"
                    >
                      {fieldLabels[field]}
                    </label>
                    <input
                      key={world[field]}
                      id={`world-${field}`}
                      type="text"
                      defaultValue={world[field]}
                      disabled={busy !== null}
                      onBlur={(e) => {
                        const value = e.target.value.trim();
                        if (value !== world[field]) updateWorld({ [field]: value });
                      }}
                      className="w-full rounded-lg border border-[#EAEAEA] bg-white px-3 py-2 text-sm text-[#111111] focus:border-[#111111] focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
                    />
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-6">
                <div>
                  <span className="block text-xs font-medium text-[#666666] mb-1">{t.brands.worldPeopleLabel}</span>
                  <div className="inline-flex rounded-lg bg-[#F4F4F5] p-1">
                    {(Object.keys(peopleLabels) as WorldPeopleRule[]).map((rule) => (
                      <button
                        key={rule}
                        type="button"
                        aria-pressed={world.peopleRule === rule}
                        disabled={busy !== null}
                        onClick={() => world.peopleRule !== rule && updateWorld({ peopleRule: rule })}
                        className={segmentClass(world.peopleRule === rule)}
                      >
                        {peopleLabels[rule]}
                      </button>
                    ))}
                  </div>
                </div>
                <label className="flex items-center gap-2 pt-4 text-xs font-medium text-[#111111]">
                  <input
                    type="checkbox"
                    checked={world.allowScreens}
                    disabled={busy !== null}
                    onChange={(e) => updateWorld({ allowScreens: e.target.checked })}
                    className="h-4 w-4 accent-[#2563EB]"
                  />
                  {t.brands.worldScreensLabel}
                </label>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-xs font-medium text-[#666666]">{t.brands.worldSamplesTitle}</span>
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={() => run('samples', regenerateWorldSamples)}
                    className="inline-flex items-center gap-1.5 rounded-md border border-[#EAEAEA] bg-[#FAFAFA] px-2.5 py-1.5 text-xs font-medium text-[#111111] hover:border-[#111111] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {busy === 'samples' ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <RefreshCw className="h-3.5 w-3.5" />
                    )}
                    <span>{t.brands.worldRegenSamples}</span>
                    <PaidTag />
                  </button>
                </div>
                {samples.length > 0 && (
                  <div className="grid grid-cols-3 gap-2">
                    {samples.map((asset) => (
                      <img
                        key={asset.id}
                        src={asset.mediaPublicUrl}
                        alt={asset.description}
                        className="aspect-[3/4] w-full rounded-lg border border-[#EAEAEA] object-cover"
                      />
                    ))}
                  </div>
                )}
              </div>
            </>
          )}

          {world.status === 'approved' ? (
            <div className="space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-medium text-[#16A34A]">
                <Check className="h-3.5 w-3.5" />
                <span>{fmt(t.brands.worldApproved, { count: world.library.length })}</span>
              </div>
              {world.family !== 'typographic' && missingPlates > 0 && (
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() => run('complete', completeWorldPlates)}
                  className="inline-flex items-center gap-1.5 rounded-md border border-[#EAEAEA] bg-white px-3 py-1.5 text-xs font-medium text-[#111111] hover:border-[#111111] disabled:opacity-50"
                >
                  {busy === 'complete' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
                  <span>
                    {busy === 'complete'
                      ? t.brands.worldCompleting
                      : fmt(t.brands.worldCompletePlates, { count: missingPlates })}
                  </span>
                  <PaidTag usd={estimateImageBatchUsd(missingPlates)} />
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-2">
              {(hasPlates || needsSamples) && (
                <div className="rounded-lg border border-[#FDE68A] bg-[#FFFBEB] px-3 py-2 text-xs text-[#92400E]">
                  {needsSamples ? t.brands.worldNeedSamplesHint : t.brands.worldEditedHint}
                </div>
              )}
              <button
                type="button"
                disabled={busy !== null || needsSamples}
                onClick={() => run('approve', approveVisualWorld)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#111111] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#333333] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {busy === 'approve' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                <span>{busy === 'approve' ? t.brands.worldApproving : t.brands.worldApprove}</span>
                <PaidTag />
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

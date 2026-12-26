import { Check, Copy, Film, FolderOpen, Loader2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useLanguage } from '../i18n/LanguageContext';
import { exportBlender, uploadEpisodeVideo } from '../services/episodeAdapter';
import { renderAdapter, type ReelsRenderResult } from '../services/renderAdapter';
import type { BrandProfile, ContentPack, FlowClip, ReelsBlueprint, Shot, ShotPlan } from '../types/content';
import { planToReels, validateShotPlan, type PlanIssue } from '../utils/episodeRules';
import {
  buildClipPrompt,
  buildReferencePrompt,
  buildScenePrompt,
  castBySlot,
  draftCredits,
  episodeCredits,
  lintClip,
  lintScene,
} from '../utils/flowClips';

interface ProductionPanelProps {
  pack: ContentPack;
  brand: BrandProfile;
  onUpdatePack: (pack: ContentPack) => void;
  onPatchPack: (packId: string, patch: (latest: ContentPack) => ContentPack) => void;
  onFlushPackSave: (packId: string) => Promise<void>;
}

const fieldClass =
  'w-full rounded-md border border-[#EAEAEA] bg-white px-2 py-1 text-xs text-[#111111] focus:border-[#111111] focus:outline-none';
const buttonClass =
  'inline-flex items-center gap-1.5 rounded-md border border-[#EAEAEA] bg-white px-2.5 py-1 text-xs font-medium text-[#111111] transition-colors hover:border-[#111111] disabled:opacity-50 whitespace-nowrap';
const chipClass =
  'rounded-md border border-[#FDE68A] bg-[#FFFBEB] px-2 py-0.5 text-xs text-[#B45309]';
const monoBoxClass =
  'w-full rounded-md border border-[#EAEAEA] bg-[#FAFAFA] p-2.5 font-mono text-xs leading-relaxed text-[#111111]';

function BlurField({
  value,
  label,
  onCommit,
  multiline = false,
}: {
  value: string;
  label: string;
  onCommit: (next: string) => void;
  multiline?: boolean;
}) {
  const props = {
    'aria-label': label,
    defaultValue: value,
    className: fieldClass,
    onBlur: (e: { target: { value: string } }) => {
      if (e.target.value !== value) onCommit(e.target.value);
    },
  };
  return multiline ? (
    <textarea key={value} rows={2} ref={growToFit} onInput={(e) => growToFit(e.currentTarget)} {...props} />
  ) : (
    <input key={value} type="text" {...props} />
  );
}

// ponytail: height follows the text on mount and typing, not on window resize; the field stays drag-resizable.
function growToFit(el: HTMLTextAreaElement | null) {
  if (!el || el.scrollHeight === 0) return;
  el.style.height = 'auto';
  el.style.height = `${el.scrollHeight + 2}px`;
}

function Labeled({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <div className="text-xs text-[#666666]">{label}</div>
      {children}
    </div>
  );
}

function CopyButton({ text, warn }: { text: string; warn: boolean }) {
  const { t } = useLanguage();
  const [armed, setArmed] = useState(false);
  const [state, setState] = useState<'copied' | 'failed' | null>(null);

  const handleClick = async () => {
    if (warn && !armed) {
      setArmed(true);
      return;
    }
    setArmed(false);
    try {
      await navigator.clipboard.writeText(text);
      setState('copied');
    } catch {
      setState('failed');
    }
    setTimeout(() => setState(null), 1500);
  };

  const label = state === 'copied' ? t.common.copied : state === 'failed' ? t.common.copyFailed : armed ? t.production.copyAnyway : t.production.copy;

  return (
    <button
      type="button"
      onClick={() => void handleClick()}
      onBlur={() => setArmed(false)}
      className={buttonClass}
    >
      {state === 'copied' ? <Check className="h-3 w-3 text-[#15803D]" /> : <Copy className="h-3 w-3 text-[#666666]" />}
      <span aria-live="polite">{label}</span>
    </button>
  );
}

function SectionTitle({ children }: { children: React.ReactNode }) {
  return <h4 className="text-xs font-semibold uppercase tracking-wide text-[#666666]">{children}</h4>;
}

export function ProductionPanel({ pack, brand, onUpdatePack, onPatchPack, onFlushPackSave }: ProductionPanelProps) {
  const { t, fmt } = useLanguage();
  const production = pack.production;
  const [exporting, setExporting] = useState(false);
  const [exportedDir, setExportedDir] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [video, setVideo] = useState<ReelsRenderResult | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let mounted = true;
    renderAdapter
      .getPackRenderArtifacts(pack.id)
      .then((artifacts) => {
        if (mounted && artifacts.reels) setVideo(artifacts.reels);
      })
      .catch(() => {
        // no artifact yet
      });
    return () => {
      mounted = false;
    };
  }, [pack.id]);

  const plan = production?.plan;
  const needsVoice = production?.needsVoice ?? false;
  const hasOldClips = production?.clips.some((c) => c.shotNumbers.length > 1) ?? false;
  const issues = useMemo(
    () => (plan ? validateShotPlan(plan, needsVoice).filter((code) => !(hasOldClips && code === 'shot_length')) : []),
    [plan, needsVoice, hasOldClips],
  );
  const cast = useMemo(() => (plan ? castBySlot(plan, brand.cast) : {}), [plan, brand.cast]);

  if (!production || !plan) return null;

  const usedCastIds = new Set(plan.characters.map((c) => c.castId));
  const nameOf = (slot: string) => `@${cast[slot]?.name || slot}`;

  // Shot times are not editable, so clips stay as they are. Only the plan's text reaches the Reels scenes.
  const mergeReels = (old: ReelsBlueprint | undefined, nextPlan: ShotPlan): ReelsBlueprint => {
    const fresh = planToReels(nextPlan, old?.caption ?? '');
    if (!old) return fresh;
    return {
      ...old,
      targetDurationSec: fresh.targetDurationSec,
      scenes: fresh.scenes.map((scene) => {
        const previous = old.scenes.find((s) => s.id === scene.id);
        return previous
          ? {
              ...previous,
              sceneNumber: scene.sceneNumber,
              startSec: scene.startSec,
              endSec: scene.endSec,
              onScreenText: scene.onScreenText,
              voiceover: scene.voiceover,
            }
          : scene;
      }),
    };
  };

  const editShot = (n: number, patch: Partial<Shot>) => {
    const nextPlan = { ...plan, shots: plan.shots.map((s) => (s.n === n ? { ...s, ...patch } : s)) };
    onUpdatePack({
      ...pack,
      production: { ...production, plan: nextPlan },
      reels: mergeReels(pack.reels, nextPlan),
    });
  };

  const mapCast = (index: number, castId: string) =>
    onUpdatePack({
      ...pack,
      production: {
        ...production,
        plan: {
          ...plan,
          characters: plan.characters.map((c, i) => {
            if (i !== index) return c;
            const { castId: _old, ...rest } = c;
            return castId ? { ...rest, castId } : rest;
          }),
        },
      },
    });

  const toggleProduced = (clip: FlowClip) => {
    const clips = production.clips.map((c) => {
      if (c.n !== clip.n) return c;
      if (c.producedAt) {
        const { producedAt: _removed, ...rest } = c;
        return rest;
      }
      return { ...c, producedAt: new Date().toISOString() };
    });
    onUpdatePack({ ...pack, production: { ...production, clips } });
  };

  const handleExport = async () => {
    setExporting(true);
    setMessage(null);
    try {
      await onFlushPackSave(pack.id);
      const { relativeDir, exportedAt } = await exportBlender(pack.id);
      setExportedDir(relativeDir);
      onPatchPack(pack.id, (latest) =>
        latest.production ? { ...latest, production: { ...latest.production, exportedAt } } : latest,
      );
    } catch (err) {
      if (err instanceof Error && err.message === 'save_failed') {
        setMessage(t.production.saveFailed);
        return;
      }
      const code = (err as { code?: string }).code;
      const errors = t.production.requestError as Record<string, string>;
      setMessage((code && errors[code]) || t.production.exportError);
    } finally {
      setExporting(false);
    }
  };

  const handleUpload = async (file: File) => {
    setUploading(true);
    setMessage(null);
    try {
      await onFlushPackSave(pack.id);
      setVideo(await uploadEpisodeVideo(pack.id, file));
    } catch (err) {
      if (err instanceof Error && err.message === 'save_failed') {
        setMessage(t.production.saveFailed);
        return;
      }
      const code = (err as { code?: string }).code;
      const errors = t.production.requestError as Record<string, string>;
      setMessage((code && errors[code]) || t.production.uploadErrorFallback);
    } finally {
      setUploading(false);
      if (fileInput.current) fileInput.current.value = '';
    }
  };

  const clipsCredits = episodeCredits(production.clips);
  const draft = draftCredits(production.clips);
  const missingReferences = plan.characters.filter((c) => !(cast[c.slot]?.references.length ?? 0));
  const hasDialogue = plan.shots.some((s) => s.dialogue.length > 0);
  const modelLabel = (clip: FlowClip) =>
    clip.model === 'omni-1.2' ? t.production.modelOmni : t.production.modelLite;
  const issueText = (code: PlanIssue) => (t.production.planIssue as Record<string, string>)[code] ?? code;
  const clipIssueText = (code: string) => (t.production.clipIssue as Record<string, string>)[code] ?? code;
  const scenePrompt = buildScenePrompt(plan, cast);
  const sceneIssues = lintScene(plan, cast);

  return (
    <section data-testid="production-panel" className="space-y-6 rounded-xl border border-[#EAEAEA] bg-white p-5">
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <SectionTitle>{t.production.planTitle}</SectionTitle>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#666666]">
            <span>{fmt(t.production.durationValue, { sec: plan.durationSec })}</span>
            <span>{fmt(t.production.turnsValue, { n: plan.turns })}</span>
            <span>{plan.ending === 'cliffhanger' ? t.production.endingCliffhanger : t.production.endingPayoff}</span>
            {plan.episode && <span>{`${plan.episode.series} · ${plan.episode.n}`}</span>}
            {production.path === 'flow' && (
              <>
                <span>{fmt(t.production.creditsEstimate, { n: clipsCredits })}</span>
                {draft > 0 && <span>{fmt(t.production.draftFirst, { n: draft })}</span>}
              </>
            )}
          </div>
        </div>

        {issues.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {issues.map((code) => (
              <span key={code} className={chipClass}>
                {issueText(code)}
              </span>
            ))}
          </div>
        )}

        {!hasDialogue && <p className="text-xs text-[#666666]">{t.production.silentNote}</p>}

        <ol className="@container space-y-2">
          {plan.shots.map((shot) => (
            <li key={shot.n} className="space-y-2 rounded-lg border border-[#EAEAEA] bg-[#FAFAFA] p-3">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                <span className="font-mono text-[#666666]">
                  {fmt(t.production.durationValue, { sec: `${shot.startSec}–${shot.endSec}` })}
                </span>
                <span className="font-mono text-[#111111]">{shot.characterSlots.map(nameOf).join(', ')}</span>
              </div>
              <div className="grid gap-2 @2xl:grid-cols-2">
                <Labeled label={t.production.colCamera}>
                  <BlurField value={shot.camera} label={`${t.production.colCamera} ${shot.n}`} onCommit={(camera) => editShot(shot.n, { camera })} multiline />
                </Labeled>
                <Labeled label={t.production.colAction}>
                  <BlurField value={shot.action} label={`${t.production.colAction} ${shot.n}`} onCommit={(action) => editShot(shot.n, { action })} multiline />
                </Labeled>
              </div>
              {shot.dialogue.length > 0 && (
                <Labeled label={t.production.colDialogue}>
                  <div className="space-y-1">
                    {shot.dialogue.map((d, i) => (
                      <div key={i} className="flex items-center gap-1.5">
                        <span className="shrink-0 font-mono text-xs text-[#666666]">{nameOf(d.slot)}:</span>
                        <BlurField
                          value={d.line}
                          label={`${t.production.colDialogue} ${shot.n}.${i + 1}`}
                          onCommit={(line) =>
                            editShot(shot.n, {
                              dialogue: shot.dialogue.map((x, j) => (j === i ? { ...x, line } : x)),
                            })
                          }
                        />
                      </div>
                    ))}
                  </div>
                </Labeled>
              )}
              <Labeled label={t.production.colText}>
                <BlurField
                  value={shot.onScreenText}
                  label={`${t.production.colText} ${shot.n}`}
                  onCommit={(onScreenText) => editShot(shot.n, { onScreenText })}
                />
              </Labeled>
            </li>
          ))}
        </ol>

        <div className="space-y-1.5">
          <SectionTitle>{t.production.castMapTitle}</SectionTitle>
          <div className="flex flex-wrap gap-3">
            {plan.characters.map((character, index) => (
              <label key={character.slot} className="flex items-center gap-1.5 text-xs text-[#111111]">
                <span className="font-mono text-xs text-[#666666]">{character.slot}</span>
                <select
                  value={(brand.cast ?? []).some((m) => m.id === character.castId) ? character.castId : ''}
                  onChange={(e) => mapCast(index, e.target.value)}
                  className={`${fieldClass} w-auto`}
                >
                  <option value="">{t.production.castNew}</option>
                  {(brand.cast ?? []).map((member) => (
                    <option
                      key={member.id}
                      value={member.id}
                      disabled={member.id !== character.castId && usedCastIds.has(member.id)}
                    >
                      @{member.name}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
        </div>
      </div>

      {production.path === 'flow' && (
        <div className="space-y-4">
          {needsVoice && plan.language === 'TR' && hasDialogue && (
            <div className="rounded-lg border border-[#FDE68A] bg-[#FFFBEB] px-3.5 py-2.5 text-xs text-[#B45309]">
              {t.production.trSpeechWarning}
            </div>
          )}

          {missingReferences.length > 0 && (
            <div className="space-y-2">
              <SectionTitle>{t.production.referencesTitle}</SectionTitle>
              {missingReferences.map((character) => {
                const prompt = buildReferencePrompt(character.description, brand.storyPersona?.storyWorld ?? '');
                return (
                  <div key={character.slot} className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs text-[#666666]">{character.slot}</span>
                      <CopyButton text={prompt} warn={false} />
                    </div>
                    <textarea readOnly rows={5} value={prompt} aria-label={`${t.production.referencesTitle}: ${character.slot}`} className={monoBoxClass} />
                  </div>
                );
              })}
              <p className="text-xs text-[#666666]">{t.production.referenceHint}</p>
            </div>
          )}

          <div className="space-y-2 rounded-lg border border-[#EAEAEA] p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-medium text-[#111111]">{t.production.sceneTitle}</span>
                <span className="rounded-md bg-[#111111] px-1.5 py-0.5 font-mono text-xs text-white">
                  {t.production.sceneModel}
                </span>
              </div>
              <CopyButton text={scenePrompt} warn={sceneIssues.length > 0} />
            </div>
            {sceneIssues.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {sceneIssues.map((code) => (
                  <span key={code} className={chipClass}>
                    {clipIssueText(code)}
                  </span>
                ))}
              </div>
            )}
            <textarea readOnly rows={6} value={scenePrompt} aria-label={t.production.sceneTitle} className={monoBoxClass} />
            <p className="text-xs text-[#666666]">{t.production.sceneHint}</p>
          </div>

          <div className="space-y-3">
            <SectionTitle>{t.production.clipsTitle}</SectionTitle>
            {production.clips.map((clip) => {
              const prompt = buildClipPrompt(clip, plan, cast);
              const clipIssues = lintClip(clip, plan, cast);
              return (
                <div key={clip.n} className="space-y-2 rounded-lg border border-[#EAEAEA] p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-medium text-[#111111]">{fmt(t.production.clipLabel, { n: clip.n })}</span>
                      <span className="rounded-md bg-[#111111] px-1.5 py-0.5 font-mono text-xs text-white">
                        {modelLabel(clip)}
                      </span>
                      <span className="font-mono text-xs text-[#666666]">
                        {fmt(t.production.clipSeconds, { sec: clip.endSec - clip.startSec })} ·{' '}
                        {fmt(t.production.clipCredits, { n: clip.credits })}
                      </span>
                    </div>
                    <div className="flex items-center gap-3">
                      <label className="flex items-center gap-1.5 text-xs text-[#111111]">
                        <input
                          type="checkbox"
                          checked={Boolean(clip.producedAt)}
                          onChange={() => toggleProduced(clip)}
                        />
                        {t.production.produced}
                      </label>
                      <CopyButton text={prompt} warn={clipIssues.length > 0} />
                    </div>
                  </div>
                  {clipIssues.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {clipIssues.map((code) => (
                        <span key={code} className={chipClass}>
                          {clipIssueText(code)}
                        </span>
                      ))}
                    </div>
                  )}
                  <textarea readOnly rows={6} value={prompt} aria-label={fmt(t.production.clipLabel, { n: clip.n })} className={monoBoxClass} />
                </div>
              );
            })}
          </div>
        </div>
      )}

      {production.path === 'blender' && (
        <div className="space-y-2">
          <SectionTitle>{t.production.blenderTitle}</SectionTitle>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => void handleExport()} disabled={exporting} className={buttonClass}>
              {exporting ? <Loader2 className="h-3 w-3 animate-spin" /> : <Film className="h-3 w-3 text-[#666666]" />}
              <span>{exporting ? t.production.exporting : t.production.exportBlender}</span>
            </button>
            {exportedDir && (
              <>
                <span className="font-mono text-xs text-[#15803D]">
                  {fmt(t.production.exportedTo, { dir: exportedDir })}
                </span>
                <button
                  type="button"
                  onClick={() => void renderAdapter.openRenderFolder(exportedDir)}
                  className={buttonClass}
                >
                  <FolderOpen className="h-3 w-3 text-[#666666]" />
                  <span>{t.production.openFolder}</span>
                </button>
              </>
            )}
          </div>
        </div>
      )}

      <div className="space-y-2">
        <SectionTitle>{t.production.videoTitle}</SectionTitle>
        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileInput}
            type="file"
            aria-label={t.production.uploadVideo}
            accept="video/mp4"
            disabled={uploading}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void handleUpload(file);
            }}
            className="text-xs text-[#111111] file:mr-2 file:rounded-md file:border file:border-[#232C3F] file:bg-[#181F2E] file:text-[#F1F5F9] file:cursor-pointer hover:file:border-[#3B82F6] file:px-2.5 file:py-1 file:text-xs"
          />
          {uploading && (
            <span className="inline-flex items-center gap-1.5 text-xs text-[#666666]">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              {t.production.uploading}
            </span>
          )}
        </div>
        {message && (
          <div role="alert" className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3.5 py-2.5 text-xs text-[#B91C1C]">
            {message}
          </div>
        )}
        {video && (
          <video
            controls
            src={`${video.publicUrl}?t=${encodeURIComponent(video.renderedAt)}`}
            className="max-h-[420px] rounded-lg border border-[#EAEAEA] bg-black"
          />
        )}
      </div>
    </section>
  );
}

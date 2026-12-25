import { Loader2, Plus, Sparkles, Trash2, Upload, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useLanguage } from '../i18n/LanguageContext';
import { describeLook } from '../services/episodeAdapter';
import { renderAdapter } from '../services/renderAdapter';
import type { CastMember, CastReferenceView } from '../types/content';
import { flowSafeName } from '../utils/castMigration';
import { PaidTag } from './CostTag';

const MAX_CAST = 4;
const MAX_REFERENCES = 4;
const MAX_NAME_LENGTH = 32;
const VIEWS: CastReferenceView[] = ['front', 'side', 'full', 'expression', 'other'];

const inputClass = (size: 'md' | 'sm' = 'md') =>
  `w-full rounded-lg border border-[#EAEAEA] text-[#111111] focus:border-[#111111] focus:outline-none ${
    size === 'md' ? 'bg-white px-3 py-2 text-sm' : 'rounded-md bg-[#FAFAFA] px-1.5 py-1 text-xs'
  }`;

export type CastUpdate = (cast: CastMember[]) => CastMember[];

interface CastEditorProps {
  brandId: string;
  cast: CastMember[];
  onChange: (update: CastUpdate) => void;
  onCommit: (update: CastUpdate) => void | Promise<void>;
}

const patchMember =
  (id: string, patch: (member: CastMember) => Partial<CastMember>): CastUpdate =>
  (cast) =>
    cast.map((member) => (member.id === id ? { ...member, ...patch(member) } : member));

const withUniqueName =
  (id: string): CastUpdate =>
  (cast) => {
    const index = cast.findIndex((member) => member.id === id);
    if (index < 0) return cast;
    const base = flowSafeName(cast[index].name) || `Character_${index + 1}`;
    const taken = new Set(cast.filter((member) => member.id !== id).map((member) => member.name.toLowerCase()));
    let name = base;
    for (let n = 2; taken.has(name.toLowerCase()); n++) {
      const suffix = `_${n}`;
      name = `${base.slice(0, MAX_NAME_LENGTH - suffix.length)}${suffix}`;
    }
    return patchMember(id, () => ({ name }))(cast);
  };

export function CastEditor({ brandId, cast, onChange, onCommit }: CastEditorProps) {
  const { t } = useLanguage();
  const [uploadingId, setUploadingId] = useState<string | null>(null);
  const [uploadErrorId, setUploadErrorId] = useState<string | null>(null);
  const [describingId, setDescribingId] = useState<string | null>(null);
  const [describeError, setDescribeError] = useState<{ id: string; text: string } | null>(null);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const addMember = () => {
    const id = `cast-${crypto.randomUUID()}`;
    onCommit((current) =>
      withUniqueName(id)([
        ...current,
        { id, name: '', role: '', personality: '', look: '', voice: '', references: [] },
      ]),
    );
  };

  const uploadReference = async (member: CastMember, file: File) => {
    setUploadErrorId(null);
    if (!file.type.startsWith('image/')) {
      setUploadErrorId(member.id);
      return;
    }
    setUploadingId(member.id);
    try {
      const uploaded = await renderAdapter.uploadSceneMedia(file);
      if (!mounted.current) return;
      onCommit(
        patchMember(member.id, (latest) =>
          latest.references.length >= MAX_REFERENCES
            ? {}
            : {
                references: [
                  ...latest.references,
                  {
                    path: uploaded.mediaPath,
                    publicUrl: uploaded.mediaPublicUrl,
                    view: latest.references.length === 0 ? 'front' : 'other',
                  },
                ],
              },
        ),
      );
    } catch {
      if (mounted.current) setUploadErrorId(member.id);
    } finally {
      if (mounted.current) setUploadingId(null);
    }
  };

  const describeFromReferences = async (member: CastMember) => {
    if (member.look.trim() && !window.confirm(t.brands.castDescribeLookConfirm)) return;
    setDescribeError(null);
    setDescribingId(member.id);
    try {
      // The server reads the character from the saved brand, so save the draft first.
      await onCommit((current) => current);
      const look = await describeLook(brandId, member.id);
      if (mounted.current) onCommit((current) => patchMember(member.id, () => ({ look }))(current));
    } catch (err) {
      const code = (err as { code?: string }).code;
      const errors = t.brands.castDescribeLookErrors as Record<string, string>;
      if (mounted.current) setDescribeError({ id: member.id, text: (code && errors[code]) || t.brands.castDescribeLookError });
    } finally {
      if (mounted.current) setDescribingId(null);
    }
  };

  const textField = (member: CastMember, field: 'role' | 'voice', label: string) => (
    <div>
      <label htmlFor={`${member.id}-${field}`} className="block text-xs font-medium text-[#666666] mb-1">
        {label}
      </label>
      <input
        id={`${member.id}-${field}`}
        type="text"
        value={member[field]}
        onChange={(e) => {
          const value = e.target.value;
          onChange(patchMember(member.id, () => ({ [field]: value })));
        }}
        onBlur={() => onCommit((current) => current)}
        className={inputClass()}
      />
    </div>
  );

  const set = (member: CastMember, field: 'personality' | 'look', value: string) =>
    onChange(patchMember(member.id, () => ({ [field]: value })));

  return (
    <div className="space-y-3">
      <div>
        <div className="font-display text-sm font-semibold text-[#111111]">{t.brands.castTitle}</div>
        <p className="text-xs text-[#666666]">{t.brands.castHint}</p>
      </div>

      {cast.map((member, memberIndex) => (
        <div key={member.id} className="rounded-xl border border-[#EAEAEA] bg-white p-4 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor={`${member.id}-name`} className="block text-xs font-medium text-[#666666] mb-1">
                {t.brands.castNameLabel}
              </label>
              <div className="flex items-center rounded-lg border border-[#EAEAEA] bg-white focus-within:border-[#111111]">
                <span className="pl-3 font-mono text-sm text-[#666666]" aria-hidden="true">
                  @
                </span>
                <input
                  id={`${member.id}-name`}
                  type="text"
                  value={member.name}
                  onChange={(e) => {
                    const value = e.target.value;
                    onChange(patchMember(member.id, () => ({ name: value })));
                  }}
                  onBlur={() => onCommit(withUniqueName(member.id))}
                  className="w-full rounded-lg bg-transparent px-1.5 py-2 font-mono text-sm text-[#111111] focus:outline-none"
                />
              </div>
            </div>
            {textField(member, 'role', t.brands.characterRoleLabel)}
          </div>

          <div>
            <label htmlFor={`${member.id}-personality`} className="block text-xs font-medium text-[#666666] mb-1">
              {t.brands.castPersonalityLabel}
            </label>
            <textarea
              id={`${member.id}-personality`}
              rows={2}
              value={member.personality}
              onChange={(e) => set(member, 'personality', e.target.value)}
              onBlur={() => onCommit((current) => current)}
              className={inputClass()}
            />
          </div>

          <div>
            <label htmlFor={`${member.id}-look`} className="block text-xs font-medium text-[#666666] mb-1">
              {t.brands.castLookLabel}
            </label>
            <textarea
              id={`${member.id}-look`}
              rows={3}
              value={member.look}
              onChange={(e) => set(member, 'look', e.target.value)}
              onBlur={() => onCommit((current) => current)}
              className={`${inputClass()} font-mono text-xs`}
            />
            <p className="mt-1 text-xs text-[#666666]">{t.brands.castLookHint}</p>
            <button
              type="button"
              onClick={() => void describeFromReferences(member)}
              disabled={member.references.length === 0 || describingId !== null}
              className="mt-1.5 inline-flex items-center gap-1.5 rounded-lg border border-[#EAEAEA] bg-[#FAFAFA] px-3 py-1.5 text-xs font-medium text-[#111111] hover:border-[#111111] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {describingId === member.id ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" />
              )}
              <span>{t.brands.castDescribeLook}</span>
              <PaidTag />
            </button>
            {describeError?.id === member.id && (
              <p role="alert" className="mt-1.5 text-xs text-[#B91C1C]">
                {describeError.text}
              </p>
            )}
          </div>

          {textField(member, 'voice', t.brands.castVoiceLabel)}

          <div>
            <div className="block text-xs font-medium text-[#666666] mb-1.5">{t.brands.castRefsLabel}</div>
            <div className="flex flex-wrap items-start gap-3">
              {member.references.map((ref, index) => {
                const position = `${member.name} ${index + 1}`;
                return (
                  <div key={ref.path} className="w-24 space-y-1">
                    <div className="relative">
                      <img
                        src={ref.publicUrl}
                        alt={`@${member.name} – ${t.brands.castRefView[ref.view]}`}
                        className="h-24 w-24 rounded-lg border border-[#EAEAEA] object-cover"
                      />
                      <button
                        type="button"
                        aria-label={`${t.brands.castRefRemove}: ${position}`}
                        title={t.brands.castRefRemove}
                        onClick={() => {
                          setUploadErrorId(null);
                          onCommit(
                            patchMember(member.id, (latest) => ({
                              references: latest.references.filter((r) => r.path !== ref.path),
                            })),
                          );
                        }}
                        className="absolute -right-1.5 -top-1.5 rounded-full border border-[#EAEAEA] bg-white p-0.5 text-[#666666] hover:text-[#111111]"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                    <select
                      aria-label={`${t.brands.castRefViewLabel}: ${position}`}
                      value={ref.view}
                      onChange={(e) => {
                        const view = e.target.value as CastReferenceView;
                        onCommit(
                          patchMember(member.id, (latest) => ({
                            references: latest.references.map((r) => (r.path === ref.path ? { ...r, view } : r)),
                          })),
                        );
                      }}
                      className={inputClass('sm')}
                    >
                      {VIEWS.map((view) => (
                        <option key={view} value={view}>
                          {t.brands.castRefView[view]}
                        </option>
                      ))}
                    </select>
                  </div>
                );
              })}

              {member.references.length < MAX_REFERENCES && (
                <label
                  aria-disabled={uploadingId !== null}
                  className={`inline-flex items-center gap-1.5 rounded-lg border border-[#EAEAEA] bg-[#FAFAFA] px-3 py-2 text-xs font-medium text-[#111111] focus-within:border-[#111111] focus-within:ring-2 focus-within:ring-[#111111] ${
                    uploadingId !== null ? 'cursor-not-allowed opacity-50' : 'cursor-pointer hover:border-[#111111]'
                  }`}
                >
                  {uploadingId === member.id ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Upload className="h-3.5 w-3.5" />
                  )}
                  <span>{t.brands.refImageUpload}</span>
                  <input
                    type="file"
                    accept=".png,.jpg,.jpeg,.webp"
                    disabled={uploadingId !== null}
                    className="sr-only"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      if (file) void uploadReference(member, file);
                    }}
                  />
                </label>
              )}
            </div>
            {uploadErrorId === member.id && (
              <p role="alert" className="mt-1.5 text-xs text-[#B91C1C]">
                {t.brands.castRefUploadError}
              </p>
            )}
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => onCommit((current) => current.filter((m) => m.id !== member.id))}
              className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-medium text-[#B91C1C] hover:bg-[#FEF2F2]"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>{t.brands.castRemove}</span>
            </button>
          </div>
        </div>
      ))}

      {cast.length < MAX_CAST && (
        <button
          type="button"
          onClick={addMember}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#EAEAEA] bg-[#FAFAFA] px-3 py-1.5 text-xs font-medium text-[#111111] hover:border-[#111111]"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>{t.brands.castAdd}</span>
        </button>
      )}
    </div>
  );
}

import { Loader2, Plus, Trash2, Upload, X } from 'lucide-react';
import { useState } from 'react';
import { useLanguage } from '../i18n/LanguageContext';
import { renderAdapter } from '../services/renderAdapter';
import type { CastMember, CastReferenceView } from '../types/content';
import { flowSafeName } from '../utils/castMigration';

const MAX_CAST = 4;
const MAX_REFERENCES = 4;
const VIEWS: CastReferenceView[] = ['front', 'side', 'full', 'expression', 'other'];

const inputClass =
  'w-full rounded-lg border border-[#EAEAEA] bg-white px-3 py-2 text-sm text-[#111111] focus:border-[#111111] focus:outline-none';

interface CastEditorProps {
  cast: CastMember[];
  onChange: (next: CastMember[]) => void;
  onCommit: (next: CastMember[]) => void;
}

export function CastEditor({ cast, onChange, onCommit }: CastEditorProps) {
  const { t } = useLanguage();
  const [uploadingId, setUploadingId] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<{ id: string; message: string } | null>(null);

  const patchMember = (id: string, patch: Partial<CastMember>) =>
    cast.map((member) => (member.id === id ? { ...member, ...patch } : member));

  const addMember = () =>
    onCommit([
      ...cast,
      { id: `cast-${Date.now()}`, name: '', role: '', personality: '', look: '', voice: '', references: [] },
    ]);

  const uploadReference = async (member: CastMember, file: File) => {
    setUploadingId(member.id);
    setUploadError(null);
    try {
      const uploaded = await renderAdapter.uploadSceneMedia(file);
      onCommit(
        patchMember(member.id, {
          references: [
            ...member.references,
            {
              path: uploaded.mediaPath,
              publicUrl: uploaded.mediaPublicUrl,
              view: member.references.length === 0 ? 'front' : 'other',
            },
          ],
        }),
      );
    } catch (err) {
      setUploadError({
        id: member.id,
        message: err instanceof Error && err.message ? err.message : t.brands.castRefUploadError,
      });
    } finally {
      setUploadingId(null);
    }
  };

  const textField = (
    member: CastMember,
    field: 'role' | 'voice',
    label: string,
  ) => (
    <div>
      <label htmlFor={`${member.id}-${field}`} className="block text-xs font-medium text-[#666666] mb-1">
        {label}
      </label>
      <input
        id={`${member.id}-${field}`}
        type="text"
        value={member[field]}
        onChange={(e) => onChange(patchMember(member.id, { [field]: e.target.value }))}
        onBlur={() => onCommit(cast)}
        className={inputClass}
      />
    </div>
  );

  return (
    <div className="space-y-3">
      <div>
        <div className="font-display text-sm font-semibold text-[#111111]">{t.brands.castTitle}</div>
        <p className="text-xs text-[#666666]">{t.brands.castHint}</p>
      </div>

      {cast.map((member) => (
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
                  onChange={(e) => onChange(patchMember(member.id, { name: e.target.value }))}
                  onBlur={() => onCommit(patchMember(member.id, { name: flowSafeName(member.name) }))}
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
              onChange={(e) => onChange(patchMember(member.id, { personality: e.target.value }))}
              onBlur={() => onCommit(cast)}
              className={inputClass}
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
              onChange={(e) => onChange(patchMember(member.id, { look: e.target.value }))}
              onBlur={() => onCommit(cast)}
              className={`${inputClass} font-mono text-xs`}
            />
            <p className="mt-1 text-[11px] text-[#666666]">{t.brands.castLookHint}</p>
          </div>

          {textField(member, 'voice', t.brands.castVoiceLabel)}

          <div>
            <div className="block text-xs font-medium text-[#666666] mb-1.5">{t.brands.castRefsLabel}</div>
            <div className="flex flex-wrap items-start gap-3">
              {member.references.map((ref, index) => (
                <div key={`${ref.path}-${index}`} className="w-24 space-y-1">
                  <div className="relative">
                    <img
                      src={ref.publicUrl}
                      alt=""
                      className="h-24 w-24 rounded-lg border border-[#EAEAEA] object-cover"
                    />
                    <button
                      type="button"
                      aria-label={t.brands.castRefRemove}
                      title={t.brands.castRefRemove}
                      onClick={() =>
                        onCommit(
                          patchMember(member.id, {
                            references: member.references.filter((_, i) => i !== index),
                          }),
                        )
                      }
                      className="absolute -right-1.5 -top-1.5 rounded-full border border-[#EAEAEA] bg-white p-0.5 text-[#666666] hover:text-[#111111]"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                  <select
                    aria-label={t.brands.castRefsLabel}
                    value={ref.view}
                    onChange={(e) =>
                      onCommit(
                        patchMember(member.id, {
                          references: member.references.map((r, i) =>
                            i === index ? { ...r, view: e.target.value as CastReferenceView } : r,
                          ),
                        }),
                      )
                    }
                    className="w-full rounded-md border border-[#EAEAEA] bg-[#FAFAFA] px-1.5 py-1 text-[11px] text-[#111111] focus:border-[#111111] focus:outline-none"
                  >
                    {VIEWS.map((view) => (
                      <option key={view} value={view}>
                        {t.brands.castRefView[view]}
                      </option>
                    ))}
                  </select>
                </div>
              ))}

              {member.references.length < MAX_REFERENCES && (
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[#EAEAEA] bg-[#FAFAFA] px-3 py-2 text-xs font-medium text-[#111111] hover:border-[#111111]">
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
            {uploadError?.id === member.id && (
              <p role="alert" className="mt-1.5 text-xs text-[#B91C1C]">
                {uploadError.message}
              </p>
            )}
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => onCommit(cast.filter((m) => m.id !== member.id))}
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

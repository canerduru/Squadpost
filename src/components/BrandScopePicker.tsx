import { Check, ChevronDown, Settings2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useLanguage } from '../i18n/LanguageContext';
import type { BrandProfile } from '../types/content';
import type { BrandScope } from '../utils/brandScope';

interface BrandScopePickerProps {
  brands: BrandProfile[];
  scope: BrandScope;
  draftCounts: Record<string, number>;
  onSelectScope: (scope: BrandScope) => void;
  onManageBrands: () => void;
  compact: boolean;
}

// A ring keeps dark brand colors visible on the dark sidebar (UX O8).
function BrandDot({ color, size = 'h-2.5 w-2.5' }: { color?: string; size?: string }) {
  return (
    <span
      className={`${size} shrink-0 rounded-full ring-1 ring-[#374561]`}
      style={{ backgroundColor: color ?? '#7C8EA6' }}
      aria-hidden="true"
    />
  );
}

export function BrandScopePicker({ brands, scope, draftCounts, onSelectScope, onManageBrands, compact }: BrandScopePickerProps) {
  const { t, fmt } = useLanguage();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const selected = scope === 'all' ? undefined : brands.find((b) => b.id === scope);

  useEffect(() => {
    if (!open) return;
    const onClick = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const pick = (next: BrandScope) => {
    onSelectScope(next);
    setOpen(false);
  };

  const optionClass = (active: boolean) =>
    `flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm transition-colors ${
      active ? 'bg-[#181F2E] text-[#F1F5F9]' : 'text-[#CBD5E1] hover:bg-[#181F2E] hover:text-[#F1F5F9]'
    }`;

  return (
    <div className="relative" ref={rootRef}>
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-label={t.nav.switchBrandAria}
        title={compact ? selected?.name ?? t.nav.allBrands : undefined}
        className={`flex w-full items-center rounded-xl border border-[#232C3F] bg-[#121722] text-left transition-colors hover:border-[#374561] ${
          compact ? 'justify-center p-2.5' : 'gap-2.5 px-3 py-2.5'
        }`}
      >
        <BrandDot color={selected?.accentColor} />
        {!compact && (
          <>
            <span className="min-w-0 flex-1">
              <span className="block text-xs leading-tight text-[#7C8EA6]">{t.nav.scopeLabel}</span>
              <span className="block truncate text-sm font-semibold leading-snug text-[#F1F5F9]">
                {selected?.name ?? t.nav.allBrands}
              </span>
            </span>
            <ChevronDown className="h-4 w-4 shrink-0 text-[#7C8EA6]" />
          </>
        )}
      </button>

      {open && (
        <div
          role="listbox"
          aria-label={t.nav.brandListAria}
          className={`absolute z-40 mt-1.5 max-h-[70vh] w-72 overflow-y-auto rounded-xl border border-[#232C3F] bg-[#121722] p-1.5 shadow-[0_16px_40px_rgba(0,0,0,0.45)] ${
            compact ? 'left-full top-0 ml-2 mt-0' : 'left-0'
          }`}
        >
          <button type="button" role="option" aria-selected={scope === 'all'} onClick={() => pick('all')} className={optionClass(scope === 'all')}>
            <BrandDot />
            <span className="flex-1 font-medium">{t.nav.allBrands}</span>
            {scope === 'all' && <Check className="h-4 w-4 text-[#60A5FA]" />}
          </button>
          <div className="my-1 h-px bg-[#232C3F]" />
          {brands.map((brand) => {
            const active = brand.id === scope;
            const drafts = draftCounts[brand.id] ?? 0;
            return (
              <button key={brand.id} type="button" role="option" aria-selected={active} onClick={() => pick(brand.id)} className={optionClass(active)}>
                <BrandDot color={brand.accentColor} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{brand.name}</span>
                  {drafts > 0 && (
                    <span className="block text-xs text-[#94A3B8]">{fmt(t.nav.draftsInBrand, { count: drafts })}</span>
                  )}
                </span>
                <span className="font-mono text-xs text-[#7C8EA6]">{brand.outputLanguage}</span>
                {active && <Check className="h-4 w-4 text-[#60A5FA]" />}
              </button>
            );
          })}
          <div className="my-1 h-px bg-[#232C3F]" />
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              onManageBrands();
            }}
            className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm text-[#94A3B8] transition-colors hover:bg-[#181F2E] hover:text-[#F1F5F9]"
          >
            <Settings2 className="h-4 w-4" />
            <span>{t.nav.manageBrands}</span>
          </button>
        </div>
      )}
    </div>
  );
}

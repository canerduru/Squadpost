import { Check, ChevronDown, Menu, Plus } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useLanguage } from '../i18n/LanguageContext';
import type { UILanguage } from '../i18n/translations';
import type { ActiveSection, BrandProfile } from '../types/content';

interface TopContextBarProps {
  activeSection: ActiveSection;
  brands: BrandProfile[];
  activeBrandId: string;
  onSelectBrand: (brandId: string) => void;
  onNavigateCreate: () => void;
  onOpenMobileMenu: () => void;
}

export function TopContextBar({
  activeSection,
  brands,
  activeBrandId,
  onSelectBrand,
  onNavigateCreate,
  onOpenMobileMenu,
}: TopContextBarProps) {
  const { language, setLanguage, t } = useLanguage();
  const [menuOpen, setMenuOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  const activeBrand = brands.find((b) => b.id === activeBrandId) ?? brands[0];

  const sectionTitleMap: Record<ActiveSection, string> = {
    cockpit: t.topBar.sectionTitleCockpit,
    create: t.topBar.sectionTitleCreate,
    queue: t.topBar.sectionTitleQueue,
    brands: t.topBar.sectionTitleBrands,
    system: t.topBar.sectionTitleSystem,
  };

  useEffect(() => {
    if (!menuOpen) return;
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [menuOpen]);

  return (
    <header className="sticky top-0 z-20 flex h-14 items-center justify-between gap-2 sm:gap-4 border-b border-[#EAEAEA] bg-white/95 px-3 sm:px-5 lg:px-6 backdrop-blur-sm">
      {/* Left: Mobile Menu + Breadcrumb */}
      <div className="flex items-center gap-2 sm:gap-3 min-w-0">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          aria-label={t.nav.openMenu}
          className="lg:hidden rounded-md p-2 text-[#666666] hover:bg-[#F5F5F5] hover:text-[#111111] transition-colors shrink-0"
        >
          <Menu className="h-4 w-4" />
        </button>

        <div className="flex items-center gap-2 text-sm min-w-0">
          <span className="hidden sm:inline text-[#666666] whitespace-nowrap">Squadpost</span>
          <span className="hidden sm:inline text-[#CCCCCC]" aria-hidden="true">/</span>
          <h1 className="font-display text-[14px] sm:text-[15px] font-semibold text-[#111111] truncate whitespace-nowrap">
            {sectionTitleMap[activeSection]}
          </h1>
        </div>
      </div>

      {/* Right: UI Language Toggle (TR | EN) + Active Project Switcher + Primary Action */}
      <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
        {/* Minimalist Segmented UI Language Toggle */}
        <div
          role="group"
          aria-label={t.topBar.uiLanguageToggleAria}
          title={t.topBar.uiLanguageTooltip}
          className="inline-flex items-center rounded-lg border border-[#EAEAEA] bg-[#F4F4F5] p-0.5 shrink-0"
        >
          {(['TR', 'EN'] as UILanguage[]).map((lang) => {
            const active = language === lang;
            return (
              <button
                key={lang}
                type="button"
                aria-pressed={active}
                onClick={() => setLanguage(lang)}
                className={`rounded-md px-2 py-1 font-mono text-[11px] font-medium transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#111111] ${
                  active
                    ? 'bg-white text-[#111111] shadow-xs'
                    : 'text-[#666666] hover:text-[#111111]'
                }`}
              >
                {lang}
              </button>
            );
          })}
        </div>

        {activeBrand && (
          <div className="relative" ref={dropdownRef}>
            <button
              type="button"
              onClick={() => setMenuOpen((prev) => !prev)}
              aria-expanded={menuOpen}
              aria-haspopup="listbox"
              aria-label={t.topBar.switchProjectAria}
              className="flex items-center gap-2 rounded-lg border border-[#EAEAEA] bg-[#FAFAFA] px-2.5 sm:px-3 py-1.5 text-left transition-colors hover:border-[#D4D4D4] hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#111111]"
            >
              <span
                className="h-2.5 w-2.5 shrink-0 rounded-full"
                style={{ backgroundColor: activeBrand.accentColor }}
                aria-hidden="true"
              />
              <span className="max-w-[96px] sm:max-w-[200px] truncate text-[12.5px] sm:text-[13px] font-medium text-[#111111] whitespace-nowrap">
                {activeBrand.name}
              </span>
              <span className="hidden md:inline font-mono text-[11px] text-[#666666] whitespace-nowrap">
                {activeBrand.outputLanguage}
              </span>
              <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[#666666]" />
            </button>

            {menuOpen && (
              <div
                role="listbox"
                aria-label={t.topBar.availableProjectsAria}
                className="absolute right-0 mt-1.5 w-72 rounded-xl border border-[#EAEAEA] bg-white p-1.5 shadow-[0_12px_32px_rgba(0,0,0,0.08)]"
              >
                <div className="px-2.5 py-1.5 text-[11px] font-medium text-[#666666]">
                  {t.topBar.switchProjectHeading}
                </div>
                {brands.map((brand) => {
                  const selected = brand.id === activeBrand.id;
                  return (
                    <button
                      key={brand.id}
                      type="button"
                      role="option"
                      aria-selected={selected}
                      onClick={() => {
                        onSelectBrand(brand.id);
                        setMenuOpen(false);
                      }}
                      className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left transition-colors ${
                        selected
                          ? 'bg-[#F4F4F5] text-[#111111]'
                          : 'text-[#444444] hover:bg-[#FAFAFA] hover:text-[#111111]'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: brand.accentColor }}
                          aria-hidden="true"
                        />
                        <span className="min-w-0">
                          <span className="block truncate text-[13px] font-medium text-[#111111]">
                            {brand.name}
                          </span>
                          <span className="block truncate text-[11px] text-[#666666]">
                            {brand.niche}
                          </span>
                        </span>
                      </span>
                      <span className="flex items-center gap-1.5 shrink-0">
                        <span className="font-mono text-[11px] text-[#666666]">
                          {brand.outputLanguage}
                        </span>
                        {selected && <Check className="h-3.5 w-3.5 text-[#111111]" />}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {activeSection !== 'create' && (
          <button
            type="button"
            onClick={onNavigateCreate}
            aria-label={t.common.newPack}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#111111] p-2 sm:px-3.5 sm:py-2 text-[13px] font-medium text-white transition-colors hover:bg-[#262626] whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#111111] focus-visible:ring-offset-2"
          >
            <Plus className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">{t.common.newPack}</span>
          </button>
        )}
      </div>
    </header>
  );
}

import {
  CalendarDays,
  CheckSquare,
  Compass,
  Home,
  Layers,
  Network,
  PanelLeftClose,
  PanelLeftOpen,
  PenLine,
  Settings,
  X,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { useLanguage } from '../i18n/LanguageContext';
import type { UILanguage } from '../i18n/translations';
import type { ActiveSection, BrandProfile } from '../types/content';
import type { BrandScope } from '../utils/brandScope';
import { BrandScopePicker } from './BrandScopePicker';

interface SidebarProps {
  activeSection: ActiveSection;
  onSelectSection: (section: ActiveSection) => void;
  brands: BrandProfile[];
  brandScope: BrandScope;
  onSelectScope: (scope: BrandScope) => void;
  draftCounts: Record<string, number>;
  draftCount: number;
  collapsed: boolean;
  onToggleCollapse: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  bell?: ReactNode;
}

export function Sidebar({
  activeSection,
  onSelectSection,
  brands,
  brandScope,
  onSelectScope,
  draftCounts,
  draftCount,
  collapsed,
  onToggleCollapse,
  mobileOpen,
  onCloseMobile,
  bell,
}: SidebarProps) {
  const { language, setLanguage, t } = useLanguage();

  const navItems: Array<{ id: ActiveSection; label: string; icon: typeof PenLine; count?: number }> = [
    { id: 'today', label: t.nav.today, icon: Home },
    { id: 'create', label: t.nav.create, icon: PenLine },
    { id: 'discover', label: t.nav.discover, icon: Compass },
    { id: 'queue', label: t.nav.queue, icon: CheckSquare, count: draftCount },
    { id: 'calendar', label: t.nav.calendar, icon: CalendarDays },
    { id: 'cockpit', label: t.nav.cockpit, icon: Network },
    { id: 'brands', label: t.nav.brands, icon: Layers, count: brands.length },
    { id: 'system', label: t.nav.system, icon: Settings },
  ];

  const go = (section: ActiveSection) => {
    onSelectSection(section);
    onCloseMobile();
  };

  const renderBody = (compact: boolean) => (
    <div className={`flex h-full flex-col border-r border-[#232C3F] bg-[#0E121A] py-3.5 ${compact ? 'px-2' : 'px-3'}`}>
      <div className={`flex items-center pb-3.5 ${compact ? 'justify-center' : 'justify-between px-1.5'}`}>
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#2563EB] font-display text-sm font-bold text-white">
            S
          </div>
          {!compact && <span className="font-display text-base font-bold tracking-tight text-[#F1F5F9]">Squadpost</span>}
        </div>
        {!compact && (
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label={t.nav.closeMenu}
            className="lg:hidden rounded-md p-1.5 text-[#94A3B8] hover:bg-[#181F2E] hover:text-[#F1F5F9]"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      <BrandScopePicker
        brands={brands}
        scope={brandScope}
        draftCounts={draftCounts}
        onSelectScope={onSelectScope}
        onManageBrands={() => go('brands')}
        compact={compact}
      />

      {bell && <div className="mt-2">{bell}</div>}

      <nav aria-label={t.nav.workspaceLabel} className="mt-3 flex-1 space-y-0.5">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = activeSection === item.id;
          const showCount = item.count !== undefined && item.count > 0;
          return (
            <button
              key={item.id}
              type="button"
              title={compact ? item.label : undefined}
              aria-label={item.label}
              aria-current={active ? 'page' : undefined}
              onClick={() => go(item.id)}
              className={`relative flex w-full items-center gap-2.5 rounded-lg text-sm font-medium transition-colors ${
                compact ? 'justify-center py-2.5' : 'px-2.5 py-2'
              } ${active ? 'bg-[#181F2E] text-[#F1F5F9]' : 'text-[#94A3B8] hover:bg-[#121722] hover:text-[#F1F5F9]'}`}
            >
              <Icon className={`h-[18px] w-[18px] shrink-0 ${active ? 'text-[#60A5FA]' : ''}`} />
              {!compact && <span className="flex-1 truncate text-left">{item.label}</span>}
              {!compact && showCount && (
                <span className="rounded-full border border-[#232C3F] bg-[#121722] px-2 font-mono text-xs tabular-nums text-[#CBD5E1]">
                  {item.count}
                </span>
              )}
              {compact && showCount && item.id === 'queue' && (
                <span className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#2563EB] px-1 font-mono text-[11px] font-semibold text-white">
                  {item.count}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div className={`flex border-t border-[#232C3F] pt-3 ${compact ? 'flex-col items-center gap-2' : 'items-center justify-between px-1'}`}>
        <div
          role="group"
          aria-label={t.nav.uiLanguageToggleAria}
          title={t.nav.uiLanguageTooltip}
          className="inline-flex items-center rounded-lg border border-[#232C3F] bg-[#121722] p-0.5"
        >
          {(['TR', 'EN'] as UILanguage[]).map((lang) => (
            <button
              key={lang}
              type="button"
              aria-pressed={language === lang}
              onClick={() => setLanguage(lang)}
              className={`rounded-md px-2 py-1 font-mono text-xs font-medium transition-colors ${
                language === lang ? 'bg-[#232C3F] text-[#F1F5F9]' : 'text-[#94A3B8] hover:text-[#F1F5F9]'
              }`}
            >
              {lang}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={onToggleCollapse}
          title={compact ? t.nav.expandSidebar : t.nav.compactSidebar}
          aria-label={compact ? t.nav.expandSidebar : t.nav.compactSidebar}
          className="hidden lg:flex h-8 w-8 items-center justify-center rounded-lg text-[#7C8EA6] hover:bg-[#181F2E] hover:text-[#F1F5F9]"
        >
          {compact ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
        </button>
      </div>
    </div>
  );

  return (
    <>
      <aside
        className={`hidden lg:fixed lg:inset-y-0 lg:left-0 lg:z-30 lg:block transition-[width] duration-200 ${
          collapsed ? 'lg:w-[72px]' : 'lg:w-[240px]'
        }`}
      >
        {renderBody(collapsed)}
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <button
            type="button"
            aria-label={t.nav.closeBackdrop}
            onClick={onCloseMobile}
            className="fixed inset-0 bg-black/50 backdrop-blur-[2px]"
          />
          <aside className="relative z-10 h-full w-[260px] max-w-[82vw] shadow-2xl">{renderBody(false)}</aside>
        </div>
      )}
    </>
  );
}

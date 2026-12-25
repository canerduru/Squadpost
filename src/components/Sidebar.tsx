import {
  Activity,
  CheckSquare,
  Cpu,
  Layers,
  PanelLeftClose,
  PanelLeftOpen,
  PenLine,
  X,
} from 'lucide-react';
import { useLanguage } from '../i18n/LanguageContext';
import type { ActiveSection, BrandProfile } from '../types/content';

interface SidebarProps {
  activeSection: ActiveSection;
  onSelectSection: (section: ActiveSection) => void;
  activeBrand: BrandProfile | undefined;
  draftCount: number;
  brandCount: number;
  collapsed: boolean;
  onToggleCollapse: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

export function Sidebar({
  activeSection,
  onSelectSection,
  activeBrand,
  draftCount,
  brandCount,
  collapsed,
  onToggleCollapse,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const { t } = useLanguage();

  const navItems: Array<{
    id: ActiveSection;
    label: string;
    icon: typeof PenLine;
  }> = [
    { id: 'cockpit', label: t.nav.cockpit, icon: Activity },
    { id: 'create', label: t.nav.create, icon: PenLine },
    { id: 'queue', label: t.nav.queue, icon: CheckSquare },
    { id: 'brands', label: t.nav.brands, icon: Layers },
    { id: 'system', label: t.nav.system, icon: Cpu },
  ];

  const renderSidebarBody = (isCompact: boolean) => (
    <div className="flex h-full flex-col bg-[#0E131D] border-r border-[#232C3F]">
      {/* Brand Wordmark */}
      <div
        className={`flex h-14 items-center border-b border-[#232C3F] ${
          isCompact ? 'justify-center px-2' : 'justify-between px-4'
        }`}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-[#2563EB] text-white font-display text-xs font-bold tracking-tight shadow-[0_0_12px_rgba(37,99,235,0.4)]">
            S
          </div>
          {!isCompact && (
            <>
              <span className="font-display text-[15px] font-bold tracking-tight text-[#F1F5F9] whitespace-nowrap">
                Squadpost
              </span>
              <span className="inline-flex items-center gap-1 rounded-full bg-[#22C55E]/15 px-1.5 py-0.5 font-mono text-[9.5px] font-semibold text-[#4ADE80]">
                <span className="h-1.5 w-1.5 rounded-full bg-[#22C55E]" />
                LIVE
              </span>
            </>
          )}
        </div>

        {!isCompact && (
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={onToggleCollapse}
              title={t.nav.compactSidebar}
              aria-label={t.nav.compactSidebar}
              className="hidden lg:flex h-7 w-7 items-center justify-center rounded-md text-[#7C8EA6] hover:bg-[#181F2E] hover:text-[#F1F5F9] transition-colors"
            >
              <PanelLeftClose className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={onCloseMobile}
              aria-label={t.nav.closeMenu}
              className="lg:hidden rounded-md p-1.5 text-[#94A3B8] hover:bg-[#181F2E] hover:text-[#F1F5F9] transition-colors"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}
      </div>

      {/* Primary Navigation */}
      <nav
        aria-label={t.nav.workspaceLabel}
        className={`flex-1 py-3 space-y-1 ${isCompact ? 'px-2' : 'px-2.5'}`}
      >
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = activeSection === item.id;
          const count =
            item.id === 'queue'
              ? draftCount
              : item.id === 'brands'
                ? brandCount
                : null;

          return (
            <button
              key={item.id}
              type="button"
              title={isCompact ? item.label : undefined}
              aria-label={item.label}
              onClick={() => {
                onSelectSection(item.id);
                onCloseMobile();
              }}
              aria-current={isActive ? 'page' : undefined}
              className={`relative group flex w-full items-center rounded-lg transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6] ${
                isCompact ? 'justify-center px-0 py-2.5' : 'justify-between px-3 py-2.5 text-left'
              } ${
                isActive
                  ? 'bg-[#181F2E] text-[#F1F5F9] font-medium'
                  : 'text-[#94A3B8] hover:bg-[#141A27] hover:text-[#F1F5F9]'
              }`}
            >
              {isActive && (
                <span
                  className="absolute left-0 top-2 bottom-2 w-[3px] rounded-r-full"
                  style={{ backgroundColor: activeBrand?.accentColor ?? '#3B82F6' }}
                  aria-hidden="true"
                />
              )}
              <span className="flex items-center gap-2.5 min-w-0">
                <Icon
                  className={`h-4 w-4 shrink-0 ${
                    isActive ? 'text-[#60A5FA]' : 'text-[#7C8EA6] group-hover:text-[#F1F5F9]'
                  }`}
                />
                {!isCompact && (
                  <span className="text-[13px] font-medium truncate whitespace-nowrap">
                    {item.label}
                  </span>
                )}
              </span>

              {!isCompact && count !== null && (
                <span
                  className={`rounded-full px-2 py-0.5 font-mono text-[10.5px] tabular-nums shrink-0 ${
                    item.id === 'queue' && count > 0
                      ? 'bg-[#2563EB] text-white font-semibold'
                      : isActive
                        ? 'bg-[#0B0E14] text-[#CBD5E1] font-medium'
                        : 'text-[#7C8EA6]'
                  }`}
                >
                  {count}
                </span>
              )}

              {isCompact && item.id === 'queue' && count !== null && count > 0 && (
                <span className="absolute right-1.5 top-1.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#2563EB] px-1 font-mono text-[9.5px] font-semibold text-white">
                  {count}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Expand Toggle in Compact Mode */}
      {isCompact && (
        <div className="hidden lg:flex justify-center border-t border-[#232C3F] py-2.5">
          <button
            type="button"
            onClick={onToggleCollapse}
            title={t.nav.expandSidebar}
            aria-label={t.nav.expandSidebar}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-[#7C8EA6] hover:bg-[#181F2E] hover:text-[#F1F5F9] transition-colors"
          >
            <PanelLeftOpen className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Isolated Active Brand Context Footer */}
      {activeBrand && (
        <div
          className={`border-t border-[#232C3F] bg-[#0B0E14]/70 ${
            isCompact ? 'flex justify-center py-3' : 'px-4 py-3'
          }`}
          title={isCompact ? `${activeBrand.name} (${activeBrand.outputLanguage})` : undefined}
        >
          {isCompact ? (
            <span
              className="h-3 w-3 rounded-full ring-2 ring-[#232C3F]"
              style={{ backgroundColor: activeBrand.accentColor }}
            />
          ) : (
            <>
              <div className="text-[10.5px] font-medium text-[#7C8EA6] mb-1">
                {t.nav.activeBrandContext}
              </div>
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className="h-2.5 w-2.5 shrink-0 rounded-full"
                  style={{ backgroundColor: activeBrand.accentColor }}
                  aria-hidden="true"
                />
                <span className="text-[12.5px] font-medium text-[#F1F5F9] truncate">
                  {activeBrand.name}
                </span>
              </div>
              <div className="mt-0.5 flex items-center gap-1.5 text-[10.5px] text-[#7C8EA6] font-mono tabular-nums">
                <span>{activeBrand.outputLanguage}</span>
                <span aria-hidden="true">·</span>
                <span className="truncate">{activeBrand.niche}</span>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );

  return (
    <>
      {/* Desktop collapsible sidebar (64px compact rail / 228px expanded) */}
      <aside
        className={`hidden lg:fixed lg:inset-y-0 lg:left-0 lg:z-30 lg:block transition-[width] duration-200 ${
          collapsed ? 'lg:w-[64px]' : 'lg:w-[228px]'
        }`}
      >
        {renderSidebarBody(collapsed)}
      </aside>

      {/* Mobile slide-over sidebar */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <button
            type="button"
            aria-label={t.nav.closeBackdrop}
            onClick={onCloseMobile}
            className="fixed inset-0 bg-black/50 backdrop-blur-[2px]"
          />
          <aside className="relative z-10 w-[250px] max-w-[82vw] h-full shadow-2xl">
            {renderSidebarBody(false)}
          </aside>
        </div>
      )}
    </>
  );
}

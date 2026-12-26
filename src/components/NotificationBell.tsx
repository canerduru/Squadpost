import { Bell } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useLanguage } from '../i18n/LanguageContext';
import type { BrandProfile } from '../types/content';
import { unreadCount, type AppNotification } from '../utils/notifications';

interface NotificationBellProps {
  notifications: AppNotification[];
  brands: BrandProfile[];
  collapsed: boolean;
  label: (n: AppNotification) => string;
  onOpen: (n: AppNotification) => void;
  onMarkAllRead: () => void;
}

const MAX_SHOWN = 30;

export function NotificationBell({ notifications, brands, collapsed, label, onOpen, onMarkAllRead }: NotificationBellProps) {
  const { language, t, fmt } = useLanguage();
  const locale = language === 'TR' ? 'tr-TR' : 'en-US';
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const unread = unreadCount(notifications);
  const brandById = new Map(brands.map((b) => [b.id, b]));

  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent | KeyboardEvent) => {
      if (event instanceof KeyboardEvent ? event.key === 'Escape' : !rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', close);
    };
  }, [open]);

  const when = (iso: string) =>
    new Date(iso).toLocaleString(locale, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false });

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={unread > 0 ? `${t.journal.bellAria}, ${fmt(t.journal.bellUnreadAria, { count: unread })}` : t.journal.bellAria}
        title={collapsed ? t.journal.bellAria : undefined}
        onClick={() => setOpen((prev) => !prev)}
        className={`relative flex w-full items-center gap-2.5 rounded-lg text-sm font-medium text-[#94A3B8] transition-colors hover:bg-[#121722] hover:text-[#F1F5F9] ${
          collapsed ? 'justify-center py-2.5' : 'px-2.5 py-2'
        }`}
      >
        <Bell className="h-[18px] w-[18px] shrink-0" />
        {!collapsed && <span className="flex-1 truncate text-left">{t.journal.bellAria}</span>}
        {unread > 0 && (
          <span
            className={`flex h-5 min-w-5 items-center justify-center rounded-full bg-[#2563EB] px-1.5 font-mono text-xs font-semibold text-white ${
              collapsed ? 'absolute right-1 top-1' : ''
            }`}
          >
            {unread}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label={t.journal.bellAria}
          className="absolute left-0 top-full z-40 mt-1 w-[340px] max-w-[82vw] rounded-xl border border-[#232C3F] bg-[#121722] shadow-[0_16px_40px_rgba(0,0,0,0.45)]"
        >
          <div className="flex items-center justify-between gap-2 border-b border-[#232C3F] px-3.5 py-2.5">
            <span className="font-display text-sm font-semibold text-[#F1F5F9]">{t.journal.bellAria}</span>
            {unread > 0 && (
              <button type="button" onClick={onMarkAllRead} className="text-[13px] font-medium text-[#93C5FD] hover:underline">
                {t.journal.markAllRead}
              </button>
            )}
          </div>
          {notifications.length === 0 ? (
            <p className="px-3.5 py-4 text-sm text-[#94A3B8]">{t.journal.bellEmpty}</p>
          ) : (
            <ul className="max-h-[360px] divide-y divide-[#232C3F] overflow-y-auto">
              {notifications.slice(0, MAX_SHOWN).map((n) => {
                const brand = brandById.get(n.brandId);
                return (
                  <li key={n.key}>
                    <button
                      type="button"
                      onClick={() => {
                        setOpen(false);
                        onOpen(n);
                      }}
                      className="flex w-full gap-2.5 px-3.5 py-2.5 text-left transition-colors hover:bg-[#181F2E]"
                    >
                      <span
                        className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${n.read ? 'bg-transparent' : n.kind === 'overdue' ? 'bg-[#F59E0B]' : 'bg-[#3B82F6]'}`}
                        aria-hidden="true"
                      />
                      <span className="min-w-0 flex-1">
                        <span className={`block text-[13px] font-semibold ${n.read ? 'text-[#94A3B8]' : 'text-[#F1F5F9]'}`}>{label(n)}</span>
                        <span className="mt-0.5 flex items-center gap-1.5 text-[13px] text-[#94A3B8]">
                          <span
                            className="h-2 w-2 shrink-0 rounded-full ring-1 ring-[#374561]"
                            style={{ backgroundColor: brand?.accentColor ?? '#7C8EA6' }}
                            aria-hidden="true"
                          />
                          <span className="truncate">{[brand?.name ?? t.common.unknownBrand, n.title].filter(Boolean).join(' · ')}</span>
                        </span>
                        <span className="mt-0.5 block font-mono text-xs text-[#7C8EA6]">{when(n.at)}</span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          <p className="border-t border-[#232C3F] px-3.5 py-2.5 text-xs text-[#7C8EA6]">{t.journal.bellClosedNote}</p>
        </div>
      )}
    </div>
  );
}

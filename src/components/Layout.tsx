import React, { useState } from 'react';
import {
  LayoutDashboard,
  Receipt,
  Wrench,
  Users,
  Package,
  Truck,
  BookOpen,
  Wallet,
  BarChart3,
  Settings,
  MoreHorizontal,
  Search,
  Download,
  FileDown,
  WifiOff,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';
import type { LanguageMode, NavSection } from '../types';
import { formatISTDateTime } from '../utils/timezone';
import { SmartSearchModal } from './SmartSearchModal';

interface NavItem {
  id: NavSection;
  labelKey: string;
  shortKey?: string;
  icon: React.FC<{ className?: string }>;
}

const ALL_NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', labelKey: 'dashboard', shortKey: 'nav_home', icon: LayoutDashboard },
  { id: 'pos', labelKey: 'pos_billing', shortKey: 'nav_billing', icon: Receipt },
  { id: 'job_cards', labelKey: 'job_cards', shortKey: 'nav_job_card', icon: Wrench },
  { id: 'customers', labelKey: 'customers', icon: Users },
  { id: 'products', labelKey: 'products_stock', shortKey: 'nav_stock', icon: Package },
  { id: 'purchases', labelKey: 'purchases_suppliers', icon: Truck },
  { id: 'khata', labelKey: 'khata', icon: BookOpen },
  { id: 'accounts', labelKey: 'accounts', icon: Wallet },
  { id: 'reports', labelKey: 'reports', icon: BarChart3 },
  { id: 'settings', labelKey: 'settings_backup', icon: Settings },
];

export const Layout: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const {
    data,
    currentUser,
    activeSection,
    setActiveSection,
    lang,
    setLanguage,
    t,
    toasts,
    dismissToast,
    isDownloadingFullReportPdf,
    lastPdfBackupAt,
    downloadFullGarageReportPdf,
  } = useApp();

  const [moreOpen, setMoreOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [iosGuideOpen, setIosGuideOpen] = useState(false);
  const isOnline = useOnlineStatus();
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();

  const visibleNavItems = ALL_NAV_ITEMS;
  const mobilePrimaryIds: NavSection[] = ['dashboard', 'pos', 'job_cards', 'products'];
  const mobileMoreItems = visibleNavItems.filter((item) => !mobilePrimaryIds.includes(item.id));
  const currentNavMeta = ALL_NAV_ITEMS.find((i) => i.id === activeSection);
  const pendingSyncCount = data.syncQueue.filter((s) => s.status !== 'synced').length;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col lg:flex-row overflow-x-clip">
      {/* Desktop / Tablet Left Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 bg-slate-900 text-slate-100 border-r border-slate-800 z-30">
        <div className="px-5 py-4 border-b border-slate-800 flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-amber-600 text-white flex items-center justify-center shrink-0">
            <Wrench className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="font-bold text-sm text-white truncate">{data.settings.garageName}</div>
            <div className="text-xs text-slate-400 truncate">
              {currentUser?.name || 'Owner'}
            </div>
          </div>
        </div>

        <nav aria-label="Main navigation" className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
          {visibleNavItems.map((item) => {
            const Icon = item.icon;
            const active = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveSection(item.id)}
                className={`w-full min-h-[42px] flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-amber-600 text-white'
                    : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{t(item.labelKey)}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t border-slate-800 space-y-2.5">
          <button
            type="button"
            disabled={isDownloadingFullReportPdf}
            onClick={() => void downloadFullGarageReportPdf()}
            className="w-full min-h-[40px] flex items-center justify-center gap-2 rounded-lg bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white text-xs font-semibold px-3 py-2 transition-colors cursor-pointer"
          >
            <FileDown className="w-4 h-4 shrink-0" />
            <span className="truncate">
              {isDownloadingFullReportPdf ? 'Generating PDF...' : 'Download Full Report (PDF)'}
            </span>
          </button>

          {!isInstalled && (isInstallable || isIOS) && (
            <button
              type="button"
              onClick={() => (isInstallable ? install() : setIosGuideOpen(true))}
              className="w-full min-h-[40px] flex items-center justify-center gap-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-amber-300 text-xs font-semibold px-3 py-2 transition-colors"
            >
              <Download className="w-4 h-4" />
              <span>Install Garage PWA</span>
            </button>
          )}

          <div className="flex items-center justify-between gap-1 bg-slate-800 p-1 rounded-lg">
            {(['en', 'mr', 'mixed'] as LanguageMode[]).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setLanguage(m)}
                className={`flex-1 py-1 text-xs font-medium rounded-md transition-colors ${
                  lang === m ? 'bg-slate-900 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                {m === 'en' ? 'EN' : m === 'mr' ? 'मराठी' : 'Mix'}
              </button>
            ))}
          </div>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 min-w-0 w-full lg:pl-64 flex flex-col min-h-screen">
        {/* Compact Top Bar (Mobile <= 52px so mobile sticky total stays < 15% viewport height) */}
        <header className="sticky top-0 z-20 h-[52px] lg:h-14 bg-white border-b border-slate-200 px-4 lg:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <h1 className="text-base lg:text-lg font-bold text-slate-900 truncate whitespace-nowrap">
              {currentNavMeta ? t(currentNavMeta.labelKey) : data.settings.garageName}
            </h1>
            {!isOnline && (
              <span className="hidden sm:inline-flex items-center gap-1 text-xs font-medium text-amber-700 whitespace-nowrap">
                <WifiOff className="w-3.5 h-3.5" /> Offline
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              aria-label="Open Smart Search"
              className="min-h-[40px] px-3 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-medium flex items-center gap-2 whitespace-nowrap cursor-pointer"
            >
              <Search className="w-4 h-4 text-slate-500" />
              <span className="hidden sm:inline">{t('smart_search')}</span>
            </button>

            {!isInstalled && (isInstallable || isIOS) && (
              <button
                type="button"
                onClick={() => (isInstallable ? install() : setIosGuideOpen(true))}
                className="lg:hidden min-h-[40px] px-2.5 rounded-lg bg-slate-900 text-white text-xs font-medium flex items-center gap-1.5 whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Install</span>
              </button>
            )}
          </div>
        </header>

        {/* Offline Connectivity Banner */}
        {!isOnline && (
          <div className="bg-amber-600 text-white px-4 py-1.5 text-xs font-medium flex items-center justify-between">
            <span className="flex items-center gap-1.5">
              <WifiOff className="w-3.5 h-3.5 shrink-0" />
              {t('offline_mode')}
            </span>
            {pendingSyncCount > 0 && <span className="font-mono">{pendingSyncCount} queued</span>}
          </div>
        )}

        {/* Main Content Viewport */}
        <main className="flex-1 min-w-0 p-4 lg:p-6 pb-20 lg:pb-8 max-w-7xl w-full mx-auto">
          {children}
        </main>
      </div>

      {/* Mobile Bottom Navigation Bar: Home | Billing | Job Card | Stock | More (Height: 58px) */}
      <nav
        aria-label="Mobile bottom navigation"
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white border-t border-slate-200 pb-safe"
      >
        <div className="grid grid-cols-5 h-[58px]">
          {(['dashboard', 'pos', 'job_cards', 'products'] as NavSection[]).map((id) => {
            const meta = ALL_NAV_ITEMS.find((i) => i.id === id)!;
            const Icon = meta.icon;
            const active = activeSection === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setActiveSection(id);
                  setMoreOpen(false);
                }}
                className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors ${
                  active ? 'text-amber-700' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span className="truncate max-w-full px-1">{t(meta.shortKey ?? meta.labelKey)}</span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setMoreOpen(true)}
            className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors ${
              moreOpen || mobileMoreItems.some((m) => m.id === activeSection)
                ? 'text-amber-700'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <MoreHorizontal className="w-5 h-5" />
            <span>{t('nav_more')}</span>
          </button>
        </div>
      </nav>

      {/* Mobile "More" Bottom Sheet */}
      {moreOpen && (
        <div
          className="lg:hidden fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-end"
          role="dialog"
          aria-modal="true"
          aria-label="More Sections"
        >
          <div className="w-full bg-white rounded-t-3xl p-5 pb-8 shadow-xl max-h-[82vh] overflow-y-auto">
            <div className="w-10 h-1.5 bg-slate-300 rounded-full mx-auto mb-4" />
            <div className="flex items-center justify-between mb-4">
              <div>
                <h2 className="text-base font-bold text-slate-900">{data.settings.garageName}</h2>
                <p className="text-xs text-slate-500">
                  {currentUser?.name || 'Owner'}
                </p>
              </div>
              <button
                type="button"
                aria-label="Close More Menu"
                onClick={() => setMoreOpen(false)}
                className="min-h-[44px] min-w-[44px] rounded-xl bg-slate-100 flex items-center justify-center text-slate-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2.5 mb-5">
              {mobileMoreItems.map((item) => {
                const Icon = item.icon;
                const active = activeSection === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveSection(item.id);
                      setMoreOpen(false);
                    }}
                    className={`min-h-[54px] flex items-center gap-3 px-3.5 py-3 rounded-xl border text-left text-sm font-medium ${
                      active
                        ? 'border-amber-600 bg-amber-50 text-amber-900'
                        : 'border-slate-200 bg-white text-slate-800'
                    }`}
                  >
                    <Icon className="w-5 h-5 text-slate-600 shrink-0" />
                    <span className="truncate">{t(item.labelKey)}</span>
                  </button>
                );
              })}
            </div>

            {/* Permanent 1-Tap Full Garage Report PDF Download */}
            <div className="mb-4">
              <button
                type="button"
                disabled={isDownloadingFullReportPdf}
                onClick={() => {
                  void downloadFullGarageReportPdf().then(() => setMoreOpen(false));
                }}
                className="w-full min-h-[48px] px-4 py-3 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white text-sm font-semibold flex items-center justify-center gap-2.5 cursor-pointer"
              >
                <FileDown className="w-5 h-5 text-amber-400 shrink-0" />
                <span>
                  {isDownloadingFullReportPdf ? 'Generating Full Report PDF...' : 'Download Full Report (PDF)'}
                </span>
              </button>
              {lastPdfBackupAt && (
                <p className="text-[11px] text-slate-500 text-center mt-1.5">
                  Last PDF backup: {formatISTDateTime(lastPdfBackupAt)}
                </p>
              )}
            </div>

            <div className="flex items-center justify-center pt-3 border-t border-slate-200">
              <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-lg">
                {(['en', 'mr', 'mixed'] as LanguageMode[]).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setLanguage(m)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md ${
                      lang === m ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                    }`}
                  >
                    {m === 'en' ? 'English' : m === 'mr' ? 'मराठी' : 'Mixed'}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* iOS Safari Install Guide */}
      {iosGuideOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 max-w-sm w-full p-6 shadow-xl">
            <h3 className="text-base font-bold text-slate-900">Install on iPhone / iPad</h3>
            <p className="mt-2 text-sm text-slate-600 leading-relaxed">
              1. Tap the <strong>Share</strong> icon in Safari.<br />
              2. Scroll down and tap <strong>Add to Home Screen</strong>.<br />
              3. Tap <strong>Add</strong> to use {data.settings.garageName || 'Auto Garage'} offline.
            </p>
            <button
              type="button"
              onClick={() => setIosGuideOpen(false)}
              className="mt-4 w-full h-11 rounded-xl bg-slate-900 text-white text-sm font-medium"
            >
              Close
            </button>
          </div>
        </div>
      )}

      {/* Global Smart Search Modal */}
      <SmartSearchModal open={searchOpen} onClose={() => setSearchOpen(false)} />

      {/* Toast Notifications */}
      {toasts.length > 0 && (
        <div className="fixed bottom-20 lg:bottom-6 right-4 z-50 flex flex-col gap-2 max-w-sm w-[calc(100%-2rem)] sm:w-auto">
          {toasts.map((toast) => (
            <div
              key={toast.id}
              role="status"
              className={`px-4 py-3 rounded-xl shadow-lg border text-sm font-medium flex items-center justify-between gap-3 ${
                toast.type === 'success'
                  ? 'bg-emerald-900 text-white border-emerald-800'
                  : toast.type === 'error'
                    ? 'bg-red-900 text-white border-red-800'
                    : 'bg-slate-900 text-white border-slate-800'
              }`}
            >
              <span>{toast.text}</span>
              <button
                type="button"
                aria-label="Dismiss notification"
                onClick={() => dismissToast(toast.id)}
                className="text-white/70 hover:text-white shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

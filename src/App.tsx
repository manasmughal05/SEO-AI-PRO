import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  Bell,
  CheckCircle2,
  ChevronDown,
  Compass,
  Cpu,
  FileBarChart,
  FileSearch,
  Globe,
  KeyRound,
  LayoutDashboard,
  Link2,
  Loader2,
  LogOut,
  Menu,
  MessageSquareText,
  Moon,
  SearchCheck,
  Settings,
  ShieldCheck,
  Sun,
  UserCircle,
  X,
} from 'lucide-react';
import { AuthPage } from './components/AuthPage';
import { AuditsView, UrlAnalysisView } from './components/views/AuditsAndUrlsView';
import { ExternalCheckersView } from './components/views/ExternalCheckersView';
import { IntelligenceModuleView } from './components/views/IntelligenceModulesView';
import { KeywordsView, SeoIssuesView } from './components/views/KeywordsAndIssuesView';
import { MyWebsitesView } from './components/views/MyWebsitesView';
import { OverviewDashboard } from './components/views/OverviewDashboard';
import { ReportsView } from './components/views/ReportsView';
import {
  NotificationsView,
  ProfileView,
  SettingsView,
} from './components/views/WorkspaceViews';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { apiRequest } from './lib/api';
import {
  broadcastAuditSync,
  buildSectionUrl,
  parseInitialRoute,
  subscribeAuditSync,
} from './lib/sync';
import { DashboardData, NavSection, NotificationRecord } from './types/seo';

interface NavGroup {
  label: string;
  items: Array<{
    id: NavSection;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }>;
}

const NAV_GROUPS: NavGroup[] = [
  {
    label: 'Core',
    items: [
      { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
      { id: 'websites', label: 'My Websites', icon: Globe },
    ],
  },
  {
    label: 'Diagnostics',
    items: [
      { id: 'audits', label: 'SEO Audits', icon: Activity },
      { id: 'urls', label: 'URL Analysis', icon: FileSearch },
      { id: 'keywords', label: 'Keywords', icon: KeyRound },
      { id: 'issues', label: 'SEO Issues', icon: AlertTriangle },
    ],
  },
  {
    label: 'Intelligence Modules',
    items: [
      { id: 'seo', label: '1. SEO Analysis', icon: SearchCheck },
      { id: 'aeo', label: '2. AEO Analysis', icon: MessageSquareText },
      { id: 'aio', label: '3. AIO Analysis', icon: Cpu },
      { id: 'geo', label: '4. GEO Analysis', icon: Compass },
      { id: 'eeat', label: '5. E-E-A-T Analysis', icon: ShieldCheck },
      { id: 'connectors', label: '5-Website Connector', icon: Link2 },
    ],
  },
  {
    label: 'Workspace',
    items: [
      { id: 'reports', label: 'Reports', icon: FileBarChart },
      { id: 'notifications', label: 'Notifications', icon: Bell },
      { id: 'settings', label: 'Settings', icon: Settings },
      { id: 'profile', label: 'Account & Profile', icon: UserCircle },
    ],
  },
];

const SECTION_LABELS: Record<NavSection, string> = {
  dashboard: 'Dashboard',
  websites: 'My Websites',
  audits: 'SEO Audits',
  urls: 'URL Analysis',
  keywords: 'Keywords',
  issues: 'SEO Issues',
  seo: '1. SEO Analysis',
  aeo: '2. AEO Analysis',
  aio: '3. AIO Analysis',
  geo: '4. GEO Analysis',
  eeat: '5. E-E-A-T Analysis',
  connectors: '5-Website Connector',
  reports: 'Reports',
  notifications: 'Notifications',
  settings: 'Settings',
  profile: 'Account & Profile',
};

function DashboardShell({
  isDark,
  onSetTheme,
}: {
  isDark: boolean;
  onSetTheme: (dark: boolean) => void;
}) {
  const { sessionData, authConfig, resendVerificationEmail, logout } = useAuth();
  const initialRoute = React.useMemo(() => parseInitialRoute(), []);
  const [activeSection, setActiveSection] = useState<NavSection>(initialRoute.section);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [selectedWebsiteId, setSelectedWebsiteId] = useState<number | null>(
    initialRoute.websiteIdParam
  );
  const [activeUrlParam, setActiveUrlParam] = useState<string | null>(initialRoute.urlParam);
  const [navHistory, setNavHistory] = useState<
    Array<{ section: NavSection; url: string | null; websiteId: number | null }>
  >([
    {
      section: initialRoute.section,
      url: initialRoute.urlParam,
      websiteId: initialRoute.websiteIdParam,
    },
  ]);
  const [navIndex, setNavIndex] = useState(0);
  const [syncVersion, setSyncVersion] = useState(0);
  const [dashboardData, setDashboardData] = useState<DashboardData | null>(null);
  const [loadingDashboard, setLoadingDashboard] = useState(true);
  const [scanningWebsiteId, setScanningWebsiteId] = useState<number | null>(null);
  const [fastAnalyzing, setFastAnalyzing] = useState(false);
  const [analyzeError, setAnalyzeError] = useState<string | null>(null);
  const [unreadCount, setUnreadCount] = useState(0);
  const [bannerMsg, setBannerMsg] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [selectedReportId, setSelectedReportId] = useState<number | null>(null);

  const user = sessionData?.user;
  const accountMenuRef = useRef<HTMLDivElement | null>(null);
  const selectedWebsiteIdRef = useRef<number | null>(selectedWebsiteId);
  selectedWebsiteIdRef.current = selectedWebsiteId;
  const navIndexRef = useRef(navIndex);
  navIndexRef.current = navIndex;
  const dashboardInFlightRef = useRef<Promise<void> | null>(null);
  const lastDashboardFetchRef = useRef<{ key: string; at: number } | null>(null);

  const loadDashboard = useCallback(
    async (opts?: { force?: boolean; websiteIdOverride?: number | null }) => {
      const targetSiteId =
        opts?.websiteIdOverride !== undefined ? opts.websiteIdOverride : selectedWebsiteId;
      const key = String(targetSiteId ?? 'all');
      const now = Date.now();

      if (
        !opts?.force &&
        lastDashboardFetchRef.current &&
        lastDashboardFetchRef.current.key === key &&
        now - lastDashboardFetchRef.current.at < 800
      ) {
        return dashboardInFlightRef.current ?? Promise.resolve();
      }

      if (dashboardInFlightRef.current && lastDashboardFetchRef.current?.key === key) {
        return dashboardInFlightRef.current;
      }

      lastDashboardFetchRef.current = { key, at: now };
      setLoadingDashboard(true);

      const currentKey = key;
      const run = (async () => {
        try {
          const qs = targetSiteId ? `?websiteId=${targetSiteId}` : '';
          const [dash, notifs] = await Promise.all([
            apiRequest<DashboardData>(`/api/dashboard${qs}`),
            apiRequest<NotificationRecord[]>('/api/notifications'),
          ]);
          setDashboardData(dash);
          setUnreadCount(notifs.filter((n) => !n.isRead).length);
          setActionError(null);
        } catch (err) {
          console.error('Failed to load dashboard:', err);
          setActionError(err instanceof Error ? err.message : 'Failed to load workspace data.');
        } finally {
          setLoadingDashboard(false);
          if (lastDashboardFetchRef.current?.key === currentKey) {
            dashboardInFlightRef.current = null;
          }
        }
      })();

      dashboardInFlightRef.current = run;
      return run;
    },
    [selectedWebsiteId]
  );

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  useEffect(() => {
    document.title = `${SECTION_LABELS[activeSection]} — SEO AI PRO`;
  }, [activeSection]);

  useEffect(() => {
    try {
      window.history.replaceState(
        {
          stackIndex: 0,
          section: initialRoute.section,
          url: initialRoute.urlParam,
          websiteId: initialRoute.websiteIdParam,
        },
        '',
        window.location.href
      );
    } catch {
      // ignore history replace errors
    }
  }, [initialRoute.section, initialRoute.urlParam, initialRoute.websiteIdParam]);

  useEffect(() => {
    const handlePop = (e: PopStateEvent) => {
      const state = e.state as {
        stackIndex?: number;
        section?: NavSection;
        url?: string | null;
        websiteId?: number | null;
      } | null;
      const parsed = parseInitialRoute();
      const targetSection = state?.section ?? parsed.section;
      const targetUrl = state?.url !== undefined ? state.url : parsed.urlParam;
      const targetWebsiteId =
        state?.websiteId !== undefined ? state.websiteId : parsed.websiteIdParam;

      setActiveSection(targetSection);
      if (targetWebsiteId !== undefined) setSelectedWebsiteId(targetWebsiteId);
      setActiveUrlParam(targetUrl);
      setAccountMenuOpen(false);
      setMobileMenuOpen(false);
      if (typeof state?.stackIndex === 'number' && state.stackIndex >= 0) {
        setNavIndex(state.stackIndex);
      } else {
        setNavIndex((idx) => Math.max(0, idx - 1));
      }
    };
    window.addEventListener('popstate', handlePop);
    return () => window.removeEventListener('popstate', handlePop);
  }, []);

  useEffect(() => {
    if (!accountMenuOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (accountMenuRef.current && !accountMenuRef.current.contains(e.target as Node)) {
        setAccountMenuOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setAccountMenuOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [accountMenuOpen]);

  useEffect(() => {
    return subscribeAuditSync((evt) => {
      const sameWebsite = evt.websiteId === selectedWebsiteIdRef.current;
      if (evt.websiteId) {
        setSelectedWebsiteId(evt.websiteId);
      }
      if (evt.url) {
        setActiveUrlParam(evt.url);
      }
      setSyncVersion((v) => v + 1);
      if (sameWebsite) {
        void loadDashboard({ force: true, websiteIdOverride: evt.websiteId });
      }
    });
  }, [loadDashboard]);

  useEffect(() => {
    if (sessionData?.profile?.themePreference) {
      onSetTheme(sessionData.profile.themePreference === 'dark');
    }
  }, [sessionData?.profile?.themePreference]);

  const handleFastAnalyze = async (targetUrl: string) => {
    setAnalyzeError(null);
    setActionError(null);
    setBannerMsg(null);
    setFastAnalyzing(true);
    try {
      const res = await apiRequest<{
        audit: { id: number; overallScore: number; pagesCrawled: number };
        website: { id: number; domain: string; url: string };
      }>('/api/audits/fast-analyze', {
        method: 'POST',
        body: JSON.stringify({ url: targetUrl }),
      });
      setSelectedWebsiteId(res.website.id);
      setActiveUrlParam(res.website.url);
      setSyncVersion((v) => v + 1);
      broadcastAuditSync({
        websiteId: res.website.id,
        auditId: res.audit.id,
        url: res.website.url,
      });
      await loadDashboard({ force: true, websiteIdOverride: res.website.id });
    } catch (err) {
      setAnalyzeError(err instanceof Error ? err.message : 'Website analysis failed.');
    } finally {
      setFastAnalyzing(false);
    }
  };

  const handleQuickRescan = async (websiteId: number) => {
    setActionError(null);
    setBannerMsg(null);
    setScanningWebsiteId(websiteId);
    try {
      const res = await apiRequest<{
        audit: { id: number; overallScore: number; pagesCrawled: number };
        website: { id: number; domain: string; url: string };
      }>('/api/audits/fast-analyze', {
        method: 'POST',
        body: JSON.stringify({ websiteId }),
      });
      setBannerMsg(
        `Analysis complete for ${res.website.domain} — Overall Score: ${res.audit.overallScore}/100.`
      );
      setSelectedWebsiteId(res.website.id);
      setActiveUrlParam(res.website.url);
      setSyncVersion((v) => v + 1);
      broadcastAuditSync({
        websiteId: res.website.id,
        auditId: res.audit.id,
        url: res.website.url,
      });
      await loadDashboard({ force: true, websiteIdOverride: res.website.id });
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Website recheck failed.');
    } finally {
      setScanningWebsiteId(null);
    }
  };

  const navigate = (
    section: NavSection,
    opts?: { url?: string | null; websiteId?: number | null }
  ) => {
    const nextUrl = opts?.url !== undefined ? opts.url : activeUrlParam;
    const nextWebsiteId = opts?.websiteId !== undefined ? opts.websiteId : selectedWebsiteId;
    const unchanged =
      section === activeSection &&
      nextUrl === activeUrlParam &&
      nextWebsiteId === selectedWebsiteId;

    if (opts?.url !== undefined) setActiveUrlParam(opts.url);
    if (opts?.websiteId !== undefined) setSelectedWebsiteId(opts.websiteId);
    setActiveSection(section);
    setMobileMenuOpen(false);
    setAccountMenuOpen(false);

    if (unchanged) return;

    const currentSlice = navHistory.slice(0, navIndexRef.current + 1);
    const nextStack = [
      ...currentSlice,
      { section, url: nextUrl, websiteId: nextWebsiteId },
    ].slice(-30);
    const nextIdx = nextStack.length - 1;
    setNavHistory(nextStack);
    setNavIndex(nextIdx);

    try {
      const targetHref = buildSectionUrl(section, {
        url: nextUrl,
        websiteId: nextWebsiteId,
      });
      window.history.pushState(
        {
          stackIndex: nextIdx,
          section,
          url: nextUrl,
          websiteId: nextWebsiteId,
        },
        '',
        targetHref
      );
    } catch {
      // ignore history errors
    }
  };

  const canGoBack = navIndex > 0 || activeSection !== 'dashboard';
  const previousSnapshot = navIndex > 0 ? navHistory[navIndex - 1] : null;
  const previousLabel = previousSnapshot
    ? SECTION_LABELS[previousSnapshot.section]
    : activeSection !== 'dashboard'
      ? SECTION_LABELS.dashboard
      : null;

  const handleBack = () => {
    setMobileMenuOpen(false);
    setAccountMenuOpen(false);
    if (navIndex > 0) {
      try {
        window.history.back();
        return;
      } catch {
        // fallback below if history.back fails
      }
      const prev = navHistory[navIndex - 1];
      if (prev) {
        setNavIndex(navIndex - 1);
        setActiveSection(prev.section);
        setActiveUrlParam(prev.url);
        setSelectedWebsiteId(prev.websiteId);
        return;
      }
    }
    if (activeSection !== 'dashboard') {
      const targetHref = buildSectionUrl('dashboard', {
        url: activeUrlParam,
        websiteId: selectedWebsiteId,
      });
      setActiveSection('dashboard');
      setNavHistory([
        { section: 'dashboard', url: activeUrlParam, websiteId: selectedWebsiteId },
      ]);
      setNavIndex(0);
      try {
        window.history.replaceState(
          {
            stackIndex: 0,
            section: 'dashboard',
            url: activeUrlParam,
            websiteId: selectedWebsiteId,
          },
          '',
          targetHref
        );
      } catch {
        // ignore history errors
      }
    }
  };

  const handleLogout = async () => {
    setSigningOut(true);
    setAccountMenuOpen(false);
    setMobileMenuOpen(false);
    try {
      await logout();
    } finally {
      setSigningOut(false);
    }
  };

  const websites = dashboardData?.websites ?? [];

  const SidebarContent = (
    <div className="flex flex-col h-full">
      <div className="h-16 px-5 border-b border-slate-200 dark:border-slate-800/80 flex items-center justify-between shrink-0">
        <button
          type="button"
          onClick={() => navigate('dashboard')}
          className="flex items-center gap-2.5 whitespace-nowrap"
        >
          <div className="w-8 h-8 rounded-lg bg-blue-600 flex items-center justify-center text-white font-display font-bold text-sm">
            S
          </div>
          <span className="font-display font-bold text-base tracking-tight text-slate-900 dark:text-white">
            SEO AI PRO
          </span>
        </button>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          aria-label="Close navigation menu"
          className="lg:hidden p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
        {NAV_GROUPS.map((group) => (
          <div key={group.label}>
            <div className="px-3 mb-1.5 text-[11px] font-medium tracking-wider uppercase text-slate-400 dark:text-slate-500">
              {group.label}
            </div>
            <div className="space-y-0.5">
              {group.items.map((item) => {
                const Icon = item.icon;
                const active = activeSection === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => navigate(item.id)}
                    className={`w-full flex items-center justify-between gap-2.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-blue-600 text-white'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 truncate">
                      <Icon className="w-4 h-4 shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </span>
                    {item.id === 'notifications' && unreadCount > 0 && (
                      <span
                        className={`font-mono tabular-nums text-[11px] ${
                          active ? 'text-blue-100' : 'text-blue-600 dark:text-blue-400'
                        }`}
                      >
                        {unreadCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      <div className="p-3.5 border-t border-slate-200 dark:border-slate-800/80 shrink-0 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => navigate('profile')}
          className="flex-1 min-w-0 flex items-center gap-2.5 text-left rounded-lg p-1.5 hover:bg-slate-100 dark:hover:bg-slate-800/70 transition-colors"
        >
          <div className="w-8 h-8 rounded-lg bg-slate-200 dark:bg-slate-800 flex items-center justify-center text-xs font-bold text-slate-700 dark:text-slate-200 shrink-0">
            {(user?.displayName || user?.email || 'U')[0].toUpperCase()}
          </div>
          <div className="min-w-0">
            <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">
              {user?.displayName || 'Workspace User'}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              {user?.email}
            </div>
          </div>
        </button>
        <button
          type="button"
          disabled={signingOut}
          onClick={handleLogout}
          title="Sign Out"
          aria-label="Sign out of workspace"
          className="p-2 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:border-red-300 dark:hover:border-red-900/60 hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors shrink-0 disabled:opacity-50"
        >
          {signingOut ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <LogOut className="w-4 h-4" />
          )}
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-[#070B14] text-slate-900 dark:text-slate-100 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 border-r border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0A101E] sticky top-0 h-screen">
        {SidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/60 backdrop-blur-xs"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative w-72 max-w-[85vw] bg-white dark:bg-[#0A101E] border-r border-slate-200 dark:border-slate-800 h-full z-10">
            {SidebarContent}
          </aside>
        </div>
      )}

      {/* Main Column */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-16 px-4 sm:px-6 border-b border-slate-200 dark:border-slate-800/80 bg-white/90 dark:bg-[#0A101E]/90 backdrop-blur-sm sticky top-0 z-30 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200"
            >
              <Menu className="w-4 h-4" />
            </button>

            {canGoBack && (
              <button
                type="button"
                onClick={handleBack}
                title={previousLabel ? `Back to ${previousLabel}` : 'Back to Dashboard'}
                aria-label={previousLabel ? `Go back to ${previousLabel}` : 'Go back'}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#080D1A] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 hover:border-slate-300 dark:hover:border-slate-700 text-xs font-medium transition-colors whitespace-nowrap shrink-0"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Back</span>
              </button>
            )}

            <div className="flex items-center gap-2 text-sm truncate">
              <span className="text-slate-400 dark:text-slate-500 hidden sm:inline">
                SEO AI PRO
              </span>
              <span className="text-slate-300 dark:text-slate-700 hidden sm:inline">/</span>
              <h1 className="font-display font-semibold text-slate-900 dark:text-white truncate">
                {SECTION_LABELS[activeSection]}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {websites.length > 0 && (
              <select
                value={selectedWebsiteId ?? ''}
                onChange={(e) => {
                  const nextId = e.target.value ? Number(e.target.value) : null;
                  setSelectedWebsiteId(nextId);
                  const matched = nextId ? websites.find((w) => w.id === nextId) : null;
                  setActiveUrlParam(matched ? matched.url : null);
                }}
                aria-label="Filter workspace by website"
                className="hidden md:block max-w-[175px] px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#080D1A] text-slate-800 dark:text-slate-200 truncate"
              >
                <option value="">All Websites ({websites.length})</option>
                {websites.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.domain}
                  </option>
                ))}
              </select>
            )}

            <button
              type="button"
              onClick={() => onSetTheme(!isDark)}
              aria-label="Toggle light or dark theme"
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            {/* Professional Header Account Menu & Logout */}
            <div className="relative" ref={accountMenuRef}>
              <button
                type="button"
                onClick={() => setAccountMenuOpen((o) => !o)}
                aria-haspopup="menu"
                aria-expanded={accountMenuOpen}
                aria-label="Open account menu"
                className="inline-flex items-center gap-2 pl-1.5 pr-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#080D1A] hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium text-slate-800 dark:text-slate-200 transition-colors whitespace-nowrap"
              >
                <div className="w-6 h-6 rounded-md bg-blue-600 text-white flex items-center justify-center text-[11px] font-bold shrink-0">
                  {(user?.displayName || user?.email || 'U')[0].toUpperCase()}
                </div>
                <span className="hidden lg:inline max-w-[110px] truncate">
                  {user?.displayName || user?.email?.split('@')[0] || 'Account'}
                </span>
                <ChevronDown
                  className={`w-3.5 h-3.5 text-slate-400 transition-transform ${
                    accountMenuOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {accountMenuOpen && (
                <div
                  role="menu"
                  aria-label="Account actions"
                  className="absolute right-0 mt-2 w-64 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1424] shadow-xl shadow-slate-950/20 py-2 z-50"
                >
                  <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                        {user?.displayName || 'Workspace User'}
                      </span>
                      {user?.emailVerified && (
                        <CheckCircle2
                          className="w-3.5 h-3.5 text-emerald-500 shrink-0"
                          aria-label="Verified account"
                        />
                      )}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                      {user?.email}
                    </div>
                    <div className="text-[11px] font-mono text-blue-600 dark:text-blue-400 mt-1">
                      Plan: {(sessionData?.plan?.planTier || 'free').toUpperCase()}
                    </div>
                  </div>

                  <div className="py-1">
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => navigate('profile')}
                      className="w-full px-4 py-2 text-left text-xs text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800/70 flex items-center gap-2.5 transition-colors"
                    >
                      <UserCircle className="w-4 h-4 text-slate-400" />
                      <span>Account &amp; Profile</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => navigate('settings')}
                      className="w-full px-4 py-2 text-left text-xs text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800/70 flex items-center gap-2.5 transition-colors"
                    >
                      <Settings className="w-4 h-4 text-slate-400" />
                      <span>Workspace Settings</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => navigate('notifications')}
                      className="w-full px-4 py-2 text-left text-xs text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800/70 flex items-center justify-between transition-colors"
                    >
                      <span className="flex items-center gap-2.5">
                        <Bell className="w-4 h-4 text-slate-400" />
                        <span>Notifications</span>
                      </span>
                      {unreadCount > 0 && (
                        <span className="font-mono text-[11px] font-semibold text-blue-600 dark:text-blue-400">
                          {unreadCount}
                        </span>
                      )}
                    </button>
                  </div>

                  <div className="pt-1 mt-1 border-t border-slate-200 dark:border-slate-800">
                    <button
                      type="button"
                      role="menuitem"
                      disabled={signingOut}
                      onClick={handleLogout}
                      className="w-full px-4 py-2 text-left text-xs font-semibold text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 flex items-center gap-2.5 transition-colors disabled:opacity-50"
                    >
                      {signingOut ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <LogOut className="w-4 h-4" />
                      )}
                      <span>{signingOut ? 'Signing out...' : 'Sign Out'}</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        {user && !user.emailVerified && authConfig.emailDeliveryConfigured && (
          <div className="px-4 sm:px-6 py-2.5 bg-amber-50 dark:bg-amber-950/30 border-b border-amber-200 dark:border-amber-900/50 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-800 dark:text-amber-200">
            <span>
              Your email ({user.email}) is pending verification. Enter your verification code in
              Account & Profile.
            </span>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={async () => {
                  try {
                    await resendVerificationEmail();
                    setBannerMsg('Verification email resent.');
                  } catch (e) {
                    setActionError(e instanceof Error ? e.message : 'Failed to send email.');
                  }
                }}
                className="font-semibold underline"
              >
                Resend Code
              </button>
              <button
                type="button"
                onClick={() => navigate('profile')}
                className="font-semibold underline"
              >
                Verify Now
              </button>
            </div>
          </div>
        )}

        {bannerMsg && (
          <div className="mx-4 sm:mx-6 mt-4 rounded-lg border border-emerald-300 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 px-4 py-2.5 text-xs text-emerald-700 dark:text-emerald-300 flex items-center justify-between">
            <span>{bannerMsg}</span>
            <button type="button" onClick={() => setBannerMsg(null)} className="underline">
              Dismiss
            </button>
          </div>
        )}

        {actionError && (
          <div className="mx-4 sm:mx-6 mt-4 rounded-lg border border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/40 px-4 py-2.5 text-xs text-red-700 dark:text-red-300 flex items-center justify-between">
            <span>{actionError}</span>
            <button type="button" onClick={() => setActionError(null)} className="underline">
              Dismiss
            </button>
          </div>
        )}

        <main className="flex-1 p-4 sm:p-6 max-w-[1440px] w-full mx-auto">
          {activeSection === 'dashboard' && (
            <OverviewDashboard
              data={dashboardData}
              loading={loadingDashboard}
              fastAnalyzing={fastAnalyzing}
              analyzeError={analyzeError}
              onFastAnalyze={handleFastAnalyze}
              onNavigate={navigate}
              onOpenReport={(reportId) => {
                setSelectedReportId(reportId);
                navigate('reports');
              }}
            />
          )}

          {activeSection === 'websites' && (
            <MyWebsitesView
              websites={websites}
              scanningId={scanningWebsiteId}
              onRefresh={loadDashboard}
              onScanWebsite={handleQuickRescan}
              onSelectWebsite={(id, nav) => {
                setSelectedWebsiteId(id);
                if (nav) navigate(nav);
              }}
            />
          )}

          {activeSection === 'audits' && (
            <AuditsView
              audits={dashboardData?.recentAudits ?? []}
              websites={websites}
              onStartScan={() => navigate('dashboard')}
            />
          )}

          {activeSection === 'urls' && (
            <UrlAnalysisView selectedWebsiteId={selectedWebsiteId} />
          )}

          {activeSection === 'keywords' && (
            <KeywordsView websites={websites} selectedWebsiteId={selectedWebsiteId} />
          )}

          {activeSection === 'issues' && (
            <SeoIssuesView selectedWebsiteId={selectedWebsiteId} />
          )}

          {(activeSection === 'seo' ||
            activeSection === 'aeo' ||
            activeSection === 'aio' ||
            activeSection === 'geo' ||
            activeSection === 'eeat') && (
            <IntelligenceModuleView
              pillar={activeSection}
              selectedWebsiteId={selectedWebsiteId}
              initialUrl={activeUrlParam}
              syncVersion={syncVersion}
              onSelectPillar={(next, urlOverride, siteIdOverride) =>
                navigate(next, {
                  url: urlOverride !== undefined ? urlOverride : activeUrlParam,
                  websiteId: siteIdOverride !== undefined ? siteIdOverride : selectedWebsiteId,
                })
              }
              onSyncComplete={async (websiteId, testedUrl, auditId) => {
                setSelectedWebsiteId(websiteId);
                setActiveUrlParam(testedUrl);
                setSyncVersion((v) => v + 1);
                broadcastAuditSync({
                  websiteId,
                  auditId: auditId ?? null,
                  url: testedUrl,
                });
                await loadDashboard({ force: true, websiteIdOverride: websiteId });
              }}
              onNavigateDashboard={() => navigate('dashboard')}
              onOpenReport={(reportId) => {
                setSelectedReportId(reportId);
                navigate('reports');
              }}
            />
          )}

          {activeSection === 'connectors' && (
            <ExternalCheckersView
              onSynced={async (websiteId, testedUrl, auditId) => {
                setSelectedWebsiteId(websiteId);
                setActiveUrlParam(testedUrl);
                setSyncVersion((v) => v + 1);
                broadcastAuditSync({
                  websiteId,
                  auditId: auditId ?? null,
                  url: testedUrl,
                });
                await loadDashboard({ force: true, websiteIdOverride: websiteId });
              }}
              onOpenReport={(reportId) => {
                setSelectedReportId(reportId);
                navigate('reports');
              }}
            />
          )}

          {activeSection === 'reports' && (
            <ReportsView
              selectedWebsiteId={selectedWebsiteId}
              initialReportId={selectedReportId}
              onClearInitialReport={() => setSelectedReportId(null)}
            />
          )}

          {activeSection === 'notifications' && (
            <NotificationsView onUnreadChange={setUnreadCount} />
          )}

          {activeSection === 'settings' && (
            <SettingsView isDark={isDark} onSetTheme={onSetTheme} />
          )}

          {activeSection === 'profile' && <ProfileView />}
        </main>
      </div>
    </div>
  );
}

function AppContent() {
  const { isAuthenticated, loading } = useAuth();
  const [isDark, setIsDark] = useState(true);

  const applyTheme = useCallback((dark: boolean) => {
    setIsDark(dark);
    const root = document.documentElement;
    if (dark) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, []);

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-[#070B14] flex items-center justify-center">
        <div className="flex items-center gap-3 text-sm text-slate-600 dark:text-slate-300">
          <Loader2 className="w-5 h-5 text-blue-600 animate-spin" />
          <span>Loading SEO AI PRO...</span>
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return <AuthPage isDark={isDark} onToggleTheme={() => applyTheme(!isDark)} />;
  }

  return <DashboardShell isDark={isDark} onSetTheme={applyTheme} />;
}

export default function App() {
  useEffect(() => {
    const origin = window.location.origin.replace(/\/+$/, '');
    const pageUrl = `${origin}${window.location.pathname === '/' ? '/' : window.location.pathname}`;
    const canonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (canonical && (!canonical.href || canonical.getAttribute('href')?.startsWith('/') || canonical.href.includes('__CANONICAL_ORIGIN__'))) {
      canonical.href = pageUrl;
    }
    const ogUrl = document.querySelector<HTMLMetaElement>('meta[property="og:url"]');
    if (ogUrl && (!ogUrl.content || ogUrl.content.startsWith('/') || ogUrl.content.includes('__CANONICAL_ORIGIN__'))) {
      ogUrl.content = pageUrl;
    }
    const ogImage = document.querySelector<HTMLMetaElement>('meta[property="og:image"]');
    if (ogImage && (!ogImage.content || ogImage.content.startsWith('/') || ogImage.content.includes('__CANONICAL_ORIGIN__'))) {
      ogImage.content = `${origin}/og-image.jpg`;
    }
    const twImage = document.querySelector<HTMLMetaElement>('meta[name="twitter:image"]');
    if (twImage && (!twImage.content || twImage.content.startsWith('/') || twImage.content.includes('__CANONICAL_ORIGIN__'))) {
      twImage.content = `${origin}/og-image.jpg`;
    }
  }, []);

  return (
    <AuthProvider>
      <AppContent />
    </AuthProvider>
  );
}

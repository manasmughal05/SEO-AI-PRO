import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Bell,
  Check,
  CheckCircle2,
  KeyRound,
  LogOut,
  Mail,
  ShieldCheck,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { apiRequest } from '../../lib/api';
import { NotificationRecord, SessionData } from '../../types/seo';

export function NotificationsView({ onUnreadChange }: { onUnreadChange: (count: number) => void }) {
  const [items, setItems] = useState<NotificationRecord[]>([]);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    try {
      const rows = await apiRequest<NotificationRecord[]>('/api/notifications');
      setItems(rows);
      onUnreadChange(rows.filter((n) => !n.isRead).length);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const markRead = async (id: number) => {
    try {
      const updated = await apiRequest<NotificationRecord>(`/api/notifications/${id}/read`, {
        method: 'PATCH',
      });
      const next = items.map((n) => (n.id === id ? updated : n));
      setItems(next);
      onUnreadChange(next.filter((n) => !n.isRead).length);
    } catch (err) {
      console.error(err);
    }
  };

  const markAllRead = async () => {
    try {
      await apiRequest('/api/notifications/read-all', { method: 'POST' });
      const next = items.map((n) => ({ ...n, isRead: true }));
      setItems(next);
      onUnreadChange(0);
    } catch (err) {
      console.error(err);
    }
  };

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0D1424] p-6">
      <div className="flex items-center justify-between gap-4 mb-5">
        <div>
          <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
            Notifications
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Audit completion alerts, crawl error notices, and critical issue warnings.
          </p>
        </div>
        {items.some((n) => !n.isRead) && (
          <button
            type="button"
            onClick={markAllRead}
            className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            Mark All Read
          </button>
        )}
      </div>

      {loading ? (
        <div className="h-32 rounded-lg bg-slate-100 dark:bg-slate-800/40 animate-pulse" />
      ) : items.length === 0 ? (
        <div className="border border-dashed border-slate-200 dark:border-slate-800 rounded-lg p-10 text-center">
          <Bell className="w-7 h-7 text-slate-400 mx-auto mb-2" />
          <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
            No notifications yet
          </p>
        </div>
      ) : (
        <div className="divide-y divide-slate-100 dark:divide-slate-800/60">
          {items.map((n) => (
            <div
              key={n.id}
              className={`py-4 flex items-start justify-between gap-4 ${
                !n.isRead ? 'opacity-100' : 'opacity-70'
              }`}
            >
              <div className="min-w-0">
                <div className="text-xs font-semibold text-slate-900 dark:text-white">
                  {n.title}
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">{n.message}</p>
                <div className="text-[11px] font-mono text-slate-400 mt-1">
                  {new Date(n.createdAt).toLocaleString()}
                </div>
              </div>
              {!n.isRead && (
                <button
                  type="button"
                  onClick={() => markRead(n.id)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
                >
                  <Check className="w-3 h-3" />
                  <span>Read</span>
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function SettingsView({
  isDark,
  onSetTheme,
}: {
  isDark: boolean;
  onSetTheme: (dark: boolean) => void;
}) {
  const { sessionData, refreshSession } = useAuth();
  const [crawlLimit, setCrawlLimit] = useState(sessionData?.profile?.defaultCrawlLimit ?? 10);
  const [emailNotifications, setEmailNotifications] = useState(
    sessionData?.profile?.emailNotifications ?? true
  );
  const [weeklyDigest, setWeeklyDigest] = useState(sessionData?.profile?.weeklyDigest ?? false);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setMsg(null);
    setErr(null);
    try {
      await apiRequest<SessionData>('/api/profile', {
        method: 'PUT',
        body: JSON.stringify({
          defaultCrawlLimit: crawlLimit,
          themePreference: isDark ? 'dark' : 'light',
          emailNotifications,
          weeklyDigest,
        }),
      });
      await refreshSession();
      setMsg('Workspace settings saved to PostgreSQL.');
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Failed to save settings.');
    } finally {
      setSaving(false);
    }
  };

  const plan = sessionData?.plan;

  return (
    <div className="space-y-6 max-w-3xl">
      <div className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0D1424] p-6">
        <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
          Crawler & Workspace Settings
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 mb-5">
          Configure default crawl behavior, color appearance, and alert preferences.
        </p>

        {msg && (
          <div className="mb-4 rounded-lg border border-emerald-300 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/40 p-3 text-xs text-emerald-700 dark:text-emerald-300">
            {msg}
          </div>
        )}
        {err && (
          <div className="mb-4 rounded-lg border border-red-300 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 p-3 text-xs text-red-700 dark:text-red-300">
            {err}
          </div>
        )}

        <form onSubmit={handleSave} className="space-y-5">
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Default Pages Per Scan (1–20)
            </label>
            <input
              type="number"
              min={1}
              max={20}
              value={crawlLimit}
              onChange={(e) => setCrawlLimit(Math.max(1, Math.min(20, Number(e.target.value) || 1)))}
              className="w-40 px-3 py-2 text-sm font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#080D1A]"
            />
          </div>

          <div>
            <div className="text-xs font-medium text-slate-700 dark:text-slate-300 mb-2">
              Interface Theme
            </div>
            <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#080D1A] border border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => onSetTheme(true)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md ${
                  isDark ? 'bg-blue-600 text-white' : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Dark Navy
              </button>
              <button
                type="button"
                onClick={() => onSetTheme(false)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md ${
                  !isDark ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-400'
                }`}
              >
                Light Mode
              </button>
            </div>
          </div>

          <div className="space-y-2.5 text-xs">
            <label className="flex items-center gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={emailNotifications}
                onChange={(e) => setEmailNotifications(e.target.checked)}
                className="rounded border-slate-300 dark:border-slate-700 text-blue-600"
              />
              <span>Log audit completion and critical issue notifications</span>
            </label>
            <label className="flex items-center gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={weeklyDigest}
                onChange={(e) => setWeeklyDigest(e.target.checked)}
                className="rounded border-slate-300 dark:border-slate-700 text-blue-600"
              />
              <span>Enable weekly SEO digest preference</span>
            </label>
          </div>

          <button
            type="submit"
            disabled={saving}
            className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium disabled:opacity-50"
          >
            {saving ? 'Saving...' : 'Save Settings'}
          </button>
        </form>
      </div>

      {plan && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0D1424] p-6">
          <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
            Subscription Plan & Quota
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mt-4 text-xs">
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#080D1A] border border-slate-200 dark:border-slate-800">
              <div className="text-slate-500 dark:text-slate-400">Active Tier</div>
              <div className="font-display font-bold text-base uppercase text-blue-600 dark:text-blue-400 mt-1">
                {plan.planTier} ({plan.status})
              </div>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#080D1A] border border-slate-200 dark:border-slate-800">
              <div className="text-slate-500 dark:text-slate-400">Monthly Scans Used</div>
              <div className="font-mono tabular-nums font-bold text-base mt-1">
                {plan.scansUsedThisMonth} / {plan.monthlyScanLimit}
              </div>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#080D1A] border border-slate-200 dark:border-slate-800">
              <div className="text-slate-500 dark:text-slate-400">Max Pages Per Scan</div>
              <div className="font-mono tabular-nums font-bold text-base mt-1">
                {plan.maxPagesPerScan} pages
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export function ProfileView() {
  const {
    sessionData,
    authConfig,
    refreshSession,
    resendVerificationEmail,
    verifyEmailCode,
    changePassword,
    logout,
  } = useAuth();

  const user = sessionData?.user;
  const [displayName, setDisplayName] = useState(user?.displayName ?? '');
  const [companyName, setCompanyName] = useState(sessionData?.profile?.companyName ?? '');
  const [jobTitle, setJobTitle] = useState(sessionData?.profile?.jobTitle ?? '');
  const [verificationCode, setVerificationCode] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleLogout = async () => {
    setSigningOut(true);
    try {
      await logout();
    } finally {
      setSigningOut(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setMessage(null);
    setError(null);
    try {
      await apiRequest('/api/profile', {
        method: 'PUT',
        body: JSON.stringify({ displayName, companyName, jobTitle }),
      });
      await refreshSession();
      setMessage('Account profile updated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update profile.');
    } finally {
      setSaving(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setMessage(null);
    try {
      const msg = await changePassword(currentPassword, newPassword);
      setMessage(msg);
      setCurrentPassword('');
      setNewPassword('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update password.');
    }
  };

  const handleSendVerification = async () => {
    setError(null);
    setMessage(null);
    try {
      await resendVerificationEmail();
      setMessage('Verification code sent to your email.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send verification email.');
    }
  };

  const handleVerifyCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setMessage(null);
    try {
      await verifyEmailCode(verificationCode);
      setVerificationCode('');
      setMessage('Email address verified.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Verification failed.');
    }
  };

  return (
    <div className="space-y-6 max-w-3xl">
      <div className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0D1424] p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
              Account & Profile
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              {user?.email} ·{' '}
              {user?.emailVerified ? (
                <span className="text-emerald-600 dark:text-emerald-400 inline-flex items-center gap-1">
                  <CheckCircle2 className="w-3.5 h-3.5" /> Email Verified
                </span>
              ) : (
                <span className="text-amber-600 dark:text-amber-400 inline-flex items-center gap-1">
                  <AlertCircle className="w-3.5 h-3.5" /> Email Pending Verification
                </span>
              )}
            </p>
          </div>

          <button
            type="button"
            disabled={signingOut}
            onClick={handleLogout}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-red-300 dark:border-red-900/60 bg-red-50/70 dark:bg-red-950/30 text-red-700 dark:text-red-300 hover:bg-red-100 dark:hover:bg-red-950/60 text-xs font-semibold transition-colors whitespace-nowrap disabled:opacity-60"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>{signingOut ? 'Signing out...' : 'Sign Out'}</span>
          </button>
        </div>

        {message && (
          <div className="mt-4 rounded-lg border border-emerald-300 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/40 p-3 text-xs text-emerald-700 dark:text-emerald-300">
            {message}
          </div>
        )}
        {error && (
          <div className="mt-4 rounded-lg border border-red-300 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 p-3 text-xs text-red-700 dark:text-red-300">
            {error}
          </div>
        )}

        <form onSubmit={handleSave} className="mt-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Full Name
              </label>
              <input
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#080D1A]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Company / Agency
              </label>
              <input
                type="text"
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
                placeholder="Growth Digital Ltd."
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#080D1A]"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Role / Job Title
            </label>
            <input
              type="text"
              value={jobTitle}
              onChange={(e) => setJobTitle(e.target.value)}
              placeholder="Head of Organic Search"
              className="w-full sm:w-1/2 px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#080D1A]"
            />
          </div>

          <button
            type="submit"
            disabled={saving}
            className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium disabled:opacity-50"
          >
            {saving ? 'Updating...' : 'Save Profile'}
          </button>
        </form>
      </div>

      {/* Email Verification */}
      {!user?.emailVerified && authConfig.emailDeliveryConfigured && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0D1424] p-6">
          <h3 className="font-display text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-blue-500" />
            <span>Verify Email Address</span>
          </h3>
          <form onSubmit={handleVerifyCode} className="mt-4 flex flex-wrap items-center gap-3">
            <input
              type="text"
              value={verificationCode}
              onChange={(e) => setVerificationCode(e.target.value)}
              placeholder="6-digit code"
              className="px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#080D1A]"
            />
            <button
              type="submit"
              className="px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium"
            >
              Verify Code
            </button>
            <button
              type="button"
              onClick={handleSendVerification}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <Mail className="w-3.5 h-3.5" />
              <span>Resend Code</span>
            </button>
          </form>
        </div>
      )}

      {/* Password Update */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0D1424] p-6">
        <h3 className="font-display text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
          <KeyRound className="w-4 h-4 text-blue-500" />
          <span>Update Password</span>
        </h3>
        <form onSubmit={handleChangePassword} className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-4">
          {user?.authProvider === 'email' && (
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Current Password
              </label>
              <input
                type="password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                required
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#080D1A]"
              />
            </div>
          )}
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              New Password (min 6 chars)
            </label>
            <input
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              required
              minLength={6}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#080D1A]"
            />
          </div>
          <div className="sm:col-span-2">
            <button
              type="submit"
              className="px-4 py-2 rounded-lg bg-slate-900 dark:bg-blue-600 hover:bg-slate-800 dark:hover:bg-blue-700 text-white text-xs font-medium"
            >
              Update Password
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

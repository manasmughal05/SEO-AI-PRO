import React, { useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  Globe,
  KeyRound,
  Layers,
  Lock,
  Mail,
  Moon,
  ShieldCheck,
  Sun,
  User,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';

interface AuthPageProps {
  isDark: boolean;
  onToggleTheme: () => void;
}

type AuthMode = 'login' | 'register' | 'reset';

export function AuthPage({ isDark, onToggleTheme }: AuthPageProps) {
  const {
    authConfig,
    signInWithGoogle,
    signInWithEmail,
    registerWithEmail,
    sendPasswordReset,
    completePasswordReset,
    authError,
    clearError,
  } = useAuth();

  const [mode, setMode] = useState<AuthMode>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [resetCode, setResetCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [resetStage, setResetStage] = useState<'request' | 'confirm'>('request');
  const [rememberMe, setRememberMe] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);

  const switchMode = (next: AuthMode) => {
    setMode(next);
    setLocalError(null);
    setStatusMessage(null);
    setResetStage('request');
    clearError();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    setStatusMessage(null);

    if (!email.trim()) {
      setLocalError('Please enter your email address.');
      return;
    }

    setSubmitting(true);
    try {
      if (mode === 'login') {
        if (!password) {
          setLocalError('Please enter your password.');
          setSubmitting(false);
          return;
        }
        await signInWithEmail(email, password, rememberMe);
      } else if (mode === 'register') {
        if (!name.trim()) {
          setLocalError('Please enter your full name.');
          setSubmitting(false);
          return;
        }
        if (password.length < 6) {
          setLocalError('Password must be at least 6 characters long.');
          setSubmitting(false);
          return;
        }
        await registerWithEmail(name, email, password, rememberMe);
      } else if (resetStage === 'request') {
        const msg = await sendPasswordReset(email);
        setStatusMessage(msg);
        setResetStage('confirm');
      } else {
        if (!resetCode.trim() || newPassword.length < 6) {
          setLocalError('Enter your reset code and a new password (min 6 characters).');
          setSubmitting(false);
          return;
        }
        const msg = await completePasswordReset(email, resetCode, newPassword);
        setStatusMessage(msg);
        setMode('login');
        setResetStage('request');
      }
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setLocalError(null);
    setStatusMessage(null);
    setSubmitting(true);
    try {
      await signInWithGoogle(rememberMe);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Google sign-in failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const displayedError = localError || authError;

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-[#070B14] text-slate-900 dark:text-slate-100 flex flex-col">
      <header className="w-full border-b border-slate-200 dark:border-slate-800/80 bg-white/80 dark:bg-[#0A101E]/80 backdrop-blur-sm">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          <div className="flex items-center gap-2.5 whitespace-nowrap shrink-0">
            <div className="w-8 h-8 rounded-lg bg-blue-600 flex items-center justify-center text-white font-display font-bold text-sm">
              S
            </div>
            <span className="font-display font-bold text-lg tracking-tight">SEO AI PRO</span>
          </div>
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label="Toggle color theme"
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-4 py-8 sm:py-12">
        <div className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
          {/* Left SaaS Overview Column */}
          <div className="lg:col-span-6 flex flex-col justify-between rounded-2xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0D1424] p-7 sm:p-9">
            <div>
              <p className="text-xs font-medium tracking-wider uppercase text-blue-600 dark:text-blue-400 mb-3">
                Enterprise Search Intelligence
              </p>
              <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white leading-tight [text-wrap:balance]">
                Audit websites across search, answer engines, and generative AI.
              </h1>
              <p className="mt-4 text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed">
                Crawl live URLs, validate robots.txt and XML sitemaps, diagnose technical issues,
                and export URL-by-URL PDF intelligence reports powered by real AI analysis.
              </p>

              <div className="mt-8 space-y-5 border-t border-slate-200 dark:border-slate-800/80 pt-6">
                <div className="flex items-start gap-3.5">
                  <Globe className="w-5 h-5 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
                  <div>
                    <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                      Live Website Crawler & Broken Link Detector
                    </h2>
                    <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
                      Inspects titles, meta tags, H1-H3 hierarchy, image alt coverage, canonicals,
                      mobile viewport, and HTTP response latency.
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-3.5">
                  <Layers className="w-5 h-5 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
                  <div>
                    <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                      5-Pillar Scoring: SEO · AEO · AIO · GEO · E-E-A-T
                    </h2>
                    <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
                      Dedicated analysis modules for featured snippets, entity clarity, citation
                      readiness, and trust signals.
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-3.5">
                  <ShieldCheck className="w-5 h-5 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
                  <div>
                    <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                      Actionable Remediation &amp; PDF Reporting
                    </h2>
                    <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
                      Review prioritized technical fixes grounded in your live crawl database and
                      export structured PDF audits per URL.
                    </p>
                  </div>
                </div>
              </div>
            </div>

            <div className="mt-8 pt-5 border-t border-slate-200 dark:border-slate-800/80 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
              <span>PostgreSQL Persistent Workspace</span>
              <span aria-hidden="true">·</span>
              <span>Encrypted Session Security</span>
            </div>
          </div>

          {/* Right Auth Form Column */}
          <div className="lg:col-span-6 rounded-2xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0D1424] p-7 sm:p-9 flex flex-col justify-center">
            <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#080D1A] border border-slate-200 dark:border-slate-800 mb-6">
              <button
                type="button"
                onClick={() => switchMode('login')}
                className={`flex-1 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  mode === 'login'
                    ? 'bg-white dark:bg-blue-600 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => switchMode('register')}
                className={`flex-1 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  mode === 'register'
                    ? 'bg-white dark:bg-blue-600 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Create Account
              </button>
              <button
                type="button"
                onClick={() => switchMode('reset')}
                className={`flex-1 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  mode === 'reset'
                    ? 'bg-white dark:bg-blue-600 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Reset Password
              </button>
            </div>

            <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
              {mode === 'login'
                ? 'Sign in to SEO AI PRO'
                : mode === 'register'
                  ? 'Create your SEO AI PRO workspace'
                  : 'Reset your password'}
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 mb-5">
              {mode === 'login'
                ? 'Access your saved websites, audits, and AI recommendations.'
                : mode === 'register'
                  ? 'Register directly with your email and password or continue with Google.'
                  : 'Request a reset code or confirm your new password.'}
            </p>

            {displayedError && (
              <div
                role="alert"
                className="mb-4 rounded-lg border border-red-300 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 p-3 flex items-start gap-2.5 text-xs text-red-700 dark:text-red-300"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <div>{displayedError}</div>
                  {mode === 'login' && displayedError.toLowerCase().includes('invalid email or password') && (
                    <button
                      type="button"
                      onClick={() => switchMode('register')}
                      className="font-semibold underline text-red-800 dark:text-red-200"
                    >
                      New to SEO AI PRO? Create an account with this email →
                    </button>
                  )}
                </div>
              </div>
            )}

            {statusMessage && (
              <div
                role="status"
                className="mb-4 rounded-lg border border-emerald-300 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/40 p-3 flex items-start gap-2.5 text-xs text-emerald-700 dark:text-emerald-300"
              >
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{statusMessage}</span>
              </div>
            )}

            {mode !== 'reset' && (
              <>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleGoogleSignIn}
                  className="w-full py-2.5 px-4 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111A2E] hover:bg-slate-50 dark:hover:bg-[#16223B] text-slate-900 dark:text-white text-sm font-medium flex items-center justify-center gap-2.5 transition-colors disabled:opacity-50"
                >
                  <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      fill="#4285F4"
                      d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                    />
                    <path
                      fill="#34A853"
                      d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                    />
                    <path
                      fill="#EA4335"
                      d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                    />
                  </svg>
                  <span>Continue with Google</span>
                </button>

                <div className="relative my-5 flex items-center">
                  <div className="flex-grow border-t border-slate-200 dark:border-slate-800" />
                  <span className="px-3 text-xs text-slate-500 dark:text-slate-400">
                    or with email
                  </span>
                  <div className="flex-grow border-t border-slate-200 dark:border-slate-800" />
                </div>
              </>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              {mode === 'register' && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    Full Name
                  </label>
                  <div className="relative">
                    <User className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Alex Morgan"
                      autoComplete="name"
                      className="w-full pl-9 pr-3 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#080D1A] text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Work Email
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@company.com"
                    autoComplete="email"
                    className="w-full pl-9 pr-3 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#080D1A] text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>

              {mode !== 'reset' && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    Password
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Minimum 6 characters"
                      autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                      className="w-full pl-9 pr-10 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#080D1A] text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((p) => !p)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              )}

              {mode === 'reset' && resetStage === 'confirm' && (
                <>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                      Reset Code
                    </label>
                    <div className="relative">
                      <KeyRound className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={resetCode}
                        onChange={(e) => setResetCode(e.target.value)}
                        placeholder="Paste reset code from email"
                        className="w-full pl-9 pr-3 py-2.5 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#080D1A] text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                      New Password
                    </label>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="password"
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        placeholder="Minimum 6 characters"
                        className="w-full pl-9 pr-3 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#080D1A] text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                    </div>
                  </div>
                </>
              )}

              {mode !== 'reset' && (
                <div className="flex items-center justify-between text-xs">
                  <label className="flex items-center gap-2 text-slate-600 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={rememberMe}
                      onChange={(e) => setRememberMe(e.target.checked)}
                      className="rounded border-slate-300 dark:border-slate-700 text-blue-600 focus:ring-blue-500"
                    />
                    <span>Remember me</span>
                  </label>
                  {mode === 'login' && (
                    <button
                      type="button"
                      onClick={() => switchMode('reset')}
                      className="text-blue-600 dark:text-blue-400 hover:underline font-medium"
                    >
                      Forgot password?
                    </button>
                  )}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
              >
                <span>
                  {submitting
                    ? 'Processing...'
                    : mode === 'login'
                      ? 'Sign In'
                      : mode === 'register'
                        ? 'Create Account'
                        : resetStage === 'request'
                          ? 'Send Reset Code'
                          : 'Confirm New Password'}
                </span>
                <ArrowRight className="w-4 h-4" />
              </button>

              {mode === 'login' && (
                <p className="text-center text-xs text-slate-500 dark:text-slate-400 pt-1">
                  First time here?{' '}
                  <button
                    type="button"
                    onClick={() => switchMode('register')}
                    className="text-blue-600 dark:text-blue-400 hover:underline font-medium"
                  >
                    Create an account
                  </button>
                </p>
              )}
            </form>
          </div>
        </div>
      </main>

      {/* Public 5-Pillar Search Intelligence Documentation & Trust Signals (for users & JS crawlers) */}
      <section
        aria-label="5-Pillar Methodology and FAQ"
        className="border-t border-slate-200 dark:border-slate-800/80 bg-white/70 dark:bg-[#0A101E]/70 py-12 px-4"
      >
        <div className="max-w-5xl mx-auto space-y-10">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
            <div className="lg:col-span-7 space-y-3">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                <span rel="author">Written by SEO AI PRO Technical Editorial Team</span> · Updated{' '}
                <time dateTime="2026-12-05">December 5, 2026</time>
              </p>
              <h2 className="font-display text-xl sm:text-2xl font-bold text-slate-900 dark:text-white">
                What is SEO AI PRO and how does it work?
              </h2>
              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                SEO AI PRO is a technical website auditing platform. In practice, websites must
                perform well for traditional crawlers and modern AI answer engines together. Step 1
                inspects robots.txt and sitemap.xml rules. Step 2 scans live HTML tags, speed, and
                broken links. Step 3 computes transparent scores stored in PostgreSQL.
              </p>
              <ul className="list-disc pl-5 text-xs sm:text-sm text-slate-600 dark:text-slate-300 space-y-1.5">
                <li>Real-time HTML crawling with SSRF safety and URL-by-URL PDF export.</li>
                <li>Deterministic 0–100 scoring for SEO, AEO, AIO, GEO, and E-E-A-T trust.</li>
                <li>Direct 5-Website Connector and Bridge API for external checker syncing.</li>
              </ul>
            </div>
            <div className="lg:col-span-5">
              <img
                src="/og-image.jpg"
                alt="SEO AI PRO 5-Pillar Scoring Platform showing SEO, AEO, AIO, GEO, and E-E-A-T benchmarks"
                width={1200}
                height={675}
                loading="lazy"
                className="w-full h-auto rounded-xl border border-slate-200 dark:border-slate-800"
              />
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1424] p-6 space-y-4 overflow-x-auto">
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
              How are SEO, AEO, AIO, GEO, and E-E-A-T weighted?
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300">
              For example, our real-world Overall Score blends five technical pillars using open
              benchmarks published by{' '}
              <a
                href="https://developers.google.com/search/docs"
                target="_blank"
                rel="noopener noreferrer"
                className="text-blue-600 dark:text-blue-400 underline"
              >
                Google Search Central
              </a>
              ,{' '}
              <a
                href="https://schema.org/"
                target="_blank"
                rel="noopener noreferrer"
                className="text-blue-600 dark:text-blue-400 underline"
              >
                Schema.org
              </a>
              , and the{' '}
              <a
                href="https://www.w3.org/WAI/"
                target="_blank"
                rel="noopener noreferrer"
                className="text-blue-600 dark:text-blue-400 underline"
              >
                W3C Web Accessibility Initiative
              </a>
              .
            </p>
            <table className="w-full text-left text-xs sm:text-sm border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white">
                  <th className="py-2.5 pr-4 font-semibold">Pillar</th>
                  <th className="py-2.5 px-4 font-semibold">Weight</th>
                  <th className="py-2.5 pl-4 font-semibold">Primary Evaluation Signals</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800/70 text-slate-600 dark:text-slate-300">
                <tr>
                  <td className="py-2.5 pr-4 font-semibold text-slate-900 dark:text-white">1. SEO</td>
                  <td className="py-2.5 px-4 font-mono">30%</td>
                  <td className="py-2.5 pl-4">Title tags, meta descriptions, single H1, canonicals, image alt, latency</td>
                </tr>
                <tr>
                  <td className="py-2.5 pr-4 font-semibold text-slate-900 dark:text-white">2. AEO</td>
                  <td className="py-2.5 px-4 font-mono">20%</td>
                  <td className="py-2.5 pl-4">Question headings, FAQPage schema, direct definitions, scannable lists</td>
                </tr>
                <tr>
                  <td className="py-2.5 pr-4 font-semibold text-slate-900 dark:text-white">3. AIO</td>
                  <td className="py-2.5 px-4 font-mono">15%</td>
                  <td className="py-2.5 pl-4">Topical depth, H2 hierarchy, language attributes, JSON-LD entities</td>
                </tr>
                <tr>
                  <td className="py-2.5 pr-4 font-semibold text-slate-900 dark:text-white">4. GEO</td>
                  <td className="py-2.5 px-4 font-mono">15%</td>
                  <td className="py-2.5 pl-4">Brand consistency, Organization schema, author credit, outbound citations</td>
                </tr>
                <tr>
                  <td className="py-2.5 pr-4 font-semibold text-slate-900 dark:text-white">5. E-E-A-T</td>
                  <td className="py-2.5 px-4 font-mono">20%</td>
                  <td className="py-2.5 pl-4">HTTPS security, hands-on examples, Privacy, Terms, About, Contact links</td>
                </tr>
              </tbody>
            </table>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1424] p-5 space-y-2">
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                What makes Answer Engine Optimization different from SEO?
              </h2>
              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                Answer Engine Optimization refers to formatting pages with clear question headings,
                concise direct definitions, structured tables, and FAQPage JSON-LD markup so AI
                assistants and featured snippets extract accurate answers quickly.
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1424] p-5 space-y-2">
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Frequently Asked Questions about Website Auditing
              </h2>
              <h3 className="text-xs sm:text-sm font-semibold text-slate-900 dark:text-white">
                Does SEO AI PRO support five separate checker integrations?
              </h3>
              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                Yes. Connect external SEO, AEO, AIO, GEO, and E-E-A-T checker links via your
                PostgreSQL Bridge Token to unify scores and export full reports.
              </p>
            </div>
          </div>
        </div>
      </section>

      <footer className="border-t border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0A101E] py-6 px-4">
        <div className="max-w-5xl mx-auto flex flex-wrap items-center justify-between gap-4 text-xs text-slate-500 dark:text-slate-400">
          <span>&copy; 2026 SEO AI PRO · PostgreSQL Search &amp; AI Readiness Platform</span>
          <nav aria-label="Footer navigation" className="flex flex-wrap items-center gap-4">
            <a href="/about" className="hover:text-slate-900 dark:hover:text-white transition-colors">
              About
            </a>
            <a href="/contact" className="hover:text-slate-900 dark:hover:text-white transition-colors">
              Contact
            </a>
            <a href="/privacy" className="hover:text-slate-900 dark:hover:text-white transition-colors">
              Privacy Policy
            </a>
            <a href="/terms" className="hover:text-slate-900 dark:hover:text-white transition-colors">
              Terms of Service
            </a>
            <a href="/sitemap.xml" className="hover:text-slate-900 dark:hover:text-white transition-colors">
              Sitemap
            </a>
          </nav>
        </div>
      </footer>
    </div>
  );
}

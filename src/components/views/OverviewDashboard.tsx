import React, { useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  Award,
  CheckCircle2,
  Compass,
  Cpu,
  Download,
  FileBarChart,
  Globe,
  Link2,
  Loader2,
  MessageSquareText,
  Play,
  SearchCheck,
  ShieldCheck,
} from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { exportSavedReportToPdf } from '../../lib/pdfExport';
import { DashboardData, NavSection, ReportRecord } from '../../types/seo';
import { ScoreCharts } from '../ScoreCharts';

interface OverviewDashboardProps {
  data: DashboardData | null;
  loading: boolean;
  fastAnalyzing: boolean;
  analyzeError: string | null;
  onFastAnalyze: (url: string) => Promise<void>;
  onNavigate: (section: NavSection, opts?: { url?: string | null; websiteId?: number | null }) => void;
  onOpenReport: (reportId: number | null) => void;
}

type PillarKey = 'seo' | 'aeo' | 'aio' | 'geo' | 'eeat';

const FIVE_WEBSITES: Array<{
  key: PillarKey;
  step: string;
  name: string;
  subtitle: string;
  weight: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  {
    key: 'seo',
    step: '01',
    name: 'SEO Checker',
    subtitle: 'Technical & On-Page',
    weight: '30%',
    icon: SearchCheck,
  },
  {
    key: 'aeo',
    step: '02',
    name: 'AEO Checker',
    subtitle: 'Answer Optimization',
    weight: '20%',
    icon: MessageSquareText,
  },
  {
    key: 'aio',
    step: '03',
    name: 'AIO Checker',
    subtitle: 'AI Search Readiness',
    weight: '15%',
    icon: Cpu,
  },
  {
    key: 'geo',
    step: '04',
    name: 'GEO Checker',
    subtitle: 'Generative Citations',
    weight: '15%',
    icon: Compass,
  },
  {
    key: 'eeat',
    step: '05',
    name: 'E-E-A-T Checker',
    subtitle: 'Authority & Trust',
    weight: '20%',
    icon: ShieldCheck,
  },
];

function getScoreMeta(score: number, hasData: boolean) {
  if (!hasData) {
    return {
      text: 'text-slate-400 dark:text-slate-500',
      bar: 'bg-slate-300 dark:bg-slate-700',
      label: 'Not Analyzed',
    };
  }
  if (score >= 80) {
    return {
      text: 'text-emerald-600 dark:text-emerald-400',
      bar: 'bg-emerald-500',
      label: 'Strong',
    };
  }
  if (score >= 60) {
    return {
      text: 'text-blue-600 dark:text-blue-400',
      bar: 'bg-blue-500',
      label: 'Good',
    };
  }
  if (score >= 40) {
    return {
      text: 'text-amber-600 dark:text-amber-400',
      bar: 'bg-amber-500',
      label: 'Needs Work',
    };
  }
  return {
    text: 'text-red-600 dark:text-red-400',
    bar: 'bg-red-500',
    label: 'Critical',
  };
}

export function OverviewDashboard({
  data,
  loading,
  fastAnalyzing,
  analyzeError,
  onFastAnalyze,
  onNavigate,
  onOpenReport,
}: OverviewDashboardProps) {
  const [quickUrl, setQuickUrl] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const urlInputRef = useRef<HTMLInputElement | null>(null);

  const focusAnalyzeInput = () => {
    urlInputRef.current?.focus();
    urlInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  const handleAnalyzeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = quickUrl.trim();
    if (!trimmed) {
      setLocalError('Enter a website URL to analyze (e.g. https://example.com).');
      urlInputRef.current?.focus();
      return;
    }
    setLocalError(null);
    await onFastAnalyze(trimmed);
  };

  const handleExportOverallPdf = async () => {
    if (!data?.latestOverallReportId) {
      onOpenReport(null);
      return;
    }
    setDownloadingPdf(true);
    try {
      const report = await apiRequest<ReportRecord>(`/api/reports/${data.latestOverallReportId}`);
      exportSavedReportToPdf(report);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Unable to export Overall PDF.');
    } finally {
      setDownloadingPdf(false);
    }
  };

  if (loading && !data) {
    return (
      <div className="space-y-6">
        <div className="h-24 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1424] animate-pulse" />
        <div className="h-56 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1424] animate-pulse" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
          {Array.from({ length: 5 }).map((_, i) => (
            <div
              key={i}
              className="h-44 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1424] animate-pulse"
            />
          ))}
        </div>
        <div className="h-72 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1424] animate-pulse" />
      </div>
    );
  }

  if (!data) return null;

  const hasAudit = data.scoreHistory.length > 0 || data.websites.some((w) => w.lastScannedAt !== null);
  const overallReport = data.latestOverallReport ?? null;
  const latestAudit = data.recentAudits.find((a) => a.status === 'completed') ?? data.recentAudits[0] ?? null;
  const activeSite =
    (latestAudit && data.websites.find((w) => w.id === latestAudit.websiteId)) ||
    data.websites[0] ||
    null;

  const overallScore = data.scores.overall;
  const overallMeta = getScoreMeta(overallScore, hasAudit);
  const totalOpenIssues =
    (data.issueDistribution?.critical ?? 0) +
    (data.issueDistribution?.high ?? 0) +
    (data.issueDistribution?.medium ?? 0) +
    (data.issueDistribution?.low ?? 0);

  const errorBanner = localError || analyzeError;

  return (
    <div className="space-y-6">
      {/* Fast Analyze Website Bar */}
      <section
        aria-label="Fast Website Analyzer"
        className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0D1424] p-5"
      >
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="min-w-0">
            <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
              Analyze Any Website
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Enter a website URL for instant Overall Report, 5-website scores (SEO, AEO, AIO, GEO,
              E-E-A-T), and trend graph.
            </p>
          </div>
          <form
            onSubmit={handleAnalyzeSubmit}
            className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 flex-1 lg:max-w-2xl"
          >
            <div className="relative flex-1">
              <Globe className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                ref={urlInputRef}
                type="text"
                value={quickUrl}
                disabled={fastAnalyzing}
                onChange={(e) => {
                  setQuickUrl(e.target.value);
                  if (localError) setLocalError(null);
                }}
                placeholder="https://example.com or example.com"
                className="w-full pl-9 pr-3 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#080D1A] text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-60"
              />
            </div>
            <button
              type="submit"
              disabled={fastAnalyzing}
              className="px-5 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
            >
              {fastAnalyzing ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Analyzing...</span>
                </>
              ) : (
                <>
                  <Play className="w-4 h-4" />
                  <span>Analyze Website</span>
                </>
              )}
            </button>
          </form>
        </div>

        {errorBanner && (
          <div
            role="alert"
            className="mt-3 rounded-lg border border-red-300 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-3.5 py-2 text-xs text-red-700 dark:text-red-300 flex items-center gap-2"
          >
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorBanner}</span>
          </div>
        )}
      </section>

      {/* 1. FIRST SECTION (Above the 5 Websites): Overall Report */}
      <section
        aria-label="Overall Report"
        className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0D1424] p-6 space-y-5"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800/80">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-blue-600 dark:text-blue-400">
              <Award className="w-4 h-4 shrink-0" />
              <span>Overall Report</span>
            </div>
            <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white mt-1 truncate">
              {overallReport?.domain || activeSite?.domain || 'Workspace Overall Summary'}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {hasAudit
                ? `SEO 30% · AEO 20% · AIO 15% · GEO 15% · E-E-A-T 20%${
                    overallReport?.analysisDate
                      ? ` · Updated ${new Date(overallReport.analysisDate).toLocaleString()}`
                      : ''
                  }`
                : 'Analyze any website above to generate its Overall Report and weighted score.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              disabled={downloadingPdf || !hasAudit}
              onClick={handleExportOverallPdf}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium transition-colors whitespace-nowrap disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{downloadingPdf ? 'Exporting...' : 'Export PDF'}</span>
            </button>
            <button
              type="button"
              onClick={() => onOpenReport(data.latestOverallReportId ?? null)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium transition-colors whitespace-nowrap"
            >
              <FileBarChart className="w-3.5 h-3.5" />
              <span>Open Full Report</span>
            </button>
          </div>
        </div>

        {/* Overall Score Hero + Core Metrics */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-center">
          <div className="lg:col-span-4 flex items-center gap-4">
            <div className="w-24 h-24 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#080D1A] flex flex-col items-center justify-center shrink-0">
              <span className={`font-mono tabular-nums text-3xl font-bold ${overallMeta.text}`}>
                {hasAudit ? overallScore : '—'}
              </span>
              <span className="text-[11px] font-mono text-slate-400 dark:text-slate-500">
                / 100
              </span>
            </div>
            <div className="min-w-0 space-y-1">
              <div className={`text-xs font-semibold ${overallMeta.text}`}>
                {overallMeta.label}
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed line-clamp-3">
                {latestAudit?.summary ||
                  (hasAudit
                    ? `Composite score computed across ${data.totalUrlsAnalyzed} analyzed page(s).`
                    : 'Run a fast website analysis to view executive diagnostics, priority fixes, and scores.')}
              </p>
            </div>
          </div>

          <div className="lg:col-span-8 grid grid-cols-2 sm:grid-cols-4 gap-3">
            <button
              type="button"
              onClick={() => onNavigate('websites')}
              className="text-left rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#080D1A] p-3.5 hover:border-slate-300 dark:hover:border-slate-700 transition-colors"
            >
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Total Websites</div>
              <div className="font-mono tabular-nums text-xl font-bold text-slate-900 dark:text-white mt-1">
                {data.totalWebsites}
              </div>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('urls')}
              className="text-left rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#080D1A] p-3.5 hover:border-slate-300 dark:hover:border-slate-700 transition-colors"
            >
              <div className="text-[11px] text-slate-500 dark:text-slate-400">URLs Analyzed</div>
              <div className="font-mono tabular-nums text-xl font-bold text-slate-900 dark:text-white mt-1">
                {data.totalUrlsAnalyzed}
              </div>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('issues')}
              className="text-left rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#080D1A] p-3.5 hover:border-slate-300 dark:hover:border-slate-700 transition-colors"
            >
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Open Issues</div>
              <div className="font-mono tabular-nums text-xl font-bold text-amber-600 dark:text-amber-400 mt-1">
                {totalOpenIssues}
              </div>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('audits')}
              className="text-left rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#080D1A] p-3.5 hover:border-slate-300 dark:hover:border-slate-700 transition-colors"
            >
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Recent Audits</div>
              <div className="font-mono tabular-nums text-xl font-bold text-slate-900 dark:text-white mt-1">
                {data.recentAudits.length}
              </div>
            </button>
          </div>
        </div>

        {/* Overall Report Diagnostics Strip */}
        {overallReport && (
          <div className="pt-4 border-t border-slate-200 dark:border-slate-800/80 grid grid-cols-1 lg:grid-cols-2 gap-5 text-xs">
            <div className="space-y-2.5">
              <div className="font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                <span>Key Report Highlights</span>
              </div>
              <ul className="space-y-1.5 text-slate-600 dark:text-slate-300">
                {overallReport.finalAssessment.workingWell.slice(0, 2).map((item, idx) => (
                  <li key={idx} className="flex items-start gap-2">
                    <span className="text-emerald-500 mt-0.5">•</span>
                    <span>{item}</span>
                  </li>
                ))}
                <li className="flex items-start gap-2">
                  <span className="text-blue-500 mt-0.5">•</span>
                  <span>{overallReport.subReports.technicalSeo}</span>
                </li>
              </ul>
            </div>

            <div className="space-y-2.5">
              <div className="font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 text-amber-500" />
                <span>Priority Fixes &amp; Next Step</span>
              </div>
              <p className="text-slate-700 dark:text-slate-200 font-medium">
                Improve First: {overallReport.finalAssessment.improveFirst}
              </p>
              <p className="text-slate-500 dark:text-slate-400 leading-relaxed">
                {overallReport.subReports.websiteTrust}
              </p>
            </div>
          </div>
        )}
      </section>

      {/* 2. SECOND SECTION (Below Overall Report): 5 Websites Analysis */}
      <section aria-label="5-Website Checker Analysis" className="space-y-3.5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-sm sm:text-base font-bold text-slate-900 dark:text-white">
              5-Website Checker Analysis (SEO · AEO · AIO · GEO · E-E-A-T)
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Synchronized scores from your 5 checker modules combining into the Final Overall Score
              above.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('connectors')}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0"
          >
            <Link2 className="w-3.5 h-3.5" />
            <span>5-Website Connector</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
          {FIVE_WEBSITES.map((pillar) => {
            const Icon = pillar.icon;
            const scoreVal = data.scores[pillar.key];
            const detail = data.latestModuleDetails?.[pillar.key];
            const meta = getScoreMeta(scoreVal, hasAudit);
            const passedChecks = detail?.checks?.filter((c) => c.passed).length ?? 0;
            const totalChecks = detail?.checks?.length ?? 0;

            return (
              <div
                key={pillar.key}
                className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0D1424] p-4 flex flex-col justify-between gap-3"
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                    <span>
                      {pillar.step} · {pillar.weight}
                    </span>
                    <Icon className="w-4 h-4 text-blue-500 shrink-0" />
                  </div>

                  <div>
                    <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
                      {pillar.name}
                    </h3>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      {pillar.subtitle}
                    </p>
                  </div>

                  <div className="flex items-baseline justify-between gap-2">
                    <div className="font-mono tabular-nums text-2xl font-bold">
                      <span className={meta.text}>{hasAudit ? scoreVal : '—'}</span>
                      <span className="text-xs font-normal text-slate-400 dark:text-slate-500">
                        /100
                      </span>
                    </div>
                    <span className={`text-[11px] font-medium ${meta.text}`}>{meta.label}</span>
                  </div>

                  <div className="w-full h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                    <div
                      className={`h-full ${meta.bar} transition-all duration-300`}
                      style={{ width: `${hasAudit ? Math.max(4, scoreVal) : 0}%` }}
                    />
                  </div>

                  <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed line-clamp-2 min-h-[2rem]">
                    {detail?.summary ||
                      (hasAudit
                        ? totalChecks > 0
                          ? `${passedChecks}/${totalChecks} checks passed in latest run.`
                          : `${pillar.name} analysis complete.`
                        : 'Awaiting website analysis.')}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() =>
                    onNavigate(pillar.key, {
                      url: activeSite?.url ?? null,
                      websiteId: activeSite?.id ?? null,
                    })
                  }
                  className="pt-2.5 border-t border-slate-100 dark:border-slate-800/80 w-full flex items-center justify-between text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
                >
                  <span>Inspect {pillar.key.toUpperCase()}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      </section>

      {/* 3. LAST SECTION (At the Bottom): Thin-Line Score Progression Graph Only */}
      <ScoreCharts data={data} onFocusAnalyze={focusAnalyzeInput} />
    </div>
  );
}

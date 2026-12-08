import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Download,
  Eye,
  FileText,
  Layers,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { exportSavedReportToPdf } from '../../lib/pdfExport';
import { OverallReportPayload, ReportRecord } from '../../types/seo';

interface ReportsViewProps {
  selectedWebsiteId: number | null;
  initialReportId?: number | null;
  onClearInitialReport?: () => void;
}

function formatScoreCell(
  score: number | null | undefined,
  available = true
): string {
  if (!available || score === null || score === undefined) return 'N/A';
  return String(score);
}

function getScoreTone(score: number | null | undefined): string {
  if (score === null || score === undefined) return 'text-slate-400 dark:text-slate-500';
  if (score >= 80) return 'text-emerald-600 dark:text-emerald-400';
  if (score >= 60) return 'text-blue-600 dark:text-blue-400';
  if (score >= 40) return 'text-amber-600 dark:text-amber-400';
  return 'text-red-600 dark:text-red-400';
}

function OverallReportInspector({
  report,
  overall,
  onBack,
}: {
  report: ReportRecord;
  overall: OverallReportPayload;
  onBack: () => void;
}) {
  const pillarCards = [
    { label: 'Overall Score', weight: 'Weighted Total', score: overall.scores.overall },
    { label: 'SEO Score', weight: 'Weight 30%', score: overall.scores.seo },
    { label: 'AEO Score', weight: 'Weight 20%', score: overall.scores.aeo },
    { label: 'AIO Score', weight: 'Weight 15%', score: overall.scores.aio },
    { label: 'GEO Score', weight: 'Weight 15%', score: overall.scores.geo },
    { label: 'E-E-A-T Score', weight: 'Weight 20%', score: overall.scores.eeat },
  ];

  const eeatSubCards = [
    { label: 'Experience', score: overall.scores.eeatSubScores.experience },
    { label: 'Expertise', score: overall.scores.eeatSubScores.expertise },
    { label: 'Authoritativeness', score: overall.scores.eeatSubScores.authoritativeness },
    { label: 'Trustworthiness', score: overall.scores.eeatSubScores.trustworthiness },
  ];

  const subReports = [
    { title: 'Technical SEO Report', body: overall.subReports.technicalSeo },
    { title: 'AI Search Optimization Report', body: overall.subReports.aiSearchOptimization },
    { title: 'Content Quality Report', body: overall.subReports.contentQuality },
    { title: 'Website Trust Report', body: overall.subReports.websiteTrust },
    { title: 'Mobile Optimization Report', body: overall.subReports.mobileOptimization },
    { title: 'Page Performance Report', body: overall.subReports.pagePerformance },
  ];

  return (
    <div className="space-y-6">
      {/* Header Bar */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0D1424] p-6">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
          <div className="min-w-0">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline mb-3"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back to Reports</span>
            </button>
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
              {overall.websiteName} — Overall Website Analysis Report
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 break-all">
              {overall.websiteUrl} · Analyzed {new Date(overall.analysisDate).toLocaleString()} ·{' '}
              <span className="font-mono tabular-nums font-semibold">
                {overall.totalPagesAnalyzed}
              </span>{' '}
              page(s)
            </p>
            <p className="text-xs font-mono text-slate-500 dark:text-slate-400 mt-1">
              {overall.scoringFormula}
            </p>
          </div>
          <button
            type="button"
            onClick={() => exportSavedReportToPdf(report)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Download Full PDF</span>
          </button>
        </div>

        {overall.incompleteDataNote && (
          <div className="mt-4 rounded-lg border border-amber-300 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/30 p-3 text-xs text-amber-800 dark:text-amber-200 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{overall.incompleteDataNote}</span>
          </div>
        )}

        {/* 6 Score Cards */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 mt-5">
          {pillarCards.map((card) => (
            <div
              key={card.label}
              className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#080D1A] p-3.5"
            >
              <div className="text-xs text-slate-500 dark:text-slate-400">{card.label}</div>
              <div className={`font-mono tabular-nums text-2xl font-bold mt-1 ${getScoreTone(card.score)}`}>
                {card.score !== null ? card.score : 'N/A'}
                {card.score !== null && (
                  <span className="text-xs font-normal text-slate-400">/100</span>
                )}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                {card.weight}
              </div>
            </div>
          ))}
        </div>

        {/* E-E-A-T Sub-Scores */}
        <div className="mt-5 pt-5 border-t border-slate-200 dark:border-slate-800">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-white">
              <ShieldCheck className="w-4 h-4 text-blue-500" />
              <span>E-E-A-T Sub-Score Breakdown</span>
            </div>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              {overall.eeatDisclaimer}
            </span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {eeatSubCards.map((sub) => (
              <div
                key={sub.label}
                className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 flex items-center justify-between"
              >
                <span className="text-xs text-slate-600 dark:text-slate-300">{sub.label}</span>
                <span className={`font-mono tabular-nums text-sm font-bold ${getScoreTone(sub.score)}`}>
                  {formatScoreCell(sub.score)}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Issue Severity & Duplicate Signals */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0D1424] p-5">
          <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white mb-4">
            Issue Severity Counts
          </h3>
          <div className="grid grid-cols-2 gap-3">
            {[
              { label: 'Critical', val: overall.issueCounts.critical, tone: 'text-red-600 dark:text-red-400' },
              { label: 'High Priority', val: overall.issueCounts.high, tone: 'text-amber-600 dark:text-amber-400' },
              { label: 'Medium Priority', val: overall.issueCounts.medium, tone: 'text-blue-600 dark:text-blue-400' },
              { label: 'Low Priority', val: overall.issueCounts.low, tone: 'text-slate-600 dark:text-slate-300' },
            ].map((item) => (
              <div
                key={item.label}
                className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#080D1A] p-3"
              >
                <div className="text-xs text-slate-500 dark:text-slate-400">{item.label}</div>
                <div className={`font-mono tabular-nums text-xl font-bold mt-1 ${item.tone}`}>
                  {item.val}
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0D1424] p-5">
          <div className="flex items-center gap-2 mb-3">
            <Layers className="w-4 h-4 text-blue-500" />
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
              Cross-Page Duplicate Signals
            </h3>
          </div>
          <div className="space-y-3 text-xs">
            <div>
              <div className="font-medium text-slate-700 dark:text-slate-200">
                Duplicate Title Tags ({overall.duplicateSignals.duplicateTitles.length})
              </div>
              <div className="text-slate-500 dark:text-slate-400 mt-0.5">
                {overall.duplicateSignals.duplicateTitles.length
                  ? overall.duplicateSignals.duplicateTitles.join(' · ')
                  : 'None detected across crawled URLs.'}
              </div>
            </div>
            <div>
              <div className="font-medium text-slate-700 dark:text-slate-200">
                Duplicate Meta Descriptions ({overall.duplicateSignals.duplicateMetaDescriptions.length})
              </div>
              <div className="text-slate-500 dark:text-slate-400 mt-0.5">
                {overall.duplicateSignals.duplicateMetaDescriptions.length
                  ? overall.duplicateSignals.duplicateMetaDescriptions.join(' · ')
                  : 'None detected across crawled URLs.'}
              </div>
            </div>
            <div>
              <div className="font-medium text-slate-700 dark:text-slate-200">
                Near-Duplicate Content Pairs ({overall.duplicateSignals.nearDuplicatePages.length})
              </div>
              <div className="text-slate-500 dark:text-slate-400 mt-0.5">
                {overall.duplicateSignals.nearDuplicatePages.length
                  ? overall.duplicateSignals.nearDuplicatePages.join(' · ')
                  : 'No near-duplicate text blocks detected.'}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* 6 Sub-Reports */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        {subReports.map((sub) => (
          <div
            key={sub.title}
            className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0D1424] p-5"
          >
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white mb-2">
              {sub.title}
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-line">
              {sub.body}
            </p>
            {sub.title === 'Page Performance Report' && (
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-3 pt-2 border-t border-slate-100 dark:border-slate-800/60">
                {overall.cwvDisclaimer}
              </p>
            )}
          </div>
        ))}
      </div>

      {/* Recommended Fixes & Improvement Strategy */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0D1424] p-5">
          <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white mb-3">
            Prioritized Recommended Fixes ({overall.recommendedFixes.length})
          </h3>
          {overall.recommendedFixes.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              No major technical fixes required right now.
            </p>
          ) : (
            <ul className="space-y-2 text-xs text-slate-700 dark:text-slate-300">
              {overall.recommendedFixes.map((fix, idx) => (
                <li key={idx} className="flex items-start gap-2">
                  <span className="font-mono text-blue-600 dark:text-blue-400 shrink-0">
                    {idx + 1}.
                  </span>
                  <span>{fix}</span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0D1424] p-5">
          <div className="flex items-center gap-2 mb-3">
            <Sparkles className="w-4 h-4 text-blue-500" />
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
              Final Improvement Strategy
            </h3>
          </div>
          <ol className="space-y-2 text-xs text-slate-700 dark:text-slate-300">
            {overall.finalImprovementStrategy.map((step, idx) => (
              <li key={idx} className="flex items-start gap-2">
                <span className="font-mono font-semibold text-emerald-600 dark:text-emerald-400 shrink-0">
                  {idx + 1}.
                </span>
                <span>{step}</span>
              </li>
            ))}
          </ol>
        </div>
      </div>

      {/* 5-Part Final Assessment */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0D1424] p-6">
        <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white mb-4">
          Final Assessment & Search Readiness Roadmap
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#080D1A] p-4">
            <div className="font-semibold text-emerald-600 dark:text-emerald-400 mb-2 flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>What Is Working Well</span>
            </div>
            <ul className="space-y-1.5 text-slate-600 dark:text-slate-300">
              {overall.finalAssessment.workingWell.map((item, i) => (
                <li key={i}>• {item}</li>
              ))}
            </ul>
          </div>

          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#080D1A] p-4">
            <div className="font-semibold text-red-600 dark:text-red-400 mb-2 flex items-center gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5" />
              <span>Problems Detected</span>
            </div>
            <ul className="space-y-1.5 text-slate-600 dark:text-slate-300">
              {overall.finalAssessment.problemsDetected.map((item, i) => (
                <li key={i}>• {item}</li>
              ))}
            </ul>
          </div>

          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#080D1A] p-4">
            <div className="font-semibold text-amber-600 dark:text-amber-400 mb-2">
              Needs Immediate Attention
            </div>
            <ul className="space-y-1.5 text-slate-600 dark:text-slate-300">
              {overall.finalAssessment.immediateAttention.map((item, i) => (
                <li key={i}>• {item}</li>
              ))}
            </ul>
          </div>

          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#080D1A] p-4">
            <div className="font-semibold text-blue-600 dark:text-blue-400 mb-2">
              Improve First
            </div>
            <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
              {overall.finalAssessment.improveFirst}
            </p>
          </div>

          <div className="md:col-span-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#080D1A] p-4">
            <div className="font-semibold text-slate-900 dark:text-white mb-2">
              Increase Search & AI Readiness
            </div>
            <ul className="space-y-1.5 text-slate-600 dark:text-slate-300">
              {overall.finalAssessment.searchReadinessNextSteps.map((item, i) => (
                <li key={i}>• {item}</li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}

function UrlReportInspector({
  report,
  onBack,
}: {
  report: ReportRecord;
  onBack: () => void;
}) {
  const data = report.reportData ?? {};
  const md = data.moduleDetails;
  const problems = Array.isArray(data.detectedProblems) ? data.detectedProblems : [];
  const fixes = Array.isArray(data.recommendedFixes) ? data.recommendedFixes : [];

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0D1424] p-6">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
          <div className="min-w-0">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline mb-3"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back to Reports</span>
            </button>
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
              {report.title}
            </h2>
            {report.pageUrl && (
              <p className="font-mono text-xs text-slate-500 dark:text-slate-400 mt-1 break-all">
                {report.pageUrl}
              </p>
            )}
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Generated {new Date(report.createdAt).toLocaleString()}
              {md?.pageType ? ` · ${md.pageType}` : ''}
              {typeof md?.readabilityScore === 'number'
                ? ` · Readability ${md.readabilityScore}/100`
                : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={() => exportSavedReportToPdf(report)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Download PDF</span>
          </button>
        </div>

        {md?.incompleteDataNote && (
          <div className="mt-4 rounded-lg border border-amber-300 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/30 p-3 text-xs text-amber-800 dark:text-amber-200">
            {md.incompleteDataNote}
          </div>
        )}

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 mt-5">
          {[
            { label: 'Overall', val: report.overallScore, avail: true },
            { label: 'SEO', val: report.seoScore, avail: true },
            { label: 'AEO', val: report.aeoScore, avail: md?.aeo?.available !== false },
            { label: 'AIO', val: report.aioScore, avail: md?.aio?.available !== false },
            { label: 'GEO', val: report.geoScore, avail: md?.geo?.available !== false },
            { label: 'E-E-A-T', val: report.eeatScore, avail: true },
          ].map((c) => (
            <div
              key={c.label}
              className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#080D1A] p-3.5"
            >
              <div className="text-xs text-slate-500 dark:text-slate-400">{c.label}</div>
              <div
                className={`font-mono tabular-nums text-2xl font-bold mt-1 ${
                  c.avail ? getScoreTone(c.val) : 'text-slate-400'
                }`}
              >
                {c.avail ? c.val : 'N/A'}
              </div>
            </div>
          ))}
        </div>

        {typeof data.summary === 'string' && data.summary && (
          <div className="mt-5 pt-4 border-t border-slate-200 dark:border-slate-800">
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white mb-2">
              Executive Summary
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              {data.summary}
            </p>
          </div>
        )}

        {(problems.length > 0 || fixes.length > 0) && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5 mt-5 pt-4 border-t border-slate-200 dark:border-slate-800 text-xs">
            <div>
              <h4 className="font-display font-semibold text-slate-900 dark:text-white mb-2">
                Detected Problems ({problems.length})
              </h4>
              <ul className="space-y-1.5 text-red-700 dark:text-red-300">
                {problems.map((p, idx) => (
                  <li key={idx}>• {String(p)}</li>
                ))}
              </ul>
            </div>
            <div>
              <h4 className="font-display font-semibold text-slate-900 dark:text-white mb-2">
                Recommended Fixes ({fixes.length})
              </h4>
              <ul className="space-y-1.5 text-blue-700 dark:text-blue-300">
                {fixes.map((f, idx) => (
                  <li key={idx}>• {String(f)}</li>
                ))}
              </ul>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export function ReportsView({
  selectedWebsiteId,
  initialReportId,
  onClearInitialReport,
}: ReportsViewProps) {
  const [reports, setReports] = useState<ReportRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterType, setFilterType] = useState<'all' | 'site_audit' | 'url_report'>('all');
  const [activeReport, setActiveReport] = useState<ReportRecord | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);

  useEffect(() => {
    setLoading(true);
    const qs = selectedWebsiteId ? `?websiteId=${selectedWebsiteId}` : '';
    apiRequest<ReportRecord[]>(`/api/reports${qs}`)
      .then(setReports)
      .catch(console.error)
      .finally(() => setLoading(false));
  }, [selectedWebsiteId]);

  useEffect(() => {
    if (!initialReportId) return;
    let active = true;
    setLoadingDetail(true);
    apiRequest<ReportRecord>(`/api/reports/${initialReportId}`)
      .then((rep) => {
        if (active) setActiveReport(rep);
      })
      .catch(console.error)
      .finally(() => {
        if (active) setLoadingDetail(false);
      });
    return () => {
      active = false;
    };
  }, [initialReportId]);

  const handleCloseDetail = () => {
    setActiveReport(null);
    onClearInitialReport?.();
  };

  if (loadingDetail) {
    return (
      <div className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0D1424] p-8">
        <div className="h-48 rounded-lg bg-slate-100 dark:bg-slate-800/40 animate-pulse" />
      </div>
    );
  }

  if (activeReport) {
    if (activeReport.reportData?.overallReport) {
      return (
        <OverallReportInspector
          report={activeReport}
          overall={activeReport.reportData.overallReport}
          onBack={handleCloseDetail}
        />
      );
    }
    return <UrlReportInspector report={activeReport} onBack={handleCloseDetail} />;
  }

  const filtered = reports.filter((r) => filterType === 'all' || r.reportType === filterType);

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0D1424] p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-5">
          <div>
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
              Report History & PDF Exports
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Inspect full Overall Website Reports, review 5-pillar breakdowns, and download structured PDF exports.
            </p>
          </div>

          <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#080D1A] border border-slate-200 dark:border-slate-800">
            {[
              { id: 'all', label: 'All Reports' },
              { id: 'site_audit', label: 'Site Audits' },
              { id: 'url_report', label: 'URL Reports' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilterType(tab.id as typeof filterType)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  filterType === tab.id
                    ? 'bg-white dark:bg-blue-600 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {loading ? (
          <div className="h-40 rounded-lg bg-slate-100 dark:bg-slate-800/40 animate-pulse" />
        ) : filtered.length === 0 ? (
          <div className="border border-dashed border-slate-200 dark:border-slate-800 rounded-lg p-10 text-center">
            <FileText className="w-8 h-8 text-slate-400 mx-auto mb-2" />
            <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
              No saved reports yet
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Every website scan automatically saves site-level Overall Reports and URL-by-URL reports here.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 pr-3 font-medium">Report Title</th>
                  <th className="py-2.5 px-2 font-medium">Type</th>
                  <th className="py-2.5 px-2 font-medium text-right">Overall</th>
                  <th className="py-2.5 px-2 font-medium text-right">SEO</th>
                  <th className="py-2.5 px-2 font-medium text-right">AEO</th>
                  <th className="py-2.5 px-2 font-medium text-right">AIO</th>
                  <th className="py-2.5 px-2 font-medium text-right">GEO</th>
                  <th className="py-2.5 px-2 font-medium text-right">E-E-A-T</th>
                  <th className="py-2.5 px-2 font-medium text-right">Created</th>
                  <th className="py-2.5 pl-3 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
                {filtered.map((rep) => {
                  const overall = rep.reportData?.overallReport;
                  const md = rep.reportData?.moduleDetails;
                  const aeoText = overall
                    ? formatScoreCell(overall.scores.aeo)
                    : formatScoreCell(rep.aeoScore, md?.aeo?.available !== false);
                  const aioText = overall
                    ? formatScoreCell(overall.scores.aio)
                    : formatScoreCell(rep.aioScore, md?.aio?.available !== false);
                  const geoText = overall
                    ? formatScoreCell(overall.scores.geo)
                    : formatScoreCell(rep.geoScore, md?.geo?.available !== false);

                  return (
                    <tr
                      key={rep.id}
                      onClick={() => setActiveReport(rep)}
                      className="hover:bg-slate-50 dark:hover:bg-slate-800/30 cursor-pointer"
                    >
                      <td className="py-3 pr-3">
                        <div className="font-medium text-slate-900 dark:text-white">{rep.title}</div>
                        {rep.pageUrl && (
                          <div className="font-mono text-slate-500 dark:text-slate-400 truncate max-w-[240px]">
                            {rep.pageUrl}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-2 capitalize text-slate-600 dark:text-slate-300">
                        {rep.reportType === 'site_audit' ? 'Site Audit' : 'URL Report'}
                      </td>
                      <td className="py-3 px-2 text-right font-mono tabular-nums font-bold text-blue-600 dark:text-blue-400">
                        {rep.overallScore}
                      </td>
                      <td className="py-3 px-2 text-right font-mono tabular-nums">{rep.seoScore}</td>
                      <td className="py-3 px-2 text-right font-mono tabular-nums">{aeoText}</td>
                      <td className="py-3 px-2 text-right font-mono tabular-nums">{aioText}</td>
                      <td className="py-3 px-2 text-right font-mono tabular-nums">{geoText}</td>
                      <td className="py-3 px-2 text-right font-mono tabular-nums">{rep.eeatScore}</td>
                      <td className="py-3 px-2 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        {new Date(rep.createdAt).toLocaleDateString()}
                      </td>
                      <td className="py-3 pl-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setActiveReport(rep);
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>View</span>
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              exportSavedReportToPdf(rep);
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-blue-600 hover:bg-blue-700 text-white transition-colors whitespace-nowrap"
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>PDF</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

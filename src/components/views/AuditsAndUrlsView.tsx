import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Download,
  FileText,
  Search,
  ShieldAlert,
  X,
} from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { exportUrlResultToPdf } from '../../lib/pdfExport';
import { AuditResultRecord, SeoAuditRecord, WebsiteRecord } from '../../types/seo';

interface AuditsViewProps {
  audits: SeoAuditRecord[];
  websites: WebsiteRecord[];
  onStartScan: () => void;
}

export function AuditsView({ audits, websites, onStartScan }: AuditsViewProps) {
  const [selectedAudit, setSelectedAudit] = useState<{
    audit: SeoAuditRecord;
    results: AuditResultRecord[];
  } | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);

  const openAudit = async (auditId: number) => {
    setLoadingDetail(true);
    try {
      const detail = await apiRequest<{
        audit: SeoAuditRecord;
        results: AuditResultRecord[];
      }>(`/api/audits/${auditId}`);
      setSelectedAudit(detail);
    } catch (err) {
      console.error(err);
    } finally {
      setLoadingDetail(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0D1424] p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-5">
          <div>
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
              SEO Audit History
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Complete log of website crawls, robots.txt checks, sitemap counts, and multi-pillar
              scores.
            </p>
          </div>
          <button
            type="button"
            onClick={onStartScan}
            className="px-4 py-2 text-xs font-medium rounded-lg bg-blue-600 hover:bg-blue-700 text-white transition-colors whitespace-nowrap shrink-0"
          >
            Analyze Website
          </button>
        </div>

        {audits.length === 0 ? (
          <div className="border border-dashed border-slate-200 dark:border-slate-800 rounded-lg p-10 text-center">
            <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
              No SEO audits have been executed yet
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Run a website scan to create your first persistent audit record.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 pr-3 font-medium">Website</th>
                  <th className="py-2.5 px-2 font-medium">Status</th>
                  <th className="py-2.5 px-2 font-medium text-right">Pages</th>
                  <th className="py-2.5 px-2 font-medium text-right">Overall</th>
                  <th className="py-2.5 px-2 font-medium text-right">SEO</th>
                  <th className="py-2.5 px-2 font-medium text-right">AEO</th>
                  <th className="py-2.5 px-2 font-medium text-right">AIO</th>
                  <th className="py-2.5 px-2 font-medium text-right">GEO</th>
                  <th className="py-2.5 px-2 font-medium text-right">E-E-A-T</th>
                  <th className="py-2.5 pl-3 font-medium text-right">Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
                {audits.map((a) => {
                  const site = websites.find((w) => w.id === a.websiteId);
                  return (
                    <tr
                      key={a.id}
                      onClick={() => openAudit(a.id)}
                      className="hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer"
                    >
                      <td className="py-3 pr-3 font-medium text-slate-900 dark:text-white">
                        {site?.domain ?? `Website #${a.websiteId}`}
                      </td>
                      <td className="py-3 px-2">
                        <span className="inline-flex items-center gap-1.5">
                          {a.status === 'completed' ? (
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                          ) : a.status === 'failed' ? (
                            <ShieldAlert className="w-3.5 h-3.5 text-red-500" />
                          ) : (
                            <Clock className="w-3.5 h-3.5 text-amber-500" />
                          )}
                          <span className="capitalize">{a.status}</span>
                        </span>
                      </td>
                      <td className="py-3 px-2 text-right font-mono tabular-nums">
                        {a.pagesCrawled}
                      </td>
                      <td className="py-3 px-2 text-right font-mono tabular-nums font-bold text-blue-600 dark:text-blue-400">
                        {a.overallScore}
                      </td>
                      <td className="py-3 px-2 text-right font-mono tabular-nums">{a.seoScore}</td>
                      <td className="py-3 px-2 text-right font-mono tabular-nums">{a.aeoScore}</td>
                      <td className="py-3 px-2 text-right font-mono tabular-nums">{a.aioScore}</td>
                      <td className="py-3 px-2 text-right font-mono tabular-nums">{a.geoScore}</td>
                      <td className="py-3 px-2 text-right font-mono tabular-nums">{a.eeatScore}</td>
                      <td className="py-3 pl-3 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        {new Date(a.startedAt).toLocaleDateString()}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {loadingDetail && (
        <div className="text-xs text-slate-500 dark:text-slate-400">Loading audit details...</div>
      )}

      {selectedAudit && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0D1424] p-6">
          <div className="flex items-start justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
            <div>
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Audit #{selectedAudit.audit.id} Breakdown
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Sitemap: {selectedAudit.audit.sitemapUrl ?? 'None'} ({selectedAudit.audit.sitemapPagesCount}{' '}
                URLs) · Robots allows crawl:{' '}
                {selectedAudit.audit.robotsAllowsCrawl ? 'Yes' : 'Blocked'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setSelectedAudit(null)}
              aria-label="Close audit detail"
              className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-slate-900 dark:hover:text-white"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {selectedAudit.audit.summary && (
            <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-300 mt-4 leading-relaxed">
              {selectedAudit.audit.summary}
            </p>
          )}

          {selectedAudit.audit.errorMessage && (
            <div className="mt-4 rounded-lg border border-red-300 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 p-3 text-xs text-red-700 dark:text-red-300">
              {selectedAudit.audit.errorMessage}
            </div>
          )}

          {selectedAudit.results.length > 0 && (
            <div className="mt-5 overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                    <th className="py-2 pr-3 font-medium">Page URL</th>
                    <th className="py-2 px-2 font-medium text-right">Overall</th>
                    <th className="py-2 px-2 font-medium text-right">Broken Links</th>
                    <th className="py-2 px-2 font-medium text-right">Missing Alt</th>
                    <th className="py-2 pl-3 font-medium text-right">PDF</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
                  {selectedAudit.results.map((r) => (
                    <tr key={r.id}>
                      <td className="py-2.5 pr-3 font-mono truncate max-w-[300px]">{r.pageUrl}</td>
                      <td className="py-2.5 px-2 text-right font-mono tabular-nums font-semibold">
                        {r.overallScore}/100
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono tabular-nums">
                        {r.brokenLinksCount}
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono tabular-nums">
                        {r.imagesMissingAlt}
                      </td>
                      <td className="py-2.5 pl-3 text-right">
                        <button
                          type="button"
                          onClick={() => exportUrlResultToPdf(r)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          <Download className="w-3 h-3" />
                          <span>Export PDF</span>
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

interface UrlAnalysisViewProps {
  selectedWebsiteId: number | null;
}

export function UrlAnalysisView({ selectedWebsiteId }: UrlAnalysisViewProps) {
  const [urls, setUrls] = useState<AuditResultRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [selectedResult, setSelectedResult] = useState<AuditResultRecord | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    const qs = selectedWebsiteId ? `?websiteId=${selectedWebsiteId}` : '';
    apiRequest<AuditResultRecord[]>(`/api/urls${qs}`)
      .then((rows) => {
        if (!active) return;
        setUrls(rows);
        if (rows.length > 0 && !selectedResult) {
          setSelectedResult(rows[0]);
        }
      })
      .catch(console.error)
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [selectedWebsiteId]);

  const filtered = urls.filter(
    (u) =>
      u.pageUrl.toLowerCase().includes(search.toLowerCase()) ||
      (u.title ?? '').toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0D1424] p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-5">
          <div>
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
              URL-by-URL Analysis & Reports
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Inspect every crawled page individually and export structured PDF reports.
            </p>
          </div>
          <div className="relative w-full sm:w-64">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter URL or title..."
              className="w-full pl-9 pr-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#080D1A] text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
        </div>

        {loading ? (
          <div className="h-40 rounded-lg bg-slate-100 dark:bg-slate-800/40 animate-pulse" />
        ) : filtered.length === 0 ? (
          <div className="border border-dashed border-slate-200 dark:border-slate-800 rounded-lg p-10 text-center">
            <FileText className="w-8 h-8 text-slate-400 mx-auto mb-2" />
            <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
              No analyzed URLs match your filter
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Analyze a website from the Dashboard to populate URL-level diagnostics.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 pr-3 font-medium">Page URL</th>
                  <th className="py-2.5 px-2 font-medium text-right">Overall</th>
                  <th className="py-2.5 px-2 font-medium text-right">SEO</th>
                  <th className="py-2.5 px-2 font-medium text-right">AEO</th>
                  <th className="py-2.5 px-2 font-medium text-right">AIO</th>
                  <th className="py-2.5 px-2 font-medium text-right">GEO</th>
                  <th className="py-2.5 px-2 font-medium text-right">E-E-A-T</th>
                  <th className="py-2.5 px-2 font-medium">Priority</th>
                  <th className="py-2.5 pl-3 font-medium text-right">PDF</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
                  {filtered.map((r) => {
                    const md = r.moduleDetails;
                    const aeoCell = md?.aeo?.available === false ? 'N/A' : String(r.aeoScore);
                    const aioCell = md?.aio?.available === false ? 'N/A' : String(r.aioScore);
                    const geoCell = md?.geo?.available === false ? 'N/A' : String(r.geoScore);
                    return (
                      <tr
                        key={r.id}
                        onClick={() => setSelectedResult(r)}
                        className={`cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/40 ${
                          selectedResult?.id === r.id ? 'bg-blue-50/70 dark:bg-blue-950/30' : ''
                        }`}
                      >
                        <td className="py-3 pr-3">
                          <div className="font-mono text-slate-900 dark:text-white truncate max-w-[260px]">
                            {r.pageUrl}
                          </div>
                          <div className="text-slate-500 dark:text-slate-400 truncate max-w-[260px]">
                            {r.title || '(Missing Title)'}
                            {md?.pageType ? ` · ${md.pageType}` : ''}
                          </div>
                        </td>
                        <td className="py-3 px-2 text-right font-mono tabular-nums font-bold text-blue-600 dark:text-blue-400">
                          {r.overallScore}
                        </td>
                        <td className="py-3 px-2 text-right font-mono tabular-nums">{r.seoScore}</td>
                        <td className="py-3 px-2 text-right font-mono tabular-nums">{aeoCell}</td>
                        <td className="py-3 px-2 text-right font-mono tabular-nums">{aioCell}</td>
                        <td className="py-3 px-2 text-right font-mono tabular-nums">{geoCell}</td>
                        <td className="py-3 px-2 text-right font-mono tabular-nums">{r.eeatScore}</td>
                        <td className="py-3 px-2 capitalize font-medium">{r.priorityLevel}</td>
                        <td className="py-3 pl-3 text-right">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              exportUrlResultToPdf(r);
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                          >
                            <Download className="w-3 h-3" />
                            <span>PDF</span>
                          </button>
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {selectedResult && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0D1424] p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
            <div className="min-w-0">
              <div className="text-xs text-slate-500 dark:text-slate-400">
                Analyzed {new Date(selectedResult.analyzedAt).toLocaleString()}
                {selectedResult.moduleDetails?.pageType
                  ? ` · ${selectedResult.moduleDetails.pageType}`
                  : ''}{' '}
                · Priority:{' '}
                <span className="uppercase font-semibold">{selectedResult.priorityLevel}</span>
              </div>
              <h3 className="font-mono text-sm font-semibold text-slate-900 dark:text-white mt-1 break-all">
                {selectedResult.pageUrl}
              </h3>
            </div>
            <button
              type="button"
              onClick={() => exportUrlResultToPdf(selectedResult)}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium shrink-0 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export URL Report PDF</span>
            </button>
          </div>

          {selectedResult.moduleDetails?.incompleteDataNote && (
            <div className="rounded-lg border border-amber-300 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/30 p-3 text-xs text-amber-800 dark:text-amber-200">
              {selectedResult.moduleDetails.incompleteDataNote}
            </div>
          )}

          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3 text-xs">
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#080D1A] border border-slate-200 dark:border-slate-800">
              <div className="text-slate-500 dark:text-slate-400">HTTP Status</div>
              <div className="font-mono tabular-nums font-bold text-sm mt-1">
                {selectedResult.statusCode}
              </div>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#080D1A] border border-slate-200 dark:border-slate-800">
              <div className="text-slate-500 dark:text-slate-400">Load Time</div>
              <div className="font-mono tabular-nums font-bold text-sm mt-1">
                {selectedResult.loadTimeMs}ms
              </div>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#080D1A] border border-slate-200 dark:border-slate-800">
              <div className="text-slate-500 dark:text-slate-400">Words · Readability</div>
              <div className="font-mono tabular-nums font-bold text-sm mt-1">
                {selectedResult.wordCount}
                {typeof selectedResult.moduleDetails?.readabilityScore === 'number'
                  ? ` · ${selectedResult.moduleDetails.readabilityScore}/100`
                  : ''}
              </div>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#080D1A] border border-slate-200 dark:border-slate-800">
              <div className="text-slate-500 dark:text-slate-400">Headings</div>
              <div className="font-mono tabular-nums font-bold text-sm mt-1">
                {selectedResult.h1Count} H1 · {selectedResult.h2Count} H2
              </div>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#080D1A] border border-slate-200 dark:border-slate-800">
              <div className="text-slate-500 dark:text-slate-400">Missing Alt</div>
              <div className="font-mono tabular-nums font-bold text-sm mt-1">
                {selectedResult.imagesMissingAlt}/{selectedResult.imagesTotal}
              </div>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#080D1A] border border-slate-200 dark:border-slate-800">
              <div className="text-slate-500 dark:text-slate-400">Broken Links</div>
              <div className="font-mono tabular-nums font-bold text-sm mt-1">
                {selectedResult.brokenLinksCount}
              </div>
            </div>
          </div>

          {selectedResult.moduleDetails?.eeat?.subScores && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <span className="text-slate-500 dark:text-slate-400">Experience</span>
                <span className="font-mono tabular-nums font-bold">
                  {selectedResult.moduleDetails.eeat.subScores.experience ?? 'N/A'}
                </span>
              </div>
              <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <span className="text-slate-500 dark:text-slate-400">Expertise</span>
                <span className="font-mono tabular-nums font-bold">
                  {selectedResult.moduleDetails.eeat.subScores.expertise ?? 'N/A'}
                </span>
              </div>
              <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <span className="text-slate-500 dark:text-slate-400">Authoritativeness</span>
                <span className="font-mono tabular-nums font-bold">
                  {selectedResult.moduleDetails.eeat.subScores.authoritativeness ?? 'N/A'}
                </span>
              </div>
              <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <span className="text-slate-500 dark:text-slate-400">Trustworthiness</span>
                <span className="font-mono tabular-nums font-bold">
                  {selectedResult.moduleDetails.eeat.subScores.trustworthiness ?? 'N/A'}
                </span>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5 text-xs">
            <div>
              <h4 className="font-display font-semibold text-slate-900 dark:text-white mb-2">
                Detected Problems ({selectedResult.detectedProblems.length})
              </h4>
              {selectedResult.detectedProblems.length === 0 ? (
                <p className="text-slate-500 dark:text-slate-400">
                  No major problems detected on this page.
                </p>
              ) : (
                <ul className="space-y-1.5 text-red-700 dark:text-red-300">
                  {selectedResult.detectedProblems.map((p, idx) => (
                    <li key={idx}>• {p}</li>
                  ))}
                </ul>
              )}
            </div>

            <div>
              <h4 className="font-display font-semibold text-slate-900 dark:text-white mb-2">
                Recommended Fixes ({selectedResult.recommendedFixes.length})
              </h4>
              {selectedResult.recommendedFixes.length === 0 ? (
                <p className="text-slate-500 dark:text-slate-400">
                  Page meets core structural checks.
                </p>
              ) : (
                <ul className="space-y-1.5 text-blue-700 dark:text-blue-300">
                  {selectedResult.recommendedFixes.map((f, idx) => (
                    <li key={idx}>• {f}</li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

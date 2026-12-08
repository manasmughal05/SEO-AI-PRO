import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Loader2,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { KeywordRecord, SeoIssueRecord, WebsiteRecord } from '../../types/seo';

interface KeywordsViewProps {
  websites: WebsiteRecord[];
  selectedWebsiteId: number | null;
}

export function KeywordsView({ websites, selectedWebsiteId }: KeywordsViewProps) {
  const [rows, setRows] = useState<KeywordRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [seedInput, setSeedInput] = useState('');
  const [targetSiteId, setTargetSiteId] = useState<number | ''>(
    selectedWebsiteId ?? websites[0]?.id ?? ''
  );
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (selectedWebsiteId) {
      setTargetSiteId(selectedWebsiteId);
    } else if (!targetSiteId && websites.length > 0) {
      setTargetSiteId(websites[0].id);
    }
  }, [selectedWebsiteId, websites]);

  const loadKeywords = async () => {
    setLoading(true);
    try {
      const qs = selectedWebsiteId ? `?websiteId=${selectedWebsiteId}` : '';
      const data = await apiRequest<KeywordRecord[]>(`/api/keywords${qs}`);
      setRows(data);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadKeywords();
  }, [selectedWebsiteId]);

  const handleGenerateStrategy = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const siteId = Number(targetSiteId);
    if (!siteId) {
      setError('Select a registered website first.');
      return;
    }

    setGenerating(true);
    try {
      await apiRequest('/api/keywords/analyze', {
        method: 'POST',
        body: JSON.stringify({
          websiteId: siteId,
          seedKeywords: seedInput
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
        }),
      });
      setSeedInput('');
      await loadKeywords();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate keyword insights.');
    } finally {
      setGenerating(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0D1424] p-6">
        <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
          Keyword Intelligence & Placement
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 mb-4">
          Extracted page keywords, density, title/H1/meta coverage, and Gemini AI keyword strategy.
        </p>

        {error && (
          <div className="mb-4 rounded-lg border border-red-300 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 p-3 text-xs text-red-700 dark:text-red-300">
            {error}
          </div>
        )}

        <form onSubmit={handleGenerateStrategy} className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
          <div className="md:col-span-3">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Target Website
            </label>
            <select
              value={targetSiteId}
              onChange={(e) => setTargetSiteId(e.target.value ? Number(e.target.value) : '')}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#080D1A] text-slate-900 dark:text-white"
            >
              <option value="">Select website...</option>
              {websites.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.domain}
                </option>
              ))}
            </select>
          </div>
          <div className="md:col-span-6">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Seed Topics (optional, comma-separated)
            </label>
            <input
              type="text"
              value={seedInput}
              onChange={(e) => setSeedInput(e.target.value)}
              placeholder="enterprise seo platform, technical site audit"
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#080D1A] text-slate-900 dark:text-white"
            />
          </div>
          <div className="md:col-span-3">
            <button
              type="submit"
              disabled={generating || websites.length === 0}
              className="w-full py-2 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium flex items-center justify-center gap-2 disabled:opacity-50 whitespace-nowrap"
            >
              {generating ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Analyzing...</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4" />
                  <span>AI Keyword Ideas</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>

      <div className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0D1424] p-6">
        {loading ? (
          <div className="h-40 rounded-lg bg-slate-100 dark:bg-slate-800/40 animate-pulse" />
        ) : rows.length === 0 ? (
          <p className="text-xs text-slate-500 dark:text-slate-400 text-center py-8">
            No keywords extracted yet. Scan a website or generate AI keyword opportunities above.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 pr-3 font-medium">Keyword</th>
                  <th className="py-2.5 px-2 font-medium">Intent</th>
                  <th className="py-2.5 px-2 font-medium text-right">Count</th>
                  <th className="py-2.5 px-2 font-medium text-right">Density</th>
                  <th className="py-2.5 px-2 font-medium text-center">Title</th>
                  <th className="py-2.5 px-2 font-medium text-center">H1</th>
                  <th className="py-2.5 px-2 font-medium text-center">Meta</th>
                  <th className="py-2.5 pl-3 font-medium">AI Placement Advice</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
                {rows.map((kw) => (
                  <tr key={kw.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/30">
                    <td className="py-3 pr-3 font-medium text-slate-900 dark:text-white">
                      {kw.keyword}
                    </td>
                    <td className="py-3 px-2 capitalize text-blue-600 dark:text-blue-400">
                      {kw.intent}
                    </td>
                    <td className="py-3 px-2 text-right font-mono tabular-nums">
                      {kw.occurrences}
                    </td>
                    <td className="py-3 px-2 text-right font-mono tabular-nums">
                      {kw.densityPct}
                    </td>
                    <td className="py-3 px-2 text-center">
                      {kw.inTitle ? (
                        <Check className="w-3.5 h-3.5 text-emerald-500 mx-auto" />
                      ) : (
                        <X className="w-3.5 h-3.5 text-slate-400 mx-auto" />
                      )}
                    </td>
                    <td className="py-3 px-2 text-center">
                      {kw.inH1 ? (
                        <Check className="w-3.5 h-3.5 text-emerald-500 mx-auto" />
                      ) : (
                        <X className="w-3.5 h-3.5 text-slate-400 mx-auto" />
                      )}
                    </td>
                    <td className="py-3 px-2 text-center">
                      {kw.inMeta ? (
                        <Check className="w-3.5 h-3.5 text-emerald-500 mx-auto" />
                      ) : (
                        <X className="w-3.5 h-3.5 text-slate-400 mx-auto" />
                      )}
                    </td>
                    <td className="py-3 pl-3 text-slate-600 dark:text-slate-400 max-w-xs">
                      {kw.aiSuggestion || kw.sourceUrl || '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

interface IssuesViewProps {
  selectedWebsiteId: number | null;
}

export function SeoIssuesView({ selectedWebsiteId }: IssuesViewProps) {
  const [issues, setIssues] = useState<SeoIssueRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [severityFilter, setSeverityFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('open');
  const [search, setSearch] = useState('');

  const loadIssues = async () => {
    setLoading(true);
    try {
      const qs = selectedWebsiteId ? `?websiteId=${selectedWebsiteId}` : '';
      const rows = await apiRequest<SeoIssueRecord[]>(`/api/issues${qs}`);
      setIssues(rows);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadIssues();
  }, [selectedWebsiteId]);

  const updateStatus = async (id: number, status: 'open' | 'resolved' | 'ignored') => {
    try {
      const updated = await apiRequest<SeoIssueRecord>(`/api/issues/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      setIssues((prev) => prev.map((item) => (item.id === id ? updated : item)));
    } catch (err) {
      console.error(err);
    }
  };

  const filtered = issues.filter((i) => {
    if (severityFilter !== 'all' && i.severity !== severityFilter) return false;
    if (statusFilter !== 'all' && i.status !== statusFilter) return false;
    if (
      search &&
      !i.title.toLowerCase().includes(search.toLowerCase()) &&
      !i.pageUrl.toLowerCase().includes(search.toLowerCase())
    ) {
      return false;
    }
    return true;
  });

  return (
    <div className="space-y-5">
      <div className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0D1424] p-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 mb-5">
          <div>
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
              Detected SEO Issues
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Track technical, on-page, AEO, AIO, GEO, mobile, and E-E-A-T issues discovered during
              crawls.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search issues..."
                className="pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#080D1A]"
              />
            </div>

            <select
              value={severityFilter}
              onChange={(e) => setSeverityFilter(e.target.value)}
              aria-label="Filter by severity"
              className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#080D1A]"
            >
              <option value="all">All Severities</option>
              <option value="critical">Critical</option>
              <option value="high">High</option>
              <option value="medium">Medium</option>
              <option value="low">Low</option>
            </select>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label="Filter by status"
              className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#080D1A]"
            >
              <option value="open">Open</option>
              <option value="resolved">Resolved</option>
              <option value="ignored">Ignored</option>
              <option value="all">All Statuses</option>
            </select>
          </div>
        </div>

        {loading ? (
          <div className="h-40 rounded-lg bg-slate-100 dark:bg-slate-800/40 animate-pulse" />
        ) : filtered.length === 0 ? (
          <div className="border border-dashed border-slate-200 dark:border-slate-800 rounded-lg p-10 text-center">
            <CheckCircle2 className="w-7 h-7 text-emerald-500 mx-auto mb-2" />
            <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
              No matching issues in this view
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800/60">
            {filtered.map((issue) => (
              <div
                key={issue.id}
                className="py-4 flex flex-col sm:flex-row sm:items-start justify-between gap-4"
              >
                <div className="flex items-start gap-3 min-w-0">
                  <AlertTriangle
                    className={`w-4 h-4 shrink-0 mt-0.5 ${
                      issue.severity === 'critical'
                        ? 'text-red-500'
                        : issue.severity === 'high'
                          ? 'text-amber-500'
                          : 'text-blue-500'
                    }`}
                  />
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-900 dark:text-white">
                      {issue.title}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      <span className="uppercase font-mono">{issue.severity}</span> ·{' '}
                      <span>{issue.category}</span> ·{' '}
                      <span className="font-mono break-all">{issue.pageUrl}</span>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-300 mt-1.5">
                      {issue.description}
                    </p>
                    <p className="text-xs text-blue-700 dark:text-blue-300 mt-1">
                      Fix: {issue.recommendation}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {issue.status !== 'resolved' ? (
                    <button
                      type="button"
                      onClick={() => updateStatus(issue.id, 'resolved')}
                      className="px-2.5 py-1.5 text-xs rounded-md bg-emerald-600 hover:bg-emerald-700 text-white whitespace-nowrap"
                    >
                      Mark Resolved
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => updateStatus(issue.id, 'open')}
                      className="px-2.5 py-1.5 text-xs rounded-md border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 whitespace-nowrap"
                    >
                      Reopen
                    </button>
                  )}
                  {issue.status !== 'ignored' && (
                    <button
                      type="button"
                      onClick={() => updateStatus(issue.id, 'ignored')}
                      className="px-2.5 py-1.5 text-xs rounded-md border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 whitespace-nowrap"
                    >
                      Ignore
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

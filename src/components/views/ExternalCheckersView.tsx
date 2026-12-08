import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Award,
  Check,
  CheckCircle2,
  Compass,
  Copy,
  Cpu,
  ExternalLink,
  Globe,
  KeyRound,
  Link2,
  Loader2,
  MessageSquareText,
  Play,
  RefreshCw,
  Save,
  SearchCheck,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { computeWeightedOverallScore } from '../../lib/scoring';
import { ExternalCheckerConnectionRecord } from '../../types/seo';

type PillarKey = 'seo' | 'aeo' | 'aio' | 'geo' | 'eeat';

const PILLAR_INFO: Record<
  PillarKey,
  {
    step: string;
    label: string;
    weight: string;
    icon: React.ComponentType<{ className?: string }>;
  }
> = {
  seo: { step: '01', label: 'SEO Checker Website', weight: '30%', icon: SearchCheck },
  aeo: { step: '02', label: 'AEO Checker Website', weight: '20%', icon: MessageSquareText },
  aio: { step: '03', label: 'AIO Checker Website', weight: '15%', icon: Cpu },
  geo: { step: '04', label: 'GEO Checker Website', weight: '15%', icon: Compass },
  eeat: { step: '05', label: 'E-E-A-T Checker Website', weight: '20%', icon: ShieldCheck },
};

interface ExternalCheckersViewProps {
  onSynced?: (
    websiteId: number,
    url: string,
    auditId?: number | null
  ) => Promise<void> | void;
  onOpenReport?: (reportId: number | null) => void;
}

export function ExternalCheckersView({
  onSynced,
  onOpenReport,
}: ExternalCheckersViewProps) {
  const [connections, setConnections] = useState<ExternalCheckerConnectionRecord[]>([]);
  const [bridgeToken, setBridgeToken] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [targetUrl, setTargetUrl] = useState('');
  const [savingPillar, setSavingPillar] = useState<PillarKey | null>(null);
  const [testingPillar, setTestingPillar] = useState<PillarKey | null>(null);
  const [runningSync, setRunningSync] = useState(false);
  const [manualSaving, setManualSaving] = useState(false);
  const [rotatingToken, setRotatingToken] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [fillMissingBuiltIn, setFillMissingBuiltIn] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [lastSyncedResult, setLastSyncedResult] = useState<{
    website: { id: number; domain: string; url: string };
    audit: { id: number; overallScore: number };
    overallReportId: number | null;
    nullableScores: Record<PillarKey | 'overall', number | null>;
  } | null>(null);

  const [drafts, setDrafts] = useState<
    Record<
      PillarKey,
      {
        checkerName: string;
        checkerUrl: string;
        enabled: boolean;
        httpMethod: 'GET' | 'POST';
        urlParamName: string;
        scoreJsonPath: string;
        authHeaderName: string;
        authHeaderValue: string;
      }
    >
  >({
    seo: { checkerName: 'SEO Checker Website', checkerUrl: '', enabled: false, httpMethod: 'GET', urlParamName: 'url', scoreJsonPath: '', authHeaderName: '', authHeaderValue: '' },
    aeo: { checkerName: 'AEO Checker Website', checkerUrl: '', enabled: false, httpMethod: 'GET', urlParamName: 'url', scoreJsonPath: '', authHeaderName: '', authHeaderValue: '' },
    aio: { checkerName: 'AIO Checker Website', checkerUrl: '', enabled: false, httpMethod: 'GET', urlParamName: 'url', scoreJsonPath: '', authHeaderName: '', authHeaderValue: '' },
    geo: { checkerName: 'GEO Checker Website', checkerUrl: '', enabled: false, httpMethod: 'GET', urlParamName: 'url', scoreJsonPath: '', authHeaderName: '', authHeaderValue: '' },
    eeat: { checkerName: 'E-E-A-T Checker Website', checkerUrl: '', enabled: false, httpMethod: 'GET', urlParamName: 'url', scoreJsonPath: '', authHeaderName: '', authHeaderValue: '' },
  });

  const [manualScores, setManualScores] = useState<Record<PillarKey, string>>({
    seo: '',
    aeo: '',
    aio: '',
    geo: '',
    eeat: '',
  });

  const loadConnections = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiRequest<{
        connections: ExternalCheckerConnectionRecord[];
        bridgeToken: string;
      }>('/api/external-checkers');
      setConnections(data.connections);
      setBridgeToken(data.bridgeToken);
      setDrafts((prev) => {
        const next = { ...prev };
        for (const row of data.connections) {
          next[row.pillar] = {
            checkerName: row.checkerName,
            checkerUrl: row.checkerUrl ?? '',
            enabled: row.enabled,
            httpMethod: row.httpMethod === 'POST' ? 'POST' : 'GET',
            urlParamName: row.urlParamName || 'url',
            scoreJsonPath: row.scoreJsonPath ?? '',
            authHeaderName: row.authHeaderName ?? '',
            authHeaderValue: '',
          };
        }
        return next;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load external checker settings.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadConnections();
  }, [loadConnections]);

  const handleSavePillar = async (pillar: PillarKey) => {
    setSavingPillar(pillar);
    setError(null);
    setNotice(null);
    try {
      const d = drafts[pillar];
      const updated = await apiRequest<ExternalCheckerConnectionRecord>(
        `/api/external-checkers/${pillar}`,
        {
          method: 'PUT',
          body: JSON.stringify({
            checkerName: d.checkerName,
            checkerUrl: d.checkerUrl,
            enabled: d.enabled,
            httpMethod: d.httpMethod,
            urlParamName: d.urlParamName,
            scoreJsonPath: d.scoreJsonPath,
            authHeaderName: d.authHeaderName,
            ...(d.authHeaderValue.trim() ? { authHeaderValue: d.authHeaderValue.trim() } : {}),
          }),
        }
      );
      setConnections((prev) => prev.map((c) => (c.pillar === pillar ? updated : c)));
      setNotice(`Saved configuration for ${PILLAR_INFO[pillar].label}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save checker URL.');
    } finally {
      setSavingPillar(null);
    }
  };

  const handleTestPillar = async (pillar: PillarKey) => {
    setTestingPillar(pillar);
    setError(null);
    setNotice(null);
    try {
      await handleSavePillar(pillar);
      const res = await apiRequest<{
        ok: boolean;
        score: number | null;
        error: string | null;
        checkerName: string;
      }>(`/api/external-checkers/${pillar}/test`, {
        method: 'POST',
        body: JSON.stringify({
          targetUrl: targetUrl.trim() || 'https://example.com',
        }),
      });
      await loadConnections();
      if (res.ok && res.score !== null) {
        setNotice(`${res.checkerName} returned score ${res.score}/100.`);
        setManualScores((prev) => ({ ...prev, [pillar]: String(res.score) }));
      } else {
        setError(res.error || `${res.checkerName} test failed.`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Test request failed.');
    } finally {
      setTestingPillar(null);
    }
  };

  const handleRunUnifiedSync = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetUrl.trim()) {
      setError('Enter the website URL you want to check across the 5 websites.');
      return;
    }
    setRunningSync(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiRequest<{
        connections: ExternalCheckerConnectionRecord[];
        website: { id: number; domain: string; url: string };
        audit: { id: number; overallScore: number };
        overallReportId: number | null;
        nullableScores: Record<PillarKey | 'overall', number | null>;
      }>('/api/external-checkers/sync-run', {
        method: 'POST',
        body: JSON.stringify({
          url: targetUrl.trim(),
          fillMissingWithBuiltIn: fillMissingBuiltIn,
        }),
      });
      setConnections(res.connections);
      setLastSyncedResult({
        website: res.website,
        audit: res.audit,
        overallReportId: res.overallReportId,
        nullableScores: res.nullableScores,
      });
      setManualScores({
        seo: res.nullableScores.seo !== null ? String(res.nullableScores.seo) : '',
        aeo: res.nullableScores.aeo !== null ? String(res.nullableScores.aeo) : '',
        aio: res.nullableScores.aio !== null ? String(res.nullableScores.aio) : '',
        geo: res.nullableScores.geo !== null ? String(res.nullableScores.geo) : '',
        eeat: res.nullableScores.eeat !== null ? String(res.nullableScores.eeat) : '',
      });
      setNotice(
        `Synchronized all 5 pillar scores for ${res.website.domain} — Final Overall Score: ${
          res.nullableScores.overall ?? res.audit.overallScore
        }/100.`
      );
      await onSynced?.(res.website.id, res.website.url, res.audit.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unified 5-website sync failed.');
    } finally {
      setRunningSync(false);
    }
  };

  const manualPreview = useMemo(() => {
    const toNum = (s: string) => {
      if (!s.trim()) return null;
      const n = Number(s);
      return Number.isFinite(n) ? Math.max(0, Math.min(100, Math.round(n))) : null;
    };
    const scores = {
      seo: toNum(manualScores.seo),
      aeo: toNum(manualScores.aeo),
      aio: toNum(manualScores.aio),
      geo: toNum(manualScores.geo),
      eeat: toNum(manualScores.eeat),
    };
    return {
      scores,
      ...computeWeightedOverallScore(scores),
    };
  }, [manualScores]);

  const handleSaveManualFiveScores = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetUrl.trim()) {
      setError('Enter the tested website URL above before saving the 5 scores.');
      return;
    }
    setManualSaving(true);
    setError(null);
    setNotice(null);
    try {
      const sources: Partial<Record<PillarKey, string>> = {};
      for (const p of ['seo', 'aeo', 'aio', 'geo', 'eeat'] as PillarKey[]) {
        sources[p] = drafts[p].checkerUrl.trim() || PILLAR_INFO[p].label;
      }
      const res = await apiRequest<{
        website: { id: number; domain: string; url: string };
        audit: { id: number; overallScore: number };
        overallReportId: number | null;
        nullableScores: Record<PillarKey | 'overall', number | null>;
      }>('/api/external-checkers/manual-sync', {
        method: 'POST',
        body: JSON.stringify({
          url: targetUrl.trim(),
          scores: manualPreview.scores,
          sources,
        }),
      });
      setLastSyncedResult(res);
      setNotice(
        `Saved exact 5-website scores for ${res.website.domain} — Final Overall Score: ${res.audit.overallScore}/100.`
      );
      await onSynced?.(res.website.id, res.website.url, res.audit.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save 5-website scores.');
    } finally {
      setManualSaving(false);
    }
  };

  const handleCopy = async (id: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(id);
      window.setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // ignore clipboard error
    }
  };

  const handleRotateToken = async () => {
    setRotatingToken(true);
    try {
      const res = await apiRequest<{ bridgeToken: string }>('/api/external-checkers/rotate-token', {
        method: 'POST',
      });
      setBridgeToken(res.bridgeToken);
      setNotice('Bridge Sync Token rotated in PostgreSQL.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to rotate Bridge Token.');
    } finally {
      setRotatingToken(false);
    }
  };

  const origin = typeof window !== 'undefined' ? window.location.origin : '';

  return (
    <div className="space-y-6">
      {/* Unified Test & Sync Header */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0D1424] p-6 space-y-4">
        <div>
          <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Link2 className="w-5 h-5 text-blue-500" />
            <span>5-Website Checker Connector & Overall Score Sync</span>
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Connect your 5 separate checker websites (SEO, AEO, AIO, GEO, E-E-A-T) via Cloud SQL PostgreSQL (no Firebase). When a URL is tested, SEO AI PRO pulls the exact score returned by each connected website and computes the unified Final Overall Score.
          </p>
        </div>

        <form onSubmit={handleRunUnifiedSync} className="space-y-3">
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
            <div className="relative flex-1">
              <Globe className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={targetUrl}
                onChange={(e) => setTargetUrl(e.target.value)}
                placeholder="Enter website URL to test across all 5 websites (e.g. https://example.com)"
                disabled={runningSync}
                className="w-full pl-9 pr-3 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#080D1A] text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
            <button
              type="submit"
              disabled={runningSync}
              className="px-4 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60 whitespace-nowrap"
            >
              {runningSync ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Syncing 5 Websites...</span>
                </>
              ) : (
                <>
                  <Play className="w-4 h-4" />
                  <span>Fetch & Sync All 5 Checkers</span>
                </>
              )}
            </button>
          </div>

          <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={fillMissingBuiltIn}
              onChange={(e) => setFillMissingBuiltIn(e.target.checked)}
              className="rounded border-slate-300 dark:border-slate-700"
            />
            <span>
              For any checker website not yet connected via API, automatically use SEO AI PRO’s built-in unified analyzer
            </span>
          </label>
        </form>

        {error && (
          <div className="rounded-lg border border-red-300 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-3.5 py-2.5 text-xs text-red-700 dark:text-red-300 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {notice && (
          <div className="rounded-lg border border-emerald-300 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 px-3.5 py-2.5 text-xs text-emerald-700 dark:text-emerald-300 flex items-center justify-between gap-2">
            <span className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{notice}</span>
            </span>
            {lastSyncedResult?.overallReportId && onOpenReport && (
              <button
                type="button"
                onClick={() => onOpenReport(lastSyncedResult.overallReportId)}
                className="font-semibold underline shrink-0"
              >
                Open Report
              </button>
            )}
          </div>
        )}

        {lastSyncedResult && (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 pt-2">
            {(['seo', 'aeo', 'aio', 'geo', 'eeat'] as PillarKey[]).map((p) => (
              <div
                key={p}
                className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#080D1A] p-3"
              >
                <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  {PILLAR_INFO[p].step} · {p.toUpperCase()}
                </div>
                <div className="font-mono tabular-nums text-lg font-bold text-slate-900 dark:text-white mt-0.5">
                  {lastSyncedResult.nullableScores[p] === null
                    ? 'N/A'
                    : `${lastSyncedResult.nullableScores[p]}/100`}
                </div>
              </div>
            ))}
            <div className="rounded-lg border border-blue-200 dark:border-blue-900/60 bg-blue-50/70 dark:bg-blue-950/30 p-3">
              <div className="flex items-center justify-between text-[11px] font-medium text-blue-700 dark:text-blue-300">
                <span>Final Overall</span>
                <Award className="w-3.5 h-3.5" />
              </div>
              <div className="font-mono tabular-nums text-lg font-bold text-blue-600 dark:text-blue-400 mt-0.5">
                {lastSyncedResult.nullableScores.overall ?? lastSyncedResult.audit.overallScore}/100
              </div>
            </div>
          </div>
        )}
      </div>

      {/* 5 External Checker Website Cards */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0D1424] p-6 space-y-4">
        <div>
          <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
            Configure Your 5 Separate Checker Websites
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Enter each checker website’s URL or API endpoint (you can use{' '}
            <code className="font-mono text-blue-600 dark:text-blue-400">{'{url}'}</code> where the tested URL should go, or leave query param as <code className="font-mono">url</code>).
          </p>
        </div>

        {loading ? (
          <div className="h-48 rounded-lg bg-slate-100 dark:bg-slate-800/40 animate-pulse" />
        ) : (
          <div className="space-y-4">
            {(['seo', 'aeo', 'aio', 'geo', 'eeat'] as PillarKey[]).map((pillar) => {
              const info = PILLAR_INFO[pillar];
              const Icon = info.icon;
              const row = connections.find((c) => c.pillar === pillar);
              const draft = drafts[pillar];
              const openExternalHref = draft.checkerUrl.trim()
                ? draft.checkerUrl
                    .trim()
                    .replace(/\{url\}/g, encodeURIComponent(targetUrl.trim() || 'https://example.com'))
                : null;

              return (
                <div
                  key={pillar}
                  className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#080D1A] p-4 space-y-3"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <Icon className="w-4 h-4 text-blue-500 shrink-0" />
                      <div>
                        <div className="text-xs font-bold text-slate-900 dark:text-white">
                          {info.step}. {info.label} ({info.weight})
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-2">
                          {row?.lastStatus === 'connected' ? (
                            <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                              <CheckCircle2 className="w-3 h-3" />
                              Connected{row.lastScore !== null ? ` · Last Score: ${row.lastScore}/100` : ''}
                            </span>
                          ) : row?.lastStatus === 'error' ? (
                            <span className="inline-flex items-center gap-1 text-red-600 dark:text-red-400">
                              <XCircle className="w-3 h-3" />
                              {row.lastError || 'Connection error'}
                            </span>
                          ) : (
                            <span>Not connected externally yet</span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-3">
                      <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={draft.enabled}
                          onChange={(e) =>
                            setDrafts((prev) => ({
                              ...prev,
                              [pillar]: { ...prev[pillar], enabled: e.target.checked },
                            }))
                          }
                        />
                        <span>Use External Site</span>
                      </label>
                      {openExternalHref && (
                        <a
                          href={openExternalHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
                        >
                          <ExternalLink className="w-3 h-3" />
                          <span>Open Site</span>
                        </a>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
                    <div className="md:col-span-5">
                      <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                        External Checker Website / API URL
                      </label>
                      <input
                        type="text"
                        value={draft.checkerUrl}
                        onChange={(e) =>
                          setDrafts((prev) => ({
                            ...prev,
                            [pillar]: {
                              ...prev[pillar],
                              checkerUrl: e.target.value,
                              enabled: e.target.value.trim() ? true : prev[pillar].enabled,
                            },
                          }))
                        }
                        placeholder={`https://your-${pillar}-checker.com/api/check?url={url}`}
                        className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0D1424] text-slate-900 dark:text-white"
                      />
                    </div>

                    <div className="md:col-span-2">
                      <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                        Method
                      </label>
                      <select
                        value={draft.httpMethod}
                        onChange={(e) =>
                          setDrafts((prev) => ({
                            ...prev,
                            [pillar]: {
                              ...prev[pillar],
                              httpMethod: e.target.value === 'POST' ? 'POST' : 'GET',
                            },
                          }))
                        }
                        className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0D1424] text-slate-900 dark:text-white"
                      >
                        <option value="GET">GET</option>
                        <option value="POST">POST</option>
                      </select>
                    </div>

                    <div className="md:col-span-2">
                      <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                        Score JSON Path
                      </label>
                      <input
                        type="text"
                        value={draft.scoreJsonPath}
                        onChange={(e) =>
                          setDrafts((prev) => ({
                            ...prev,
                            [pillar]: { ...prev[pillar], scoreJsonPath: e.target.value },
                          }))
                        }
                        placeholder="auto / data.score"
                        className="w-full px-2.5 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0D1424] text-slate-900 dark:text-white"
                      />
                    </div>

                    <div className="md:col-span-3 flex items-end gap-2">
                      <button
                        type="button"
                        disabled={savingPillar === pillar}
                        onClick={() => void handleSavePillar(pillar)}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0D1424] hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium text-slate-800 dark:text-slate-200 disabled:opacity-50"
                      >
                        <Save className="w-3.5 h-3.5" />
                        <span>{savingPillar === pillar ? 'Saving...' : 'Save'}</span>
                      </button>
                      <button
                        type="button"
                        disabled={testingPillar === pillar || !draft.checkerUrl.trim()}
                        onClick={() => void handleTestPillar(pillar)}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium disabled:opacity-50"
                      >
                        {testingPillar === pillar ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Play className="w-3.5 h-3.5" />
                        )}
                        <span>Test Live</span>
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Direct 5-Website Score Sync (for external browser-only checker websites) */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0D1424] p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
              Direct 5-Website Score Combiner (Same Exact Overall Score)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              If any of your 5 separate checker websites don’t expose a JSON API, check the URL on those 5 websites, enter their exact 5 scores below, and save to synchronize your Dashboard, Reports, and Final Overall Score.
            </p>
          </div>
          <div className="font-mono tabular-nums text-sm font-bold text-blue-600 dark:text-blue-400 shrink-0">
            Preview Overall: {manualPreview.overall === null ? '—' : `${manualPreview.overall}/100`}
          </div>
        </div>

        <form onSubmit={handleSaveManualFiveScores} className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            {(['seo', 'aeo', 'aio', 'geo', 'eeat'] as PillarKey[]).map((p) => (
              <div key={p}>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  {p.toUpperCase()} Score ({PILLAR_INFO[p].weight})
                </label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={manualScores[p]}
                  onChange={(e) =>
                    setManualScores((prev) => ({ ...prev, [p]: e.target.value }))
                  }
                  placeholder="0–100"
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#080D1A] text-slate-900 dark:text-white"
                />
              </div>
            ))}
          </div>

          <button
            type="submit"
            disabled={manualSaving || manualPreview.overall === null}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-medium disabled:opacity-50"
          >
            {manualSaving ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Award className="w-4 h-4" />
            )}
            <span>Sync 5 Scores & Calculate Overall Score</span>
          </button>
        </form>
      </div>

      {/* Two-Way Bridge API for your 5 separate websites (Zero Firebase) */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0D1424] p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-blue-500" />
              <span>Two-Way Bridge API for Your 5 Checker Websites (PostgreSQL Sync)</span>
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Connect your 5 standalone websites directly to SEO AI PRO using these endpoints and your personal Bridge Token — no Firebase required.
            </p>
          </div>
          <button
            type="button"
            disabled={rotatingToken}
            onClick={handleRotateToken}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${rotatingToken ? 'animate-spin' : ''}`} />
            <span>Rotate Token</span>
          </button>
        </div>

        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#080D1A] p-3 flex items-center justify-between gap-2 text-xs">
          <div className="min-w-0">
            <span className="text-slate-500 dark:text-slate-400 mr-2">X-Bridge-Token:</span>
            <code className="font-mono text-slate-900 dark:text-white break-all">
              {bridgeToken || 'Loading...'}
            </code>
          </div>
          <button
            type="button"
            onClick={() => bridgeToken && void handleCopy('token', bridgeToken)}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 shrink-0"
          >
            {copiedKey === 'token' ? (
              <Check className="w-3.5 h-3.5 text-emerald-500" />
            ) : (
              <Copy className="w-3.5 h-3.5" />
            )}
            <span>{copiedKey === 'token' ? 'Copied' : 'Copy'}</span>
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#080D1A] p-3.5 space-y-1.5">
            <div className="font-semibold text-slate-900 dark:text-white">
              Option A — External Website Pulls Identical Score
            </div>
            <p className="text-slate-500 dark:text-slate-400">
              Call from any of your 5 websites so all 5 show the exact same score:
            </p>
            <code className="block font-mono text-[11px] text-blue-600 dark:text-blue-400 break-all">
              GET {origin}/api/bridge/check/seo?url=https://example.com&token={bridgeToken}
            </code>
          </div>

          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#080D1A] p-3.5 space-y-1.5">
            <div className="font-semibold text-slate-900 dark:text-white">
              Option B — External Website Pushes Its Score Here
            </div>
            <p className="text-slate-500 dark:text-slate-400">
              POST from any of your 5 websites with header <code className="font-mono">X-Bridge-Token</code>:
            </p>
            <code className="block font-mono text-[11px] text-blue-600 dark:text-blue-400 break-all">
              POST {origin}/api/bridge/sync → {'{"url":"https://example.com","pillar":"aeo","score":82}'}
            </code>
          </div>
        </div>
      </div>
    </div>
  );
}

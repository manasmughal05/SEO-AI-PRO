import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Award,
  Check,
  CheckCircle2,
  Compass,
  Copy,
  Cpu,
  ExternalLink,
  FileBarChart,
  Globe,
  Info,
  Loader2,
  MessageSquareText,
  Play,
  RefreshCw,
  SearchCheck,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { computeWeightedOverallScore } from '../../lib/scoring';
import { buildSectionUrl } from '../../lib/sync';
import {
  AiRecommendationRecord,
  AuditResultRecord,
  SeoAuditRecord,
  SeoIssueRecord,
  WebsiteRecord,
} from '../../types/seo';

export type PillarKey = 'seo' | 'aeo' | 'aio' | 'geo' | 'eeat';

const PILLAR_ORDER: Array<{
  key: PillarKey;
  step: number;
  label: string;
  weight: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { key: 'seo', step: 1, label: 'SEO', weight: '30%', icon: SearchCheck },
  { key: 'aeo', step: 2, label: 'AEO', weight: '20%', icon: MessageSquareText },
  { key: 'aio', step: 3, label: 'AIO', weight: '15%', icon: Cpu },
  { key: 'geo', step: 4, label: 'GEO', weight: '15%', icon: Compass },
  { key: 'eeat', step: 5, label: 'E-E-A-T', weight: '20%', icon: ShieldCheck },
];

const PILLAR_META: Record<
  PillarKey,
  {
    title: string;
    subtitle: string;
    moduleTag: string;
    categories: string[];
    focusAreas: string[];
  }
> = {
  seo: {
    title: '1. SEO Analysis — Technical & On-Page Foundation',
    subtitle:
      'Audits HTML titles, meta descriptions, H1–H3 structure, canonical tags, robots.txt, sitemap.xml, broken links, image alt text, HTTPS, and mobile viewport readiness.',
    moduleTag: 'SEO',
    categories: ['On-Page SEO', 'Technical SEO', 'SEO'],
    focusAreas: [
      'Title tags, meta descriptions & H1 structure',
      'Robots.txt, XML sitemap & canonical tags',
      'Internal linking & broken link detection',
      'HTTPS, mobile viewport & image alt attributes',
    ],
  },
  aeo: {
    title: '2. AEO Analysis — Answer Engine Optimization',
    subtitle:
      'Evaluates question-based headings, FAQ/HowTo structured data, featured snippet formatting, readability, and direct-answer readiness.',
    moduleTag: 'AEO',
    categories: ['AEO'],
    focusAreas: [
      'Question-based H2/H3 structure',
      'FAQPage & QAPage JSON-LD markup',
      'Lists & tables for featured snippets',
      'Direct answer clarity & readability',
    ],
  },
  aio: {
    title: '3. AIO Analysis — Artificial Intelligence Optimization',
    subtitle:
      'Measures content clarity, semantic topic depth, machine-readable structured data, and entity recognition for AI search crawlers.',
    moduleTag: 'AIO',
    categories: ['AIO', 'On-Page SEO'],
    focusAreas: [
      'Entity recognition & disambiguation',
      'Content clarity & topic consistency',
      'AI-readable HTML heading hierarchy',
      'Machine-readable JSON-LD entities',
    ],
  },
  geo: {
    title: '4. GEO Analysis — Generative Engine Optimization',
    subtitle:
      'Assesses brand entity consistency, citation readiness, outbound authoritative references, and factual trust signals.',
    moduleTag: 'GEO',
    categories: ['GEO', 'Technical SEO'],
    focusAreas: [
      'Brand entity consistency (Organization / og:site_name)',
      'Structured JSON-LD entity graphs',
      'Outbound authoritative references',
      'Content discoverability & citation readiness',
    ],
  },
  eeat: {
    title: '5. E-E-A-T Analysis — Experience, Expertise, Authoritativeness & Trust',
    subtitle:
      'Final pillar evaluating observable Experience, Expertise, Authoritativeness, and Trustworthiness readiness signals before computing the weighted Overall Score.',
    moduleTag: 'E-E-A-T',
    categories: ['E-E-A-T'],
    focusAreas: [
      'Experience: examples & visual proof',
      'Expertise: author bios & schema',
      'Authoritativeness: brand & citations',
      'Trustworthiness: HTTPS, Privacy, Contact',
    ],
  },
};

interface UnifiedPillarPayload {
  website: WebsiteRecord | null;
  audit: SeoAuditRecord | null;
  results: AuditResultRecord[];
  issues: SeoIssueRecord[];
  recommendations: AiRecommendationRecord[];
  overallReportId: number | null;
  nullableScores: {
    seo: number | null;
    aeo: number | null;
    aio: number | null;
    geo: number | null;
    eeat: number | null;
    overall: number | null;
  };
  cached?: boolean;
  aiError?: string | null;
}

interface IntelligenceModuleViewProps {
  pillar: PillarKey;
  selectedWebsiteId: number | null;
  initialUrl?: string | null;
  syncVersion?: number;
  onSelectPillar: (
    next: PillarKey,
    urlOverride?: string | null,
    websiteIdOverride?: number | null
  ) => void;
  onSyncComplete?: (
    websiteId: number,
    testedUrl: string,
    auditId?: number | null
  ) => Promise<void> | void;
  onNavigateDashboard: () => void;
  onOpenReport?: (reportId: number | null) => void;
}

export function IntelligenceModuleView({
  pillar,
  selectedWebsiteId,
  initialUrl,
  syncVersion = 0,
  onSelectPillar,
  onSyncComplete,
  onNavigateDashboard,
  onOpenReport,
}: IntelligenceModuleViewProps) {
  const [payload, setPayload] = useState<UnifiedPillarPayload | null>(null);
  const [urlInput, setUrlInput] = useState(initialUrl ?? '');
  const [loading, setLoading] = useState(true);
  const [testing, setTesting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const autoTestedUrlRef = useRef<string | null>(null);
  const lastAppliedSiteUrlRef = useRef<string | null>(initialUrl ?? null);

  const meta = PILLAR_META[pillar];

  const loadLatestSynced = useCallback(
    async (opts?: { websiteId?: number | null; url?: string | null }) => {
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams();
        const targetId = opts?.websiteId !== undefined ? opts.websiteId : selectedWebsiteId;
        const targetUrl = opts?.url !== undefined ? opts.url : initialUrl;
        if (targetId) params.set('websiteId', String(targetId));
        if (targetUrl) params.set('url', targetUrl);
        const qs = params.toString() ? `?${params.toString()}` : '';
        const data = await apiRequest<UnifiedPillarPayload>(`/api/pillars/latest${qs}`);
        setPayload(data);
        const resolvedUrl = initialUrl?.trim() || data.website?.url || null;
        if (resolvedUrl && resolvedUrl !== lastAppliedSiteUrlRef.current) {
          lastAppliedSiteUrlRef.current = resolvedUrl;
          setUrlInput(resolvedUrl);
        }
        return data;
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load synchronized scores.');
        return null;
      } finally {
        setLoading(false);
      }
    },
    [selectedWebsiteId, initialUrl]
  );

  const runUnifiedUrlTest = useCallback(
    async (targetUrl: string, forceRefresh = false) => {
      const cleaned = targetUrl.trim();
      if (!cleaned) {
        setError('Please enter a valid website URL (e.g. https://example.com).');
        return;
      }
      setTesting(true);
      setError(null);
      setSyncNotice(null);
      try {
        const data = await apiRequest<UnifiedPillarPayload>('/api/pillars/test', {
          method: 'POST',
          body: JSON.stringify({
            url: cleaned,
            forceRefresh,
          }),
        });
        setPayload(data);
        if (data.website) {
          lastAppliedSiteUrlRef.current = data.website.url;
          setUrlInput(data.website.url);
          setSyncNotice(
            data.cached
              ? `Synced canonical PostgreSQL scores for ${data.website.domain} — identical across SEO, AEO, AIO, GEO, and E-E-A-T.`
              : `Live scan finished for ${data.website.domain} — all 5 pillar links synchronized.`
          );
          await onSyncComplete?.(data.website.id, data.website.url, data.audit?.id ?? null);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to analyze website URL.');
      } finally {
        setTesting(false);
      }
    },
    [onSyncComplete]
  );

  useEffect(() => {
    let active = true;
    loadLatestSynced().then((data) => {
      if (!active) return;
      if (
        initialUrl &&
        initialUrl.trim() &&
        (!data?.audit || data.results.length === 0) &&
        autoTestedUrlRef.current !== initialUrl.trim()
      ) {
        autoTestedUrlRef.current = initialUrl.trim();
        void runUnifiedUrlTest(initialUrl.trim(), false);
      }
    });
    return () => {
      active = false;
    };
  }, [pillar, selectedWebsiteId, initialUrl, syncVersion]);

  useEffect(() => {
    if (initialUrl && initialUrl.trim()) {
      lastAppliedSiteUrlRef.current = initialUrl.trim();
      setUrlInput(initialUrl.trim());
    }
  }, [initialUrl]);

  const results = payload?.results ?? [];
  const issues = (payload?.issues ?? []).filter((i) => meta.categories.includes(i.category));
  const recommendations = (payload?.recommendations ?? []).filter(
    (r) =>
      r.module.toUpperCase() === meta.moduleTag ||
      (pillar === 'seo' && r.module.toUpperCase() === 'SEO')
  );

  const getNullableScoreForPillar = (r: AuditResultRecord, key: PillarKey): number | null => {
    const detail = r.moduleDetails?.[key];
    if (detail && detail.available === false) return null;
    if (key === 'seo') return r.seoScore;
    if (key === 'aeo') return r.aeoScore;
    if (key === 'aio') return r.aioScore;
    if (key === 'geo') return r.geoScore;
    return r.eeatScore;
  };

  const allPillarAverages = payload?.nullableScores ?? {
    seo: null,
    aeo: null,
    aio: null,
    geo: null,
    eeat: null,
  };
  const weightedOverall = computeWeightedOverallScore({
    seo: allPillarAverages.seo,
    aeo: allPillarAverages.aeo,
    aio: allPillarAverages.aio,
    geo: allPillarAverages.geo,
    eeat: allPillarAverages.eeat,
  });
  const finalOverallScore = payload?.nullableScores?.overall ?? weightedOverall.overall;
  const avgScore = allPillarAverages[pillar];

  const latestDetail = results[0]?.moduleDetails?.[pillar];
  const eeatSubAverages =
    pillar === 'eeat' && results.length > 0
      ? (() => {
          const subs = results
            .map((r) => r.moduleDetails?.eeat?.subScores)
            .filter((s): s is NonNullable<typeof s> => Boolean(s));
          if (!subs.length) return null;
          const avgSub = (vals: Array<number | null>) => {
            const v = vals.filter((x): x is number => typeof x === 'number');
            return v.length ? Math.round(v.reduce((a, b) => a + b, 0) / v.length) : null;
          };
          return {
            experience: avgSub(subs.map((s) => s.experience)),
            expertise: avgSub(subs.map((s) => s.expertise)),
            authoritativeness: avgSub(subs.map((s) => s.authoritativeness)),
            trustworthiness: avgSub(subs.map((s) => s.trustworthiness)),
          };
        })()
      : null;

  const currentIdx = PILLAR_ORDER.findIndex((p) => p.key === pillar);
  const nextPillar =
    currentIdx >= 0 && currentIdx < PILLAR_ORDER.length - 1
      ? PILLAR_ORDER[currentIdx + 1]
      : null;

  const activeShareUrl = buildSectionUrl(pillar, {
    url: payload?.website?.url ?? (urlInput.trim() || null),
    websiteId: payload?.website?.id ?? selectedWebsiteId,
  });

  const handleCopyDirectLink = async () => {
    try {
      await navigator.clipboard.writeText(activeShareUrl);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      // clipboard fallback ignored
    }
  };

  return (
    <div className="space-y-6">
      {/* Live URL Tester & Direct 5-Link Sync Bar */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0D1424] p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-sm font-bold text-slate-900 dark:text-white">
              Test Any Website URL ({meta.moduleTag} Checker — Connected to All 5 Pillars)
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Testing a URL here or opening any of the 5 pillar links below returns the exact same synchronized SEO, AEO, AIO, GEO, E-E-A-T, and Overall scores from PostgreSQL.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleCopyDirectLink}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              {copiedLink ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedLink ? 'Link Copied' : `Copy ${meta.moduleTag} Link`}</span>
            </button>
            <a
              href={activeShareUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>Open in New Tab</span>
            </a>
          </div>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void runUnifiedUrlTest(urlInput, false);
          }}
          className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5"
        >
          <div className="relative flex-1">
            <Globe className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              placeholder="https://example.com or example.com"
              disabled={testing}
              className="w-full pl-9 pr-3 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#080D1A] text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
          <button
            type="submit"
            disabled={testing}
            className="px-4 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60 whitespace-nowrap"
          >
            {testing ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Analyzing...</span>
              </>
            ) : (
              <>
                <Play className="w-4 h-4" />
                <span>Test URL & Sync</span>
              </>
            )}
          </button>
          <button
            type="button"
            disabled={testing || !urlInput.trim()}
            onClick={() => void runUnifiedUrlTest(urlInput, true)}
            className="px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50 whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${testing ? 'animate-spin' : ''}`} />
            <span>Re-scan Live</span>
          </button>
        </form>

        {error && (
          <div className="rounded-lg border border-red-300 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-3.5 py-2.5 text-xs text-red-700 dark:text-red-300 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {syncNotice && (
          <div className="rounded-lg border border-emerald-300 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 px-3.5 py-2.5 text-xs text-emerald-700 dark:text-emerald-300 flex items-center justify-between gap-2">
            <span className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{syncNotice}</span>
            </span>
            {payload?.overallReportId && onOpenReport && (
              <button
                type="button"
                onClick={() => onOpenReport(payload.overallReportId)}
                className="font-semibold underline shrink-0"
              >
                View Overall Report
              </button>
            )}
          </div>
        )}
      </div>

      {/* 5-Pillar Process Stepper ending with Overall Score */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0D1424] p-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-3">
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Synchronized 5-Pillar Scores
            {payload?.website ? ` — ${payload.website.domain}` : ''}
          </div>
          {nextPillar && (
            <button
              type="button"
              onClick={() =>
                onSelectPillar(
                  nextPillar.key,
                  payload?.website?.url ?? (urlInput.trim() || null),
                  payload?.website?.id ?? selectedWebsiteId
                )
              }
              className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline self-start sm:self-auto"
            >
              <span>
                Next: {nextPillar.step}. {nextPillar.label}
              </span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
          {PILLAR_ORDER.map((item) => {
            const Icon = item.icon;
            const active = item.key === pillar;
            const scoreVal = allPillarAverages[item.key];
            const directHref = buildSectionUrl(item.key, {
              url: payload?.website?.url ?? (urlInput.trim() || null),
              websiteId: payload?.website?.id ?? selectedWebsiteId,
            });
            return (
              <div
                key={item.key}
                className={`rounded-lg border p-3 transition-colors flex flex-col justify-between ${
                  active
                    ? 'border-blue-600 bg-blue-600 text-white'
                    : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#080D1A] text-slate-900 dark:text-slate-100 hover:border-blue-400 dark:hover:border-blue-700'
                }`}
              >
                <button
                  type="button"
                  onClick={() =>
                    onSelectPillar(
                      item.key,
                      payload?.website?.url ?? (urlInput.trim() || null),
                      payload?.website?.id ?? selectedWebsiteId
                    )
                  }
                  className="text-left w-full"
                >
                  <div className="flex items-center justify-between gap-1 text-[11px]">
                    <span
                      className={`font-medium ${
                        active ? 'text-blue-100' : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {item.step}. {item.label} ({item.weight})
                    </span>
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                  </div>
                  <div className="font-mono tabular-nums text-lg font-bold mt-1">
                    {results.length === 0
                      ? '—'
                      : scoreVal === null
                        ? 'N/A'
                        : `${scoreVal}/100`}
                  </div>
                </button>
                <a
                  href={directHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`mt-2 inline-flex items-center gap-1 text-[10px] font-medium hover:underline ${
                    active ? 'text-blue-100' : 'text-blue-600 dark:text-blue-400'
                  }`}
                >
                  <ExternalLink className="w-2.5 h-2.5" />
                  <span>Open {item.label} Link</span>
                </a>
              </div>
            );
          })}

          <div className="rounded-lg border border-blue-200 dark:border-blue-900/60 bg-blue-50/60 dark:bg-blue-950/30 p-3 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between gap-1 text-[11px] font-medium text-blue-700 dark:text-blue-300">
                <span>Final Overall</span>
                <Award className="w-3.5 h-3.5 shrink-0" />
              </div>
              <div className="font-mono tabular-nums text-lg font-bold text-blue-600 dark:text-blue-400 mt-1">
                {results.length === 0 || finalOverallScore === null
                  ? '—'
                  : `${finalOverallScore}/100`}
              </div>
            </div>
            {payload?.overallReportId && onOpenReport ? (
              <button
                type="button"
                onClick={() => onOpenReport(payload.overallReportId)}
                className="mt-2 inline-flex items-center gap-1 text-[10px] font-medium text-blue-700 dark:text-blue-300 hover:underline text-left"
              >
                <FileBarChart className="w-2.5 h-2.5" />
                <span>Full Report</span>
              </button>
            ) : (
              <span className="mt-2 text-[10px] text-blue-600/70 dark:text-blue-400/70">
                Weighted 30/20/15/15/20
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Header Banner */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0D1424] p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
              {meta.title}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-2xl">
              {meta.subtitle}
            </p>
          </div>
          <div className="text-left sm:text-right shrink-0">
            <div className="text-xs text-slate-500 dark:text-slate-400">
              {payload?.website ? `${payload.website.domain} · ` : ''}
              {meta.moduleTag} Score
            </div>
            <div className="font-mono tabular-nums text-3xl font-bold text-blue-600 dark:text-blue-400 mt-0.5">
              {results.length === 0
                ? '—'
                : avgScore === null
                  ? 'Not Available'
                  : `${avgScore}/100`}
            </div>
          </div>
        </div>

        {pillar === 'eeat' && (
          <div className="mt-4 rounded-lg border border-blue-200 dark:border-blue-900/60 bg-blue-50/70 dark:bg-blue-950/30 p-3 flex items-start gap-2 text-xs text-blue-800 dark:text-blue-200">
            <Info className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              E-E-A-T is a quality assessment framework, not a directly measurable Google ranking
              score. These metrics represent SEO AI PRO’s estimated readiness assessment from
              observable HTML, schema, HTTPS, and trust-page signals.
            </span>
          </div>
        )}

        {(pillar === 'aio' || pillar === 'geo') && (
          <div className="mt-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#080D1A] p-3 flex items-start gap-2 text-xs text-slate-600 dark:text-slate-300">
            <Info className="w-4 h-4 shrink-0 mt-0.5 text-blue-500" />
            <span>
              {pillar === 'aio'
                ? 'Scores measure structural AI readiness from crawled HTML and schema. Proprietary AI search rankings are not claimed without an authorized external tracking API.'
                : 'Scores evaluate citation readiness and brand entity markup from crawled pages. External brand mentions and live AI citation counts are never fabricated.'}
            </span>
          </div>
        )}

        {eeatSubAverages && (
          <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[
              { label: 'Experience', val: eeatSubAverages.experience },
              { label: 'Expertise', val: eeatSubAverages.expertise },
              { label: 'Authoritativeness', val: eeatSubAverages.authoritativeness },
              { label: 'Trustworthiness', val: eeatSubAverages.trustworthiness },
            ].map((item) => (
              <div
                key={item.label}
                className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#080D1A]"
              >
                <div className="text-xs text-slate-500 dark:text-slate-400">{item.label}</div>
                <div className="font-mono tabular-nums text-xl font-bold text-slate-900 dark:text-white mt-0.5">
                  {item.val === null ? 'Not Available' : `${item.val}/100`}
                </div>
              </div>
            ))}
          </div>
        )}

        <div className="mt-5 pt-4 border-t border-slate-200 dark:border-slate-800/80 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          {meta.focusAreas.map((area) => (
            <div
              key={area}
              className="p-3 rounded-lg bg-slate-50 dark:bg-[#080D1A] border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300"
            >
              {area}
            </div>
          ))}
        </div>
      </div>

      {/* Gemini AI Sub-Report Highlights when available */}
      {latestDetail?.highlights && Object.keys(latestDetail.highlights).length > 0 && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0D1424] p-6">
          <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white mb-4">
            {meta.moduleTag} Intelligence Breakdown
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            {Object.entries(latestDetail.highlights).map(([key, val]) => {
              const label = key
                .replace(/([A-Z])/g, ' $1')
                .replace(/^./, (s) => s.toUpperCase());
              return (
                <div
                  key={key}
                  className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#080D1A]"
                >
                  <div className="font-semibold text-slate-900 dark:text-white mb-1.5">
                    {label}
                  </div>
                  {Array.isArray(val) ? (
                    val.length > 0 ? (
                      <ul className="space-y-1 text-slate-600 dark:text-slate-300">
                        {val.map((item, i) => (
                          <li key={i}>• {item}</li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-slate-500">Not Available</p>
                    )
                  ) : (
                    <p className="text-slate-600 dark:text-slate-300 leading-relaxed">{val}</p>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {loading || testing ? (
        <div className="h-48 rounded-xl bg-white dark:bg-[#0D1424] border border-slate-200 dark:border-slate-800 animate-pulse" />
      ) : results.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-800 bg-white dark:bg-[#0D1424] p-10 text-center">
          <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
            No {meta.moduleTag} analysis records for this URL yet
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Enter a website URL in the box above and click "Test URL & Sync" or return to the
            Dashboard to analyze a site.
          </p>
          <button
            type="button"
            onClick={onNavigateDashboard}
            className="mt-4 px-4 py-2 text-xs font-medium rounded-lg bg-blue-600 hover:bg-blue-700 text-white"
          >
            Analyze on Dashboard
          </button>
        </div>
      ) : (
        <>
          {/* URL Pillar Breakdown */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0D1424] p-6">
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white mb-4">
              Page-Level {meta.moduleTag} Signals ({results.length} URLs in latest audit)
            </h3>
            <div className="space-y-4">
              {results.slice(0, 12).map((r) => {
                const detail = r.moduleDetails?.[pillar];
                const scoreVal = getNullableScoreForPillar(r, pillar);
                return (
                  <div
                    key={r.id}
                    className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#080D1A] p-4"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-2">
                      <span className="font-mono text-xs font-semibold text-slate-900 dark:text-white break-all">
                        {r.pageUrl}
                      </span>
                      <span className="font-mono tabular-nums text-sm font-bold text-blue-600 dark:text-blue-400 shrink-0">
                        {scoreVal === null ? 'Not Available' : `${scoreVal}/100`}
                      </span>
                    </div>
                    {detail && (
                      <>
                        <p className="text-xs text-slate-600 dark:text-slate-400 mb-3">
                          {detail.unavailableReason || detail.summary}
                        </p>
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                          {detail.checks.map((chk, idx) => (
                            <div
                              key={idx}
                              className="flex items-center justify-between gap-2 px-3 py-2 rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1424] text-xs"
                            >
                              <span className="flex items-center gap-1.5 min-w-0">
                                {chk.passed ? (
                                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                                ) : (
                                  <XCircle className="w-3.5 h-3.5 text-red-500 shrink-0" />
                                )}
                                <span className="truncate text-slate-700 dark:text-slate-300">
                                  {chk.name}
                                </span>
                              </span>
                              <span className="font-mono text-slate-500 dark:text-slate-400 shrink-0">
                                {chk.value}
                              </span>
                            </div>
                          ))}
                        </div>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Issues & AI Recommendations for this Pillar */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-6 rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0D1424] p-5">
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white mb-3">
                Detected {meta.moduleTag} Gaps ({issues.length})
              </h3>
              {issues.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  No specific {meta.moduleTag} issues detected.
                </p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800/60 text-xs">
                  {issues.slice(0, 10).map((iss) => (
                    <div key={iss.id} className="py-3">
                      <div className="font-medium text-slate-900 dark:text-white">{iss.title}</div>
                      <p className="text-slate-600 dark:text-slate-400 mt-1">{iss.recommendation}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="lg:col-span-6 rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0D1424] p-5">
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white mb-3">
                AI Optimization Recommendations ({recommendations.length})
              </h3>
              {recommendations.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  No AI recommendations generated for this module yet.
                </p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800/60 text-xs">
                  {recommendations.slice(0, 8).map((rec) => (
                    <div key={rec.id} className="py-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-900 dark:text-white">
                          {rec.title}
                        </span>
                        <span className="font-mono text-blue-600 dark:text-blue-400">
                          {rec.module} · {rec.priority}
                        </span>
                      </div>
                      <p className="text-slate-600 dark:text-slate-400 mt-1">{rec.rationale}</p>
                      {rec.suggestedTitle && (
                        <div className="mt-2 text-slate-700 dark:text-slate-300 font-mono text-[11px]">
                          Suggested Title: {rec.suggestedTitle}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

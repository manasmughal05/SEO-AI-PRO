import crypto from 'node:crypto';
import * as cheerio from 'cheerio';
import { and, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  AuditModuleBreakdown,
  externalCheckerConnections,
  reports,
  seoAudits,
  userProfiles,
  websites,
  websiteUrls,
  auditResults,
} from '../db/schema.ts';
import { computeWeightedOverallScore } from '../lib/scoring.ts';
import { validatePublicUrl } from './ssrf.ts';

export type CheckerPillar = 'seo' | 'aeo' | 'aio' | 'geo' | 'eeat';

export const CHECKER_PILLARS: Array<{
  pillar: CheckerPillar;
  defaultName: string;
}> = [
  { pillar: 'seo', defaultName: 'SEO Checker Website' },
  { pillar: 'aeo', defaultName: 'AEO Checker Website' },
  { pillar: 'aio', defaultName: 'AIO Checker Website' },
  { pillar: 'geo', defaultName: 'GEO Checker Website' },
  { pillar: 'eeat', defaultName: 'E-E-A-T Checker Website' },
];

export interface ExternalCheckerResult {
  pillar: CheckerPillar;
  checkerName: string;
  checkerUrl: string;
  ok: boolean;
  score: number | null;
  summary: string | null;
  error: string | null;
}

export async function ensureUserCheckerConnections(userId: number) {
  const existing = await db
    .select()
    .from(externalCheckerConnections)
    .where(eq(externalCheckerConnections.userId, userId));

  const existingPillars = new Set(existing.map((r) => r.pillar));
  const missing = CHECKER_PILLARS.filter((c) => !existingPillars.has(c.pillar));

  if (missing.length > 0) {
    await db.insert(externalCheckerConnections).values(
      missing.map((m) => ({
        userId,
        pillar: m.pillar,
        checkerName: m.defaultName,
        checkerUrl: null,
        enabled: false,
        httpMethod: 'GET',
        urlParamName: 'url',
        scoreJsonPath: null,
        lastStatus: 'idle',
      }))
    );
  }

  const all = await db
    .select()
    .from(externalCheckerConnections)
    .where(eq(externalCheckerConnections.userId, userId));

  const orderMap = new Map(CHECKER_PILLARS.map((c, idx) => [c.pillar, idx]));
  return all.sort(
    (a, b) => (orderMap.get(a.pillar as CheckerPillar) ?? 99) - (orderMap.get(b.pillar as CheckerPillar) ?? 99)
  );
}

export function sanitizeConnectionForClient(
  row: typeof externalCheckerConnections.$inferSelect
) {
  return {
    id: row.id,
    pillar: row.pillar as CheckerPillar,
    checkerName: row.checkerName,
    checkerUrl: row.checkerUrl,
    enabled: row.enabled,
    httpMethod: row.httpMethod,
    urlParamName: row.urlParamName,
    scoreJsonPath: row.scoreJsonPath,
    authHeaderName: row.authHeaderName,
    hasAuthHeader: Boolean(row.authHeaderValue),
    lastStatus: row.lastStatus,
    lastError: row.lastError,
    lastScore: row.lastScore,
    lastCheckedUrl: row.lastCheckedUrl,
    lastSyncedAt: row.lastSyncedAt,
    updatedAt: row.updatedAt,
  };
}

export async function getOrCreateUserBridgeToken(userId: number): Promise<string> {
  const [profile] = await db
    .select()
    .from(userProfiles)
    .where(eq(userProfiles.userId, userId))
    .limit(1);

  if (profile?.bridgeToken) {
    return profile.bridgeToken;
  }

  const token = `seopro_${crypto.randomBytes(24).toString('hex')}`;
  if (profile) {
    await db
      .update(userProfiles)
      .set({ bridgeToken: token, updatedAt: new Date() })
      .where(eq(userProfiles.userId, userId));
  } else {
    await db.insert(userProfiles).values({
      userId,
      bridgeToken: token,
    });
  }
  return token;
}

export async function rotateUserBridgeToken(userId: number): Promise<string> {
  const token = `seopro_${crypto.randomBytes(24).toString('hex')}`;
  await db
    .update(userProfiles)
    .set({ bridgeToken: token, updatedAt: new Date() })
    .where(eq(userProfiles.userId, userId));
  return token;
}

function getByDotPath(obj: unknown, pathExpr: string): unknown {
  const parts = pathExpr
    .split('.')
    .map((p) => p.trim())
    .filter(Boolean);
  let cur: unknown = obj;
  for (const part of parts) {
    if (cur === null || typeof cur !== 'object') return undefined;
    cur = (cur as Record<string, unknown>)[part];
  }
  return cur;
}

function parseFiniteScore(val: unknown): number | null {
  if (typeof val === 'number' && Number.isFinite(val)) {
    return Math.max(0, Math.min(100, Math.round(val)));
  }
  if (typeof val === 'string') {
    const cleaned = val.trim().replace(/\/100$/i, '').replace(/%$/, '').trim();
    if (!cleaned) return null;
    const n = Number(cleaned);
    if (Number.isFinite(n)) {
      return Math.max(0, Math.min(100, Math.round(n)));
    }
  }
  return null;
}

function extractScoreFromJson(
  data: unknown,
  pillar: CheckerPillar,
  customPath?: string | null
): { score: number | null; summary: string | null } {
  if (!data || typeof data !== 'object') return { score: null, summary: null };
  const record = data as Record<string, unknown>;

  if (customPath && customPath.trim()) {
    const customVal = getByDotPath(record, customPath.trim());
    const parsed = parseFiniteScore(customVal);
    if (parsed !== null) {
      return {
        score: parsed,
        summary: typeof record.summary === 'string' ? record.summary : null,
      };
    }
  }

  const candidatePaths = [
    `${pillar}Score`,
    `scores.${pillar}`,
    `nullableScores.${pillar}`,
    'score',
    'overallScore',
    'result.score',
    `result.${pillar}Score`,
    'data.score',
    `data.${pillar}Score`,
    'rating',
    'value',
  ];

  for (const path of candidatePaths) {
    const candidate = getByDotPath(record, path);
    const parsed = parseFiniteScore(candidate);
    if (parsed !== null) {
      const summary =
        typeof record.summary === 'string'
          ? record.summary
          : typeof getByDotPath(record, 'data.summary') === 'string'
            ? String(getByDotPath(record, 'data.summary'))
            : null;
      return { score: parsed, summary };
    }
  }

  return { score: null, summary: null };
}

function extractScoreFromHtml(
  html: string,
  pillar: CheckerPillar
): { score: number | null; summary: string | null } {
  const $ = cheerio.load(html);

  const metaCandidates = [
    $(`meta[name="${pillar}-score"]`).attr('content'),
    $('meta[name="checker-score"]').attr('content'),
    $('meta[name="seo-ai-pro-score"]').attr('content'),
    $(`[data-${pillar}-score]`).first().attr(`data-${pillar}-score`),
    $('[data-checker-score]').first().attr('data-checker-score'),
  ];

  for (const raw of metaCandidates) {
    const parsed = parseFiniteScore(raw);
    if (parsed !== null) {
      return { score: parsed, summary: null };
    }
  }

  let jsonScore: { score: number | null; summary: string | null } = {
    score: null,
    summary: null,
  };
  $('script[type="application/json"]').each((_, el) => {
    if (jsonScore.score !== null) return;
    const raw = $(el).html();
    if (!raw) return;
    try {
      const parsed = JSON.parse(raw);
      const found = extractScoreFromJson(parsed, pillar);
      if (found.score !== null) jsonScore = found;
    } catch {
      // ignore invalid JSON script tags
    }
  });

  return jsonScore;
}

export async function testSingleExternalChecker(
  conn: typeof externalCheckerConnections.$inferSelect,
  targetUrl: string
): Promise<ExternalCheckerResult> {
  const pillar = conn.pillar as CheckerPillar;
  if (!conn.checkerUrl || !conn.checkerUrl.trim()) {
    return {
      pillar,
      checkerName: conn.checkerName,
      checkerUrl: '',
      ok: false,
      score: null,
      summary: null,
      error: 'No external checker website URL configured.',
    };
  }

  try {
    const validatedTarget = await validatePublicUrl(targetUrl);
    const normalizedTarget = validatedTarget.toString();
    const rawEndpoint = conn.checkerUrl.trim();
    const paramName = (conn.urlParamName || 'url').trim();

    let requestUrl = rawEndpoint;
    if (rawEndpoint.includes('{url}')) {
      requestUrl = rawEndpoint.replace(/\{url\}/g, encodeURIComponent(normalizedTarget));
    } else if ((conn.httpMethod || 'GET').toUpperCase() === 'GET') {
      const u = new URL(rawEndpoint);
      u.searchParams.set(paramName, normalizedTarget);
      requestUrl = u.toString();
    }

    const validatedEndpoint = await validatePublicUrl(requestUrl);
    const headers: Record<string, string> = {
      Accept: 'application/json, text/html;q=0.9',
      'User-Agent': 'SEO-AI-PRO-Bridge/1.0',
    };
    if (conn.authHeaderName && conn.authHeaderValue) {
      headers[conn.authHeaderName.trim()] = conn.authHeaderValue;
    }

    const method = (conn.httpMethod || 'GET').toUpperCase() === 'POST' ? 'POST' : 'GET';
    if (method === 'POST') {
      headers['Content-Type'] = 'application/json';
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8500);

    try {
      const res = await fetch(validatedEndpoint.toString(), {
        method,
        headers,
        body:
          method === 'POST'
            ? JSON.stringify({ [paramName]: normalizedTarget, pillar })
            : undefined,
        signal: controller.signal,
      });

      const contentType = (res.headers.get('content-type') || '').toLowerCase();
      const text = await res.text();

      if (!res.ok) {
        return {
          pillar,
          checkerName: conn.checkerName,
          checkerUrl: rawEndpoint,
          ok: false,
          score: null,
          summary: null,
          error: `External checker returned HTTP ${res.status}.`,
        };
      }

      if (contentType.includes('application/json') || text.trim().startsWith('{')) {
        try {
          const parsedJson = JSON.parse(text);
          const extracted = extractScoreFromJson(parsedJson, pillar, conn.scoreJsonPath);
          if (extracted.score === null) {
            return {
              pillar,
              checkerName: conn.checkerName,
              checkerUrl: rawEndpoint,
              ok: false,
              score: null,
              summary: null,
              error: `Connected to ${validatedEndpoint.hostname}, but no numeric score (0–100) found in JSON. Set "Score JSON Path" (e.g. data.score).`,
            };
          }
          return {
            pillar,
            checkerName: conn.checkerName,
            checkerUrl: rawEndpoint,
            ok: true,
            score: extracted.score,
            summary: extracted.summary,
            error: null,
          };
        } catch {
          // fall through to HTML parsing
        }
      }

      const htmlExtracted = extractScoreFromHtml(text, pillar);
      if (htmlExtracted.score !== null) {
        return {
          pillar,
          checkerName: conn.checkerName,
          checkerUrl: rawEndpoint,
          ok: true,
          score: htmlExtracted.score,
          summary: htmlExtracted.summary,
          error: null,
        };
      }

      return {
        pillar,
        checkerName: conn.checkerName,
        checkerUrl: rawEndpoint,
        ok: false,
        score: null,
        summary: null,
        error: `Reachable (${validatedEndpoint.hostname}), but the page returned HTML without a machine-readable score tag or JSON API. Use a JSON endpoint or push via Bridge Sync.`,
      };
    } finally {
      clearTimeout(timer);
    }
  } catch (err) {
    return {
      pillar,
      checkerName: conn.checkerName,
      checkerUrl: conn.checkerUrl,
      ok: false,
      score: null,
      summary: null,
      error: err instanceof Error ? err.message : 'Connection failed.',
    };
  }
}

export async function queryConnectedExternalCheckers(
  userId: number,
  targetUrl: string
): Promise<Partial<Record<CheckerPillar, ExternalCheckerResult>>> {
  const connections = await ensureUserCheckerConnections(userId);
  const active = connections.filter((c) => c.enabled && c.checkerUrl && c.checkerUrl.trim());
  if (active.length === 0) return {};

  const results = await Promise.all(
    active.map(async (conn) => {
      const outcome = await testSingleExternalChecker(conn, targetUrl);
      await db
        .update(externalCheckerConnections)
        .set({
          lastStatus: outcome.ok ? 'connected' : 'error',
          lastError: outcome.error,
          lastScore: outcome.score,
          lastCheckedUrl: targetUrl,
          lastSyncedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(externalCheckerConnections.id, conn.id));
      return outcome;
    })
  );

  const map: Partial<Record<CheckerPillar, ExternalCheckerResult>> = {};
  for (const r of results) {
    map[r.pillar] = r;
  }
  return map;
}

export async function saveSyncedFiveWebsiteAudit(params: {
  userId: number;
  targetUrl: string;
  scores: {
    seo: number | null;
    aeo: number | null;
    aio: number | null;
    geo: number | null;
    eeat: number | null;
  };
  sources?: Partial<Record<CheckerPillar, string>>;
}) {
  const parsed = await validatePublicUrl(params.targetUrl);
  const domain = parsed.hostname;
  const normalizedUrl = parsed.toString();

  const weighted = computeWeightedOverallScore(params.scores);
  if (weighted.overall === null) {
    throw new Error('Provide at least one valid score (0–100) from the 5 checker websites.');
  }

  const seoVal = params.scores.seo ?? 0;
  const aeoVal = params.scores.aeo ?? 0;
  const aioVal = params.scores.aio ?? 0;
  const geoVal = params.scores.geo ?? 0;
  const eeatVal = params.scores.eeat ?? 0;
  const overallVal = weighted.overall;

  let [site] = await db
    .select()
    .from(websites)
    .where(and(eq(websites.userId, params.userId), eq(websites.domain, domain)))
    .limit(1);

  if (!site) {
    const [inserted] = await db
      .insert(websites)
      .values({
        userId: params.userId,
        name: domain,
        url: normalizedUrl,
        domain,
        targetKeywords: [],
      })
      .returning();
    site = inserted;
  }

  const now = new Date();
  const summaryText = `Synchronized 5-Website Checker Audit for ${domain}. SEO ${
    params.scores.seo ?? 'N/A'
  } · AEO ${params.scores.aeo ?? 'N/A'} · AIO ${params.scores.aio ?? 'N/A'} · GEO ${
    params.scores.geo ?? 'N/A'
  } · E-E-A-T ${params.scores.eeat ?? 'N/A'} → Final Overall ${overallVal}/100.`;

  const [auditRow] = await db
    .insert(seoAudits)
    .values({
      userId: params.userId,
      websiteId: site.id,
      status: 'completed',
      pagesCrawled: 1,
      crawlLimit: 1,
      seoScore: seoVal,
      aeoScore: aeoVal,
      aioScore: aioVal,
      geoScore: geoVal,
      eeatScore: eeatVal,
      overallScore: overallVal,
      summary: summaryText,
      startedAt: now,
      completedAt: now,
    })
    .returning();

  const [urlRow] = await db
    .insert(websiteUrls)
    .values({
      userId: params.userId,
      websiteId: site.id,
      url: normalizedUrl,
      path: parsed.pathname || '/',
      statusCode: 200,
      wordCount: 0,
      loadTimeMs: 0,
      lastAnalyzedAt: now,
    })
    .returning();

  const makeDetail = (pillar: CheckerPillar, score: number | null) => {
    const src = params.sources?.[pillar] || 'Connected External Checker Website';
    return {
      score,
      available: score !== null,
      unavailableReason: score === null ? 'Not provided by external checker.' : null,
      summary:
        score !== null
          ? `Exact score synced from ${src}: ${score}/100.`
          : 'Score not provided for this pillar.',
      strengths: score !== null ? [`Synced from ${src} (${score}/100)`] : [],
      gaps: [],
      checks: [
        {
          name: `External ${pillar.toUpperCase()} Checker Source`,
          passed: score !== null && score >= 60,
          value: score !== null ? `${score}/100` : 'N/A',
          impact: 'high' as const,
        },
      ],
    };
  };

  const moduleDetails: AuditModuleBreakdown = {
    pageType: '5-Website Synced Audit',
    incompleteDataNote: weighted.incompleteDataNote,
    seo: makeDetail('seo', params.scores.seo),
    aeo: makeDetail('aeo', params.scores.aeo),
    aio: makeDetail('aio', params.scores.aio),
    geo: makeDetail('geo', params.scores.geo),
    eeat: makeDetail('eeat', params.scores.eeat),
  };

  const [resultRow] = await db
    .insert(auditResults)
    .values({
      userId: params.userId,
      auditId: auditRow.id,
      websiteId: site.id,
      websiteUrlId: urlRow.id,
      pageUrl: normalizedUrl,
      statusCode: 200,
      loadTimeMs: 0,
      wordCount: 0,
      seoScore: seoVal,
      aeoScore: aeoVal,
      aioScore: aioVal,
      geoScore: geoVal,
      eeatScore: eeatVal,
      overallScore: overallVal,
      moduleDetails,
      detectedProblems: [],
      priorityLevel: overallVal >= 75 ? 'low' : overallVal >= 50 ? 'medium' : 'high',
      recommendedFixes: [],
      analyzedAt: now,
    })
    .returning();

  const [reportRow] = await db
    .insert(reports)
    .values({
      userId: params.userId,
      websiteId: site.id,
      auditId: auditRow.id,
      title: `5-Website Synced Overall Report: ${domain}`,
      reportType: 'site_audit',
      pageUrl: normalizedUrl,
      seoScore: seoVal,
      aeoScore: aeoVal,
      aioScore: aioVal,
      geoScore: geoVal,
      eeatScore: eeatVal,
      overallScore: overallVal,
      reportData: {
        summary: summaryText,
        syncedSources: params.sources ?? {},
        overallReport: {
          websiteName: site.name,
          websiteUrl: normalizedUrl,
          domain,
          analysisDate: now.toISOString(),
          totalPagesAnalyzed: 1,
          scoringFormula:
            'Overall = (SEO × 0.30) + (AEO × 0.20) + (AIO × 0.15) + (GEO × 0.15) + (E-E-A-T × 0.20)',
          scores: {
            seo: params.scores.seo,
            aeo: params.scores.aeo,
            aio: params.scores.aio,
            geo: params.scores.geo,
            eeat: params.scores.eeat,
            overall: overallVal,
            eeatSubScores: {
              experience: null,
              expertise: null,
              authoritativeness: null,
              trustworthiness: null,
            },
          },
          incompleteDataNote: weighted.incompleteDataNote,
          issueCounts: { critical: 0, high: 0, medium: 0, low: 0 },
          duplicateSignals: {
            duplicateTitles: [],
            duplicateMetaDescriptions: [],
            nearDuplicatePages: [],
          },
          subReports: {
            technicalSeo: `Synced SEO Checker score: ${params.scores.seo ?? 'N/A'}/100.`,
            aiSearchOptimization: `Synced AEO ${params.scores.aeo ?? 'N/A'} · AIO ${params.scores.aio ?? 'N/A'} · GEO ${params.scores.geo ?? 'N/A'}.`,
            contentQuality: 'Values synced directly from connected external checker websites.',
            websiteTrust: `Synced E-E-A-T Checker score: ${params.scores.eeat ?? 'N/A'}/100.`,
            mobileOptimization: 'See individual external checker websites for device breakdown.',
            pagePerformance: 'Synced via 5-Website Connector.',
          },
          recommendedFixes: [],
          finalImprovementStrategy: [],
          finalAssessment: {
            workingWell: [summaryText],
            problemsDetected: [],
            immediateAttention: [],
            improveFirst: 'Focus on whichever of the 5 synced pillars scored lowest.',
            searchReadinessNextSteps: [
              'Review details on any lower-scoring external checker website and re-sync after fixes.',
            ],
          },
          eeatDisclaimer:
            'Scores reflect the exact values received from your connected external checker websites.',
          cwvDisclaimer: 'External checker sync audit.',
        },
      },
    })
    .returning();

  const [updatedSite] = await db
    .update(websites)
    .set({
      lastAuditId: auditRow.id,
      lastSeoScore: seoVal,
      lastAeoScore: aeoVal,
      lastAioScore: aioVal,
      lastGeoScore: geoVal,
      lastEeatScore: eeatVal,
      lastOverallScore: overallVal,
      totalPagesFound: 1,
      lastScannedAt: now,
    })
    .where(eq(websites.id, site.id))
    .returning();

  return {
    website: updatedSite ?? site,
    audit: auditRow,
    results: [resultRow],
    overallReportId: reportRow?.id ?? null,
    nullableScores: {
      seo: params.scores.seo,
      aeo: params.scores.aeo,
      aio: params.scores.aio,
      geo: params.scores.geo,
      eeat: params.scores.eeat,
      overall: overallVal,
    },
  };
}

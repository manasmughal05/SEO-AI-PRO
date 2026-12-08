import * as cheerio from 'cheerio';
import { and, eq, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  aiRecommendations,
  auditResults,
  AuditModuleBreakdown,
  BrokenLinkItem,
  keywords,
  ModuleAnalysisDetail,
  notifications,
  reports,
  seoAudits,
  seoIssues,
  subscriptionPlans,
  websites,
  websiteUrls,
} from '../db/schema.ts';
import type { OverallReportPayload, ScanProgressState } from '../types/seo.ts';
import {
  CheckerPillar,
  ExternalCheckerResult,
  queryConnectedExternalCheckers,
} from './externalCheckers.ts';
import { generateAuditAiInsights, GeminiSiteAuditEnrichment } from './gemini.ts';
import { safeFetch, validatePublicUrl } from './ssrf.ts';

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'that', 'with', 'you', 'this', 'are', 'from', 'your', 'have', 'was',
  'not', 'but', 'can', 'all', 'more', 'will', 'what', 'when', 'where', 'which', 'their',
  'they', 'about', 'into', 'than', 'then', 'them', 'these', 'those', 'been', 'being',
  'were', 'has', 'had', 'its', 'our', 'out', 'use', 'used', 'using', 'how', 'who', 'why',
  'also', 'just', 'like', 'make', 'made', 'over', 'such', 'only', 'some', 'most', 'very',
  'one', 'two', 'new', 'get', 'see', 'way', 'may', 'here', 'there', 'each', 'other',
]);

const SKIP_EXTENSIONS = /\.(jpg|jpeg|png|gif|webp|svg|ico|pdf|zip|gz|tar|mp4|mp3|woff2?|ttf|eot|css|js|json|xml)(\?.*)?$/i;

const EEAT_DISCLAIMER =
  'E-E-A-T is a quality assessment framework, not a directly measurable Google ranking score. These results represent SEO AI PRO’s estimated readiness assessment based on observable website signals.';

const CWV_DISCLAIMER =
  'Field Core Web Vitals (LCP, INP, CLS) are Not Available without an external Google PageSpeed Insights / CrUX integration; server HTML response latency, payload size, and blocking scripts were measured directly.';

export const PILLAR_WEIGHTS = {
  seo: 0.3,
  aeo: 0.2,
  aio: 0.15,
  geo: 0.15,
  eeat: 0.2,
} as const;

export function computeWeightedOverallScore(scores: {
  seo: number | null;
  aeo: number | null;
  aio: number | null;
  geo: number | null;
  eeat: number | null;
}): { overall: number | null; incompleteDataNote: string | null } {
  const entries: Array<[keyof typeof PILLAR_WEIGHTS, number | null]> = [
    ['seo', scores.seo],
    ['aeo', scores.aeo],
    ['aio', scores.aio],
    ['geo', scores.geo],
    ['eeat', scores.eeat],
  ];

  const available = entries.filter(([, val]) => typeof val === 'number' && !Number.isNaN(val)) as Array<
    [keyof typeof PILLAR_WEIGHTS, number]
  >;
  const unavailable = entries.filter(([, val]) => val === null).map(([k]) => k.toUpperCase());

  if (available.length === 0) {
    return {
      overall: null,
      incompleteDataNote:
        'All five scoring categories returned Not Available because insufficient crawlable page data was obtained.',
    };
  }

  const activeWeightSum = available.reduce((sum, [key]) => sum + PILLAR_WEIGHTS[key], 0);
  const weightedTotal = available.reduce(
    (sum, [key, val]) => sum + val * (PILLAR_WEIGHTS[key] / activeWeightSum),
    0
  );

  const incompleteDataNote =
    unavailable.length > 0
      ? `Incomplete data for ${unavailable.join(', ')} (marked Not Available due to minimal visible text). Overall score was calculated by proportionally re-weighting the remaining ${available.length} available categories (${Math.round(activeWeightSum * 100)}% baseline weight).`
      : null;

  return {
    overall: clampScore(weightedTotal),
    incompleteDataNote,
  };
}

interface RobotsRules {
  raw: string;
  found: boolean;
  disallow: string[];
  allow: string[];
  sitemaps: string[];
}

function parseRobotsTxt(raw: string): RobotsRules {
  const lines = raw.split(/\r?\n/);
  let inWildcardGroup = false;
  const disallow: string[] = [];
  const allow: string[] = [];
  const sitemaps: string[] = [];

  for (const rawLine of lines) {
    const line = rawLine.split('#')[0].trim();
    if (!line) continue;
    const colonIdx = line.indexOf(':');
    if (colonIdx === -1) continue;
    const key = line.slice(0, colonIdx).trim().toLowerCase();
    const val = line.slice(colonIdx + 1).trim();

    if (key === 'user-agent') {
      inWildcardGroup = val === '*';
    } else if (key === 'sitemap' && val) {
      sitemaps.push(val);
    } else if (inWildcardGroup && key === 'disallow' && val) {
      disallow.push(val);
    } else if (inWildcardGroup && key === 'allow' && val) {
      allow.push(val);
    }
  }

  return { raw, found: true, disallow, allow, sitemaps };
}

function isPathAllowedByRobots(pathname: string, rules: RobotsRules): boolean {
  if (!rules.found) return true;
  let longestAllow = -1;
  let longestDisallow = -1;

  for (const rule of rules.allow) {
    if (rule && pathname.startsWith(rule) && rule.length > longestAllow) {
      longestAllow = rule.length;
    }
  }
  for (const rule of rules.disallow) {
    if (rule === '/') {
      if (1 > longestDisallow) longestDisallow = 1;
    } else if (rule && pathname.startsWith(rule) && rule.length > longestDisallow) {
      longestDisallow = rule.length;
    }
  }

  if (longestDisallow === -1) return true;
  return longestAllow >= longestDisallow;
}

function clampScore(val: number): number {
  return Math.max(0, Math.min(100, Math.round(val)));
}

function classifyPageType(pathname: string, schemaTypes: string[]): string {
  const lower = pathname.toLowerCase();
  if (lower === '/' || lower === '' || lower === '/index.html') return 'Homepage';
  if (
    schemaTypes.some((t) => /product|offer/i.test(t)) ||
    /\/(product|products|shop|store|item|pricing)\b/.test(lower)
  ) {
    return 'Product / Commercial Page';
  }
  if (
    schemaTypes.some((t) => /article|blogposting|newsarticle/i.test(t)) ||
    /\/(blog|news|article|articles|guides|post|insights)\b/.test(lower)
  ) {
    return 'Blog / Article';
  }
  if (/\/(privacy|terms|legal|about|contact|team|company)\b/.test(lower)) {
    return 'Trust / Corporate Page';
  }
  if (/\/(landing|features|solutions|platform|demo|get-started)\b/.test(lower)) {
    return 'Landing Page';
  }
  return 'Internal Page';
}

function estimateSyllables(word: string): number {
  const cleaned = word.toLowerCase().replace(/[^a-z]/g, '');
  if (cleaned.length <= 3) return 1;
  const trimmed = cleaned.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, '').replace(/^y/, '');
  const matches = trimmed.match(/[aeiouy]{1,2}/g);
  return Math.max(1, matches ? matches.length : 1);
}

function computeReadabilityScore(text: string): number {
  const words = text.split(/\s+/).filter((w) => /[a-zA-Z]/.test(w));
  if (words.length < 25) return 50;
  const sentences = Math.max(1, text.split(/[.!?]+/).filter((s) => s.trim().length > 2).length);
  const syllables = words.reduce((sum, w) => sum + estimateSyllables(w), 0);
  const flesch = 206.835 - 1.015 * (words.length / sentences) - 84.6 * (syllables / words.length);
  return clampScore(flesch);
}

function extractTopKeywords(
  text: string,
  title: string,
  h1s: string[],
  metaDesc: string,
  targetKeywords: string[]
): Array<{
  keyword: string;
  occurrences: number;
  densityPct: string;
  inTitle: boolean;
  inH1: boolean;
  inMeta: boolean;
}> {
  const words = text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !STOP_WORDS.has(w) && !/^\d+$/.test(w));

  const totalWords = Math.max(1, words.length);
  const freq = new Map<string, number>();

  for (const w of words) {
    freq.set(w, (freq.get(w) ?? 0) + 1);
  }
  for (let i = 0; i < words.length - 1; i++) {
    const bigram = `${words[i]} ${words[i + 1]}`;
    freq.set(bigram, (freq.get(bigram) ?? 0) + 1);
  }

  const titleLower = title.toLowerCase();
  const h1Lower = h1s.join(' ').toLowerCase();
  const metaLower = metaDesc.toLowerCase();
  const lowerText = text.toLowerCase();

  const results: Array<{
    keyword: string;
    occurrences: number;
    densityPct: string;
    inTitle: boolean;
    inH1: boolean;
    inMeta: boolean;
  }> = [];

  for (const target of targetKeywords.slice(0, 6)) {
    const kw = target.trim().toLowerCase();
    if (!kw) continue;
    const regex = new RegExp(`\\b${kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'g');
    const occurrences = (lowerText.match(regex) ?? []).length;
    results.push({
      keyword: kw,
      occurrences,
      densityPct: `${((occurrences / totalWords) * 100).toFixed(2)}%`,
      inTitle: titleLower.includes(kw),
      inH1: h1Lower.includes(kw),
      inMeta: metaLower.includes(kw),
    });
  }

  const seen = new Set(results.map((r) => r.keyword));
  const autoExtracted = [...freq.entries()]
    .filter(([kw, count]) => !seen.has(kw) && (count >= 2 || (kw.includes(' ') && count >= 2)))
    .sort((a, b) => b[1] - a[1])
    .slice(0, 12 - results.length)
    .map(([keyword, occurrences]) => ({
      keyword,
      occurrences,
      densityPct: `${((occurrences / totalWords) * 100).toFixed(2)}%`,
      inTitle: titleLower.includes(keyword),
      inH1: h1Lower.includes(keyword),
      inMeta: metaLower.includes(keyword),
    }));

  return [...results, ...autoExtracted];
}

interface CrawledPageAnalysis {
  url: string;
  path: string;
  pageType: string;
  statusCode: number;
  loadTimeMs: number;
  htmlBytes: number;
  blockingScriptsCount: number;
  readabilityScore: number;
  wordCount: number;
  title: string | null;
  titleLength: number;
  metaDescription: string | null;
  metaDescriptionLength: number;
  canonicalUrl: string | null;
  h1Count: number;
  h2Count: number;
  h3Count: number;
  h1Text: string[];
  h2Text: string[];
  imagesTotal: number;
  imagesMissingAlt: number;
  imagesUnoptimizedCount: number;
  internalLinksCount: number;
  externalLinksCount: number;
  internalLinkUrls: string[];
  brokenLinksCount: number;
  brokenLinksList: BrokenLinkItem[];
  hasViewportMeta: boolean;
  hasStructuredData: boolean;
  schemaTypes: string[];
  hasFaqSchema: boolean;
  hasAuthorSignal: boolean;
  hasDateSignal: boolean;
  hasPrivacyOrTermsLink: boolean;
  hasContactOrAboutLink: boolean;
  hasOrgSignal: boolean;
  isHttps: boolean;
  textExcerpt: string;
  normalizedContentFingerprint: string;
  seoScore: number;
  aeoScore: number;
  aioScore: number;
  geoScore: number;
  eeatScore: number;
  overallScore: number;
  nullableScores: {
    seo: number | null;
    aeo: number | null;
    aio: number | null;
    geo: number | null;
    eeat: number | null;
    overall: number | null;
  };
  moduleDetails: AuditModuleBreakdown;
  detectedProblems: string[];
  priorityLevel: 'critical' | 'high' | 'medium' | 'low';
  recommendedFixes: string[];
  issues: Array<{
    category: string;
    severity: 'critical' | 'high' | 'medium' | 'low';
    title: string;
    description: string;
    recommendation: string;
  }>;
  extractedKeywords: Array<{
    keyword: string;
    occurrences: number;
    densityPct: string;
    inTitle: boolean;
    inH1: boolean;
    inMeta: boolean;
  }>;
}

function analyzeHtmlPage(
  pageUrl: string,
  statusCode: number,
  loadTimeMs: number,
  html: string,
  origin: string,
  isHttps: boolean,
  targetKeywords: string[]
): CrawledPageAnalysis {
  const $ = cheerio.load(html);
  const parsedUrl = new URL(pageUrl);
  const htmlBytes = Buffer.byteLength(html, 'utf8');

  const titleText = $('head > title').first().text().trim() || null;
  const titleLength = titleText ? titleText.length : 0;

  const metaDescription =
    $('meta[name="description"]').attr('content')?.trim() ||
    $('meta[property="og:description"]').attr('content')?.trim() ||
    null;
  const metaDescriptionLength = metaDescription ? metaDescription.length : 0;

  const canonicalUrl = $('link[rel="canonical"]').attr('href')?.trim() || null;
  const viewportContent = $('meta[name="viewport"]').attr('content')?.trim() || '';
  const hasViewportMeta = viewportContent.length > 0;
  const htmlLang = $('html').attr('lang')?.trim() || '';
  const robotsMeta = $('meta[name="robots"]').attr('content')?.toLowerCase() || '';

  const blockingScriptsCount = $('head script[src]').filter((_, el) => {
    const typeAttr = ($(el).attr('type') || '').toLowerCase();
    return (
      $(el).attr('async') === undefined &&
      $(el).attr('defer') === undefined &&
      typeAttr !== 'module'
    );
  }).length;

  const h1Elements = $('h1')
    .map((_, el) => $(el).text().replace(/\s+/g, ' ').trim())
    .get()
    .filter(Boolean);
  const h2Elements = $('h2')
    .map((_, el) => $(el).text().replace(/\s+/g, ' ').trim())
    .get()
    .filter(Boolean);
  const h3Count = $('h3').length;

  const images = $('img');
  const imagesTotal = images.length;
  let imagesMissingAlt = 0;
  let imagesUnoptimizedCount = 0;
  images.each((_, el) => {
    const alt = $(el).attr('alt');
    if (alt === undefined || alt.trim() === '') {
      imagesMissingAlt++;
    }
    const hasDimensions = Boolean($(el).attr('width') && $(el).attr('height'));
    const hasLazy = $(el).attr('loading') === 'lazy';
    const src = ($(el).attr('src') || '').toLowerCase();
    if (!hasDimensions && !hasLazy && !/\.(webp|avif|svg)(\?|$)/.test(src)) {
      imagesUnoptimizedCount++;
    }
  });

  const internalLinkSet = new Set<string>();
  let internalLinksCount = 0;
  let externalLinksCount = 0;
  let hasPrivacyOrTermsLink = false;
  let hasContactOrAboutLink = false;

  $('a[href]').each((_, el) => {
    const rawHref = $(el).attr('href')?.trim();
    const anchorText = $(el).text().toLowerCase();
    if (
      !rawHref ||
      rawHref.startsWith('#') ||
      rawHref.startsWith('mailto:') ||
      rawHref.startsWith('tel:') ||
      rawHref.startsWith('javascript:')
    ) {
      return;
    }
    try {
      const resolved = new URL(rawHref, pageUrl);
      if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') return;
      resolved.hash = '';
      const hrefLower = resolved.pathname.toLowerCase();
      if (
        hrefLower.includes('privacy') ||
        hrefLower.includes('terms') ||
        anchorText.includes('privacy') ||
        anchorText.includes('terms')
      ) {
        hasPrivacyOrTermsLink = true;
      }
      if (
        hrefLower.includes('contact') ||
        hrefLower.includes('about') ||
        anchorText.includes('contact') ||
        anchorText.includes('about')
      ) {
        hasContactOrAboutLink = true;
      }

      if (resolved.origin === origin) {
        internalLinksCount++;
        if (!SKIP_EXTENSIONS.test(resolved.pathname)) {
          internalLinkSet.add(resolved.toString());
        }
      } else {
        externalLinksCount++;
      }
    } catch {
      // ignore malformed href
    }
  });

  // Extract JSON-LD schema types
  const schemaTypes: string[] = [];
  $('script[type="application/ld+json"]').each((_, el) => {
    const rawJson = $(el).html();
    if (!rawJson) return;
    try {
      const parsed = JSON.parse(rawJson);
      const items = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed['@graph'])
          ? parsed['@graph']
          : [parsed];
      for (const item of items) {
        if (item && typeof item === 'object' && '@type' in item) {
          const t = item['@type'];
          if (Array.isArray(t)) {
            schemaTypes.push(...t.map(String));
          } else if (typeof t === 'string') {
            schemaTypes.push(t);
          }
        }
      }
    } catch {
      // invalid JSON-LD
    }
  });
  const hasStructuredData = schemaTypes.length > 0;
  const pageType = classifyPageType(parsedUrl.pathname || '/', schemaTypes);

  // Clean visible text
  const bodyClone = $('body').clone();
  bodyClone.find('script, style, noscript, svg').remove();
  const visibleText = bodyClone.text().replace(/\s+/g, ' ').trim();
  const words = visibleText ? visibleText.split(/\s+/) : [];
  const wordCount = words.length;
  const readabilityScore = computeReadabilityScore(visibleText);
  const normalizedContentFingerprint = visibleText
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, '')
    .slice(0, 320);

  // Check URL structure cleanliness
  const pathStr = parsedUrl.pathname || '/';
  const urlDepth = pathStr.split('/').filter(Boolean).length;
  const cleanUrlStructure =
    pathStr === pathStr.toLowerCase() &&
    !pathStr.includes('_') &&
    urlDepth <= 4 &&
    parsedUrl.search.length <= 40;

  // Target keyword placement check
  const matchedKeywords = targetKeywords.filter((kw) => {
    const lower = kw.trim().toLowerCase();
    return (
      lower &&
      ((titleText || '').toLowerCase().includes(lower) ||
        h1Elements.some((h) => h.toLowerCase().includes(lower)))
    );
  });

  // AEO / AIO / GEO / E-E-A-T structural signals
  const allHeadings = [...h1Elements, ...h2Elements];
  const questionHeadingsCount = allHeadings.filter((h) =>
    /(\?$|^(who|what|when|where|why|how|can|does|is|are|should|which)\b)/i.test(h)
  ).length;
  const listCount = $('ul, ol').length;
  const tableCount = $('table').length;
  const hasDirectDefinitions = /\b(is a|refers to|means|defined as|consists of|step\s+1|steps to)\b/i.test(
    visibleText.slice(0, 6000)
  );
  const hasFaqSection =
    questionHeadingsCount >= 2 ||
    /\b(faq|frequently asked questions|common questions)\b/i.test(visibleText.slice(0, 8000));
  const hasFaqSchema = schemaTypes.some((t) => /faq|qapage|howto/i.test(t));
  const hasOrgOrPersonSchema = schemaTypes.some((t) =>
    /organization|person|article|blogposting|newsarticle|author|website|product/i.test(t)
  );
  const hasAuthorSignal =
    $('[rel="author"], meta[name="author"], [class*="author"], [itemprop="author"]').length > 0 ||
    /\b(by\s+[A-Z][a-z]+|written by|reviewed by|editorial team|author)\b/i.test(
      visibleText.slice(0, 5000)
    );
  const hasDateSignal =
    $(
      'time[datetime], meta[property="article:published_time"], meta[property="article:modified_time"]'
    ).length > 0;
  const hasOrgSignal =
    $('meta[property="og:site_name"]').length > 0 ||
    schemaTypes.some((t) => /organization|localbusiness|website/i.test(t));
  const hasExperienceSignals =
    /\b(case study|we tested|in practice|hands-on|real-world|for example|tutorial|walkthrough|benchmark)\b/i.test(
      visibleText.slice(0, 6000)
    ) ||
    (imagesTotal > 0 && imagesMissingAlt === 0);

  const issues: CrawledPageAnalysis['issues'] = [];
  const detectedProblems: string[] = [];
  const recommendedFixes: string[] = [];

  // 1. SEO Score (0–100)
  let seoPoints = 100;
  const seoChecks: ModuleAnalysisDetail['checks'] = [];

  const titleOk = titleLength >= 30 && titleLength <= 65;
  seoChecks.push({
    name: 'Title tag length (30–65 chars)',
    passed: titleOk,
    value: titleText ? `${titleLength} chars` : 'Missing',
    impact: 'critical',
  });
  if (!titleText) {
    seoPoints -= 18;
    detectedProblems.push('Missing <title> tag');
    recommendedFixes.push('Add a unique, descriptive <title> tag between 50–60 characters.');
    issues.push({
      category: 'On-Page SEO',
      severity: 'critical',
      title: 'Missing HTML <title> tag',
      description: 'The page has no <title> element, harming search visibility and click-through rate.',
      recommendation: 'Add a concise 50–60 character <title> containing your primary topic keyword.',
    });
  } else if (!titleOk) {
    seoPoints -= 7;
    detectedProblems.push(`Title length (${titleLength} chars) outside 30–65 range`);
    recommendedFixes.push('Adjust <title> length to 50–60 characters to prevent SERP truncation.');
    issues.push({
      category: 'On-Page SEO',
      severity: 'medium',
      title: titleLength < 30 ? 'Title tag is too short' : 'Title tag exceeds 65 characters',
      description: `Current title is ${titleLength} characters ("${titleText.slice(0, 70)}").`,
      recommendation: 'Refine the <title> tag to 50–60 characters with primary keywords near the start.',
    });
  }

  const metaOk = metaDescriptionLength >= 100 && metaDescriptionLength <= 165;
  seoChecks.push({
    name: 'Meta description (100–165 chars)',
    passed: metaOk,
    value: metaDescription ? `${metaDescriptionLength} chars` : 'Missing',
    impact: 'high',
  });
  if (!metaDescription) {
    seoPoints -= 14;
    detectedProblems.push('Missing meta description');
    recommendedFixes.push('Write a compelling 135–158 character meta description summarizing the page value.');
    issues.push({
      category: 'On-Page SEO',
      severity: 'high',
      title: 'Missing meta description',
      description: 'Search engines and AI snippets lack an explicit summary meta tag for this URL.',
      recommendation: 'Add <meta name="description" content="..."> between 135–158 characters.',
    });
  } else if (!metaOk) {
    seoPoints -= 5;
    detectedProblems.push(`Meta description length (${metaDescriptionLength} chars) suboptimal`);
    issues.push({
      category: 'On-Page SEO',
      severity: 'low',
      title: 'Suboptimal meta description length',
      description: `Meta description is ${metaDescriptionLength} characters.`,
      recommendation: 'Target 135–158 characters for clean search result snippets.',
    });
  }

  const h1Ok = h1Elements.length === 1;
  seoChecks.push({
    name: 'Single H1 heading present',
    passed: h1Ok,
    value: `${h1Elements.length} H1`,
    impact: 'high',
  });
  if (h1Elements.length === 0) {
    seoPoints -= 12;
    detectedProblems.push('Missing H1 heading');
    recommendedFixes.push('Add a single primary <h1> heading describing the main topic.');
    issues.push({
      category: 'On-Page SEO',
      severity: 'high',
      title: 'Missing H1 heading',
      description: 'No <h1> element was found on the page.',
      recommendation: 'Include exactly one descriptive <h1> heading near the top of the main content.',
    });
  } else if (h1Elements.length > 1) {
    seoPoints -= 5;
    detectedProblems.push(`Multiple H1 headings detected (${h1Elements.length})`);
    issues.push({
      category: 'On-Page SEO',
      severity: 'medium',
      title: 'Multiple H1 tags on page',
      description: `Found ${h1Elements.length} <h1> elements; recommended structure uses one primary H1.`,
      recommendation: 'Keep one primary <h1> and convert secondary headings to <h2> or <h3>.',
    });
  }

  const canonicalOk = Boolean(canonicalUrl);
  seoChecks.push({
    name: 'Canonical link tag',
    passed: canonicalOk,
    value: canonicalOk ? 'Present' : 'Missing',
    impact: 'medium',
  });
  if (!canonicalOk) {
    seoPoints -= 7;
    detectedProblems.push('Missing rel="canonical" link');
    recommendedFixes.push('Declare a self-referencing <link rel="canonical"> to prevent duplicate indexing.');
    issues.push({
      category: 'Technical SEO',
      severity: 'medium',
      title: 'Missing canonical URL tag',
      description: 'No <link rel="canonical"> element found in <head>.',
      recommendation: 'Add a canonical link pointing to the preferred URL of this page.',
    });
  }

  const altOk = imagesTotal === 0 || imagesMissingAlt === 0;
  seoChecks.push({
    name: 'Image alt text coverage',
    passed: altOk,
    value: imagesTotal === 0 ? 'No images' : `${imagesTotal - imagesMissingAlt}/${imagesTotal} with alt`,
    impact: 'medium',
  });
  if (imagesMissingAlt > 0) {
    seoPoints -= Math.min(10, imagesMissingAlt * 3);
    detectedProblems.push(`${imagesMissingAlt} of ${imagesTotal} images missing alt text`);
    recommendedFixes.push(`Add descriptive alt attributes to the ${imagesMissingAlt} image(s) missing alt text.`);
    issues.push({
      category: 'On-Page SEO',
      severity: imagesMissingAlt > 3 ? 'high' : 'medium',
      title: `${imagesMissingAlt} image(s) missing alt text`,
      description: `Out of ${imagesTotal} images on the page, ${imagesMissingAlt} lack descriptive alt attributes.`,
      recommendation: 'Add concise, descriptive alt attributes to every meaningful image.',
    });
  }

  seoChecks.push({
    name: 'Image optimization (lazy/dimensions/modern format)',
    passed: imagesTotal === 0 || imagesUnoptimizedCount === 0,
    value:
      imagesTotal === 0
        ? 'No images'
        : imagesUnoptimizedCount === 0
          ? 'Optimized'
          : `${imagesUnoptimizedCount} unoptimized`,
    impact: 'low',
  });
  if (imagesUnoptimizedCount > 2) {
    seoPoints -= 3;
    issues.push({
      category: 'Performance',
      severity: 'low',
      title: `${imagesUnoptimizedCount} images lack dimensions or lazy loading`,
      description: 'Images missing width/height attributes or loading="lazy" can increase layout shift and transfer weight.',
      recommendation: 'Set explicit width/height attributes, use WebP/AVIF formats, and enable loading="lazy" below the fold.',
    });
  }

  seoChecks.push({
    name: 'Mobile viewport meta tag',
    passed: hasViewportMeta,
    value: hasViewportMeta ? 'Configured' : 'Missing',
    impact: 'high',
  });
  if (!hasViewportMeta) {
    seoPoints -= 12;
    detectedProblems.push('Missing mobile viewport meta tag');
    recommendedFixes.push('Add <meta name="viewport" content="width=device-width, initial-scale=1.0">.');
    issues.push({
      category: 'Mobile',
      severity: 'high',
      title: 'Missing mobile viewport meta tag',
      description: 'Without a responsive viewport tag, mobile devices render a zoomed-out desktop layout.',
      recommendation: 'Add <meta name="viewport" content="width=device-width, initial-scale=1.0"> in <head>.',
    });
  }

  seoChecks.push({
    name: 'Clean URL structure',
    passed: cleanUrlStructure,
    value: cleanUrlStructure ? 'Clean' : 'Needs cleanup',
    impact: 'low',
  });
  if (!cleanUrlStructure) {
    seoPoints -= 3;
    issues.push({
      category: 'Technical SEO',
      severity: 'low',
      title: 'Suboptimal URL structure',
      description: `URL path "${pathStr}" uses uppercase characters, underscores, deep nesting, or long query parameters.`,
      recommendation: 'Use short, lowercase, hyphen-separated URL paths without noisy query strings.',
    });
  }

  const perfOk = loadTimeMs < 2000 && blockingScriptsCount <= 2;
  seoChecks.push({
    name: 'HTML response latency (< 2000ms)',
    passed: loadTimeMs < 2000,
    value: `${loadTimeMs}ms (${Math.round(htmlBytes / 1024)}KB)`,
    impact: 'medium',
  });
  if (loadTimeMs >= 2500) {
    seoPoints -= 9;
    detectedProblems.push(`Slow page response (${loadTimeMs}ms)`);
    issues.push({
      category: 'Performance',
      severity: 'high',
      title: 'Slow initial HTML response time',
      description: `Page responded in ${loadTimeMs}ms (${Math.round(htmlBytes / 1024)}KB HTML), exceeding the 2000ms responsiveness benchmark.`,
      recommendation: 'Enable server/CDN caching, compress responses (Brotli/Gzip), and optimize backend rendering.',
    });
  }
  if (blockingScriptsCount > 3) {
    seoPoints -= 4;
    issues.push({
      category: 'Performance',
      severity: 'medium',
      title: `${blockingScriptsCount} render-blocking scripts in <head>`,
      description: 'Synchronous <script> tags in <head> delay First Contentful Paint.',
      recommendation: 'Add defer or async attributes to non-critical <head> scripts.',
    });
  }

  if (robotsMeta.includes('noindex')) {
    seoPoints -= 15;
    detectedProblems.push('Page has noindex meta directive');
    issues.push({
      category: 'Technical SEO',
      severity: 'critical',
      title: 'Page blocked by noindex directive',
      description: `Meta robots tag contains "${robotsMeta}", preventing search engine indexing.`,
      recommendation: 'Remove noindex if this page is meant to rank in search results.',
    });
  }

  // Availability checks: if page has almost no textual content (< 20 words), AEO/AIO/GEO cannot be meaningfully scored
  const hasSufficientText = wordCount >= 20;

  // 2. AEO Score (Answer Engine Optimization)
  let aeoScoreNullable: number | null = null;
  if (hasSufficientText) {
    let aeoPoints = 25;
    if (questionHeadingsCount >= 2) aeoPoints += 20;
    else if (questionHeadingsCount === 1) aeoPoints += 10;
    if (hasFaqSchema) aeoPoints += 20;
    if (hasFaqSection) aeoPoints += 10;
    if (hasDirectDefinitions) aeoPoints += 10;
    if (listCount >= 1 || tableCount >= 1) aeoPoints += 10;
    if (readabilityScore >= 50) aeoPoints += 5;
    aeoScoreNullable = clampScore(aeoPoints);
  }

  if (questionHeadingsCount === 0) {
    issues.push({
      category: 'AEO',
      severity: 'medium',
      title: 'No question-based headings for Answer Engines',
      description: 'Headings do not directly mirror natural-language user questions for featured snippets.',
      recommendation: 'Add H2/H3 question headings (e.g., "How does...?", "What is...?") followed by concise 40–60 word direct answers.',
    });
  }
  if (!hasFaqSchema) {
    recommendedFixes.push('Add FAQPage or HowTo JSON-LD structured data for question-and-answer sections.');
  }

  // 3. AIO Score (Artificial Intelligence Optimization)
  let aioScoreNullable: number | null = null;
  if (hasSufficientText) {
    let aioPoints = 25;
    if (wordCount >= 500) aioPoints += 18;
    else if (wordCount >= 250) aioPoints += 10;
    if (h2Elements.length >= 2) aioPoints += 14;
    if (hasStructuredData) aioPoints += 16;
    if (htmlLang) aioPoints += 6;
    if (metaDescription && titleText) aioPoints += 10;
    if (internalLinksCount >= 3) aioPoints += 5;
    if (readabilityScore >= 45) aioPoints += 6;
    aioScoreNullable = clampScore(aioPoints);
  }

  if (wordCount < 250) {
    issues.push({
      category: 'AIO',
      severity: 'medium',
      title: 'Thin textual content for AI entity extraction',
      description: `Only ${wordCount} visible words detected; AI crawlers have limited semantic context.`,
      recommendation: 'Expand core topical explanations with clear definitions, structured subheadings, and entity context.',
    });
  }

  // 4. GEO Score (Generative Engine Optimization)
  let geoScoreNullable: number | null = null;
  if (hasSufficientText) {
    let geoPoints = 25;
    if (hasOrgSignal) geoPoints += 18;
    if (hasStructuredData) geoPoints += 18;
    if (externalLinksCount >= 1) geoPoints += 12;
    if (canonicalUrl) geoPoints += 10;
    if (wordCount >= 500) geoPoints += 10;
    if (hasAuthorSignal) geoPoints += 7;
    geoScoreNullable = clampScore(geoPoints);
  }

  if (!hasStructuredData) {
    issues.push({
      category: 'GEO',
      severity: 'high',
      title: 'Missing JSON-LD structured data for generative citations',
      description: 'No schema.org JSON-LD markup found to help generative engines verify entities and authorship.',
      recommendation: 'Implement Organization, Article, or Product JSON-LD structured data in <head>.',
    });
  }

  // 5. E-E-A-T Sub-Scores (Experience, Expertise, Authoritativeness, Trustworthiness)
  const expScore = clampScore(
    30 +
      (hasExperienceSignals ? 30 : 0) +
      (imagesTotal > 0 && imagesMissingAlt === 0 ? 15 : imagesTotal > 0 ? 8 : 0) +
      (listCount + tableCount >= 1 ? 15 : 0) +
      (wordCount >= 400 ? 10 : 0)
  );
  const expertScore = clampScore(
    25 +
      (hasAuthorSignal ? 25 : 0) +
      (wordCount >= 500 ? 20 : wordCount >= 250 ? 10 : 0) +
      (h2Elements.length >= 2 ? 15 : 0) +
      (hasOrgOrPersonSchema ? 15 : 0)
  );
  const authScore = clampScore(
    25 +
      (hasOrgSignal ? 25 : 0) +
      (externalLinksCount >= 1 ? 20 : 0) +
      (hasStructuredData ? 15 : 0) +
      (canonicalUrl ? 15 : 0)
  );
  const trustScore = clampScore(
    15 +
      (isHttps ? 35 : 0) +
      (hasPrivacyOrTermsLink ? 20 : 0) +
      (hasContactOrAboutLink ? 20 : 0) +
      (hasDateSignal ? 10 : 0)
  );
  const eeatScore = clampScore((expScore + expertScore + authScore + trustScore) / 4);

  if (!isHttps) {
    issues.push({
      category: 'E-E-A-T',
      severity: 'critical',
      title: 'Site not served over HTTPS',
      description: 'Unencrypted HTTP undermines user trust and search trustworthiness signals.',
      recommendation: 'Enforce HTTPS with valid TLS certificates and HTTP-to-HTTPS redirects.',
    });
  }
  if (!hasAuthorSignal) {
    issues.push({
      category: 'E-E-A-T',
      severity: 'medium',
      title: 'No explicit author or editorial attribution detected',
      description: 'Adding clear author bios or editorial credentials strengthens Expertise and Trustworthiness.',
      recommendation: 'Include author bylines, credentials, and Person/Organization schema markup.',
    });
  }
  if (!hasPrivacyOrTermsLink || !hasContactOrAboutLink) {
    recommendedFixes.push(
      'Ensure clear Contact, About, Privacy Policy, and Terms links are accessible in navigation or footer.'
    );
  }

  const seoScore = clampScore(seoPoints);
  const nullableScores = {
    seo: seoScore,
    aeo: aeoScoreNullable,
    aio: aioScoreNullable,
    geo: geoScoreNullable,
    eeat: eeatScore,
  };
  const { overall: nullableOverall, incompleteDataNote } = computeWeightedOverallScore(nullableScores);

  const aeoScore = aeoScoreNullable ?? 0;
  const aioScore = aioScoreNullable ?? 0;
  const geoScore = geoScoreNullable ?? 0;
  const overallScore = nullableOverall ?? seoScore;

  const hasCritical = issues.some((i) => i.severity === 'critical');
  const hasHigh = issues.some((i) => i.severity === 'high');
  const priorityLevel: 'critical' | 'high' | 'medium' | 'low' = hasCritical
    ? 'critical'
    : hasHigh
      ? 'high'
      : overallScore < 75
        ? 'medium'
        : 'low';

  const moduleDetails: AuditModuleBreakdown = {
    pageType,
    readabilityScore,
    htmlBytes,
    incompleteDataNote,
    cwvNote: CWV_DISCLAIMER,
    seo: {
      score: seoScore,
      available: true,
      summary: `Evaluated ${seoChecks.length} technical & on-page checks (${pageType}).${
        targetKeywords.length
          ? ` Target keywords in Title/H1: ${matchedKeywords.length}/${targetKeywords.length}.`
          : ''
      }`,
      strengths: seoChecks.filter((c) => c.passed).map((c) => `${c.name}: ${c.value}`),
      gaps: seoChecks.filter((c) => !c.passed).map((c) => `${c.name}: ${c.value}`),
      checks: seoChecks,
      highlights: {
        pageType,
        offPageNote:
          'Off-page backlink & domain authority metrics are Not Available without an external link-index API.',
        cwvNote: CWV_DISCLAIMER,
      },
    },
    aeo: {
      score: aeoScoreNullable,
      available: aeoScoreNullable !== null,
      unavailableReason:
        aeoScoreNullable === null
          ? 'Not Available: Fewer than 20 visible words extracted from HTML.'
          : null,
      summary:
        aeoScoreNullable === null
          ? 'Not Available — insufficient visible text to evaluate answer engine formatting.'
          : `Found ${questionHeadingsCount} question headings, ${listCount} lists, readability ${readabilityScore}/100, and ${hasFaqSchema ? 'FAQ schema' : 'no FAQ schema'}.`,
      strengths: [
        ...(questionHeadingsCount > 0 ? [`${questionHeadingsCount} question-style headings present`] : []),
        ...(hasFaqSchema ? ['FAQ/HowTo JSON-LD schema detected'] : []),
        ...(hasDirectDefinitions ? ['Direct definition / explanation phrasing detected'] : []),
        ...(listCount > 0 ? [`${listCount} scannable lists for featured snippets`] : []),
      ],
      gaps: [
        ...(questionHeadingsCount === 0 ? ['No natural-language question headings detected'] : []),
        ...(!hasFaqSchema ? ['Missing FAQPage or QAPage structured data'] : []),
        ...(!hasFaqSection ? ['No dedicated FAQ section detected on page'] : []),
      ],
      checks: [
        { name: 'Question-based headings', passed: questionHeadingsCount > 0, value: `${questionHeadingsCount}`, impact: 'high' },
        { name: 'FAQ / HowTo schema', passed: hasFaqSchema, value: hasFaqSchema ? 'Present' : 'Missing', impact: 'high' },
        { name: 'Direct answer phrasing', passed: hasDirectDefinitions, value: hasDirectDefinitions ? 'Detected' : 'Limited', impact: 'medium' },
        { name: 'Structured lists / tables', passed: listCount + tableCount > 0, value: `${listCount} lists · ${tableCount} tables`, impact: 'medium' },
        { name: 'Readability score (Flesch)', passed: readabilityScore >= 50, value: `${readabilityScore}/100`, impact: 'medium' },
      ],
    },
    aio: {
      score: aioScoreNullable,
      available: aioScoreNullable !== null,
      unavailableReason:
        aioScoreNullable === null
          ? 'Not Available: Fewer than 20 visible words extracted from HTML.'
          : null,
      summary:
        aioScoreNullable === null
          ? 'Not Available — insufficient visible text for AI entity and clarity analysis.'
          : `Analyzed ${wordCount} words across ${h2Elements.length} H2 sections, ${schemaTypes.length} schema entities, readability ${readabilityScore}/100.`,
      strengths: [
        ...(wordCount >= 400 ? [`Rich topical depth (${wordCount} words)`] : []),
        ...(h2Elements.length >= 2 ? [`Clear section hierarchy (${h2Elements.length} H2s)`] : []),
        ...(htmlLang ? [`Language attribute declared (${htmlLang})`] : []),
        ...(hasStructuredData ? [`Machine-readable JSON-LD (${schemaTypes.slice(0, 3).join(', ')})`] : []),
      ],
      gaps: [
        ...(wordCount < 250 ? ['Low word count limits semantic entity clarity'] : []),
        ...(!hasStructuredData ? ['No machine-readable JSON-LD entities'] : []),
        ...(!htmlLang ? ['Missing <html lang="..."> language declaration'] : []),
      ],
      checks: [
        { name: 'Content depth (>= 400 words)', passed: wordCount >= 400, value: `${wordCount} words`, impact: 'high' },
        { name: 'Semantic heading hierarchy (H2 >= 2)', passed: h2Elements.length >= 2, value: `${h2Elements.length} H2`, impact: 'medium' },
        { name: 'Machine-readable schema entities', passed: hasStructuredData, value: hasStructuredData ? `${schemaTypes.length} types` : 'None', impact: 'high' },
        { name: 'HTML lang declaration', passed: Boolean(htmlLang), value: htmlLang || 'Missing', impact: 'low' },
      ],
    },
    geo: {
      score: geoScoreNullable,
      available: geoScoreNullable !== null,
      unavailableReason:
        geoScoreNullable === null
          ? 'Not Available: Fewer than 20 visible words extracted from HTML.'
          : null,
      summary:
        geoScoreNullable === null
          ? 'Not Available — insufficient visible text to evaluate generative citation readiness.'
          : `Checked brand entity consistency, JSON-LD entity graph, and ${externalLinksCount} outbound source references.`,
      strengths: [
        ...(hasOrgSignal ? ['Brand / site identity metadata detected'] : []),
        ...(hasStructuredData ? [`Schema types: ${schemaTypes.slice(0, 4).join(', ')}`] : []),
        ...(externalLinksCount > 0 ? [`${externalLinksCount} outbound reference links`] : []),
      ],
      gaps: [
        ...(!hasStructuredData ? ['Missing JSON-LD entity markup'] : []),
        ...(!hasOrgSignal ? ['No og:site_name or Organization schema found'] : []),
        ...(externalLinksCount === 0 ? ['No external authoritative citations/references linked'] : []),
      ],
      checks: [
        { name: 'Brand entity signal', passed: hasOrgSignal, value: hasOrgSignal ? 'Present' : 'Missing', impact: 'high' },
        { name: 'JSON-LD structured data', passed: hasStructuredData, value: schemaTypes.join(', ') || 'None', impact: 'high' },
        { name: 'External source citations', passed: externalLinksCount > 0, value: `${externalLinksCount} links`, impact: 'medium' },
        { name: 'Authoritative attribution', passed: hasAuthorSignal, value: hasAuthorSignal ? 'Present' : 'Missing', impact: 'medium' },
      ],
    },
    eeat: {
      score: eeatScore,
      available: true,
      summary: `${EEAT_DISCLAIMER} Experience ${expScore} · Expertise ${expertScore} · Authoritativeness ${authScore} · Trustworthiness ${trustScore}.`,
      subScores: {
        experience: expScore,
        expertise: expertScore,
        authoritativeness: authScore,
        trustworthiness: trustScore,
      },
      strengths: [
        ...(isHttps ? ['HTTPS encryption active'] : []),
        ...(hasExperienceSignals ? ['Practical / first-hand experience signals detected'] : []),
        ...(hasAuthorSignal ? ['Author attribution present'] : []),
        ...(hasPrivacyOrTermsLink ? ['Privacy / Terms trust links detected'] : []),
        ...(hasContactOrAboutLink ? ['About / Contact transparency link detected'] : []),
      ],
      gaps: [
        ...(!isHttps ? ['Insecure HTTP protocol'] : []),
        ...(!hasExperienceSignals ? ['Limited practical examples, case studies, or first-hand evidence'] : []),
        ...(!hasAuthorSignal ? ['Missing explicit author attribution'] : []),
        ...(!hasPrivacyOrTermsLink ? ['No Privacy/Terms link found on page'] : []),
      ],
      checks: [
        { name: 'Experience signals', passed: hasExperienceSignals, value: `${expScore}/100`, impact: 'medium' },
        { name: 'Expertise & author signals', passed: hasAuthorSignal, value: `${expertScore}/100`, impact: 'high' },
        { name: 'Authoritativeness & citations', passed: hasOrgSignal || externalLinksCount > 0, value: `${authScore}/100`, impact: 'medium' },
        { name: 'Trustworthiness (HTTPS + Policies)', passed: isHttps && hasPrivacyOrTermsLink, value: `${trustScore}/100`, impact: 'critical' },
      ],
    },
  };

  return {
    url: pageUrl,
    path: parsedUrl.pathname || '/',
    pageType,
    statusCode,
    loadTimeMs,
    htmlBytes,
    blockingScriptsCount,
    readabilityScore,
    wordCount,
    title: titleText,
    titleLength,
    metaDescription,
    metaDescriptionLength,
    canonicalUrl,
    h1Count: h1Elements.length,
    h2Count: h2Elements.length,
    h3Count,
    h1Text: h1Elements,
    h2Text: h2Elements,
    imagesTotal,
    imagesMissingAlt,
    imagesUnoptimizedCount,
    internalLinksCount,
    externalLinksCount,
    internalLinkUrls: [...internalLinkSet],
    brokenLinksCount: 0,
    brokenLinksList: [],
    hasViewportMeta,
    hasStructuredData,
    schemaTypes,
    hasFaqSchema,
    hasAuthorSignal,
    hasDateSignal,
    hasPrivacyOrTermsLink,
    hasContactOrAboutLink,
    hasOrgSignal,
    isHttps,
    textExcerpt: visibleText.slice(0, 1200),
    normalizedContentFingerprint,
    seoScore,
    aeoScore,
    aioScore,
    geoScore,
    eeatScore,
    overallScore,
    nullableScores: {
      ...nullableScores,
      overall: nullableOverall,
    },
    moduleDetails,
    detectedProblems,
    priorityLevel,
    recommendedFixes,
    issues,
    extractedKeywords: extractTopKeywords(
      visibleText,
      titleText ?? '',
      h1Elements,
      metaDescription ?? '',
      targetKeywords
    ),
  };
}

export async function runWebsiteScan(params: {
  userId: number;
  url: string;
  websiteId?: number;
  websiteName?: string;
  targetKeywords?: string[];
  crawlLimit?: number;
  fastMode?: boolean;
  onProgress?: (update: Partial<ScanProgressState>) => void;
}) {
  const isFast = Boolean(params.fastMode);
  const reportProgress = (update: Partial<ScanProgressState>) => {
    try {
      params.onProgress?.(update);
    } catch {
      // non-fatal progress callback error
    }
  };

  reportProgress({ stage: 'Validating URL and security boundaries...', percent: 5 });
  const parsedEntry = await validatePublicUrl(params.url);
  const origin = parsedEntry.origin;
  const domain = parsedEntry.hostname;

  // Enforce plan limits
  const [plan] = await db
    .select()
    .from(subscriptionPlans)
    .where(eq(subscriptionPlans.userId, params.userId));

  if (plan && plan.scansUsedThisMonth >= plan.monthlyScanLimit) {
    throw new Error(
      `Monthly scan limit (${plan.monthlyScanLimit}) reached for your current plan.`
    );
  }

  const maxAllowedPages = Math.min(plan?.maxPagesPerScan ?? 25, 20);
  const defaultLimit = isFast ? 1 : 8;
  const crawlLimit = Math.max(1, Math.min(params.crawlLimit ?? defaultLimit, maxAllowedPages));

  // Ensure website record exists & belongs to user
  let websiteRecord;
  if (params.websiteId) {
    const [existing] = await db
      .select()
      .from(websites)
      .where(and(eq(websites.id, params.websiteId), eq(websites.userId, params.userId)));
    if (!existing) {
      throw new Error('Website not found or access denied.');
    }
    websiteRecord = existing;
  } else {
    const [existingByDomain] = await db
      .select()
      .from(websites)
      .where(and(eq(websites.userId, params.userId), eq(websites.domain, domain)));

    if (existingByDomain) {
      websiteRecord = existingByDomain;
    } else {
      const [inserted] = await db
        .insert(websites)
        .values({
          userId: params.userId,
          name: params.websiteName?.trim() || domain,
          url: parsedEntry.toString(),
          domain,
          targetKeywords: params.targetKeywords ?? [],
        })
        .returning();
      websiteRecord = inserted;
    }
  }

  const effectiveTargetKeywords =
    params.targetKeywords && params.targetKeywords.length > 0
      ? params.targetKeywords
      : websiteRecord.targetKeywords ?? [];

  // Create audit row
  const [auditRow] = await db
    .insert(seoAudits)
    .values({
      userId: params.userId,
      websiteId: websiteRecord.id,
      status: 'running',
      crawlLimit,
      startedAt: new Date(),
    })
    .returning();

  reportProgress({
    auditId: auditRow.id,
    crawlLimit,
    stage: 'Checking robots.txt and sitemap.xml...',
    percent: 12,
  });

  try {
    let effectiveOrigin = origin;

    // 1 & 2 & Entry HTML & Connected Checkers — Fetch concurrently for maximum speed
    let robotsRules: RobotsRules = {
      raw: '',
      found: false,
      disallow: [],
      allow: [],
      sitemaps: [],
    };
    const defaultSitemapUrl = `${origin}/sitemap.xml`;
    let sitemapUrl: string | null = null;
    const sitemapDiscoveredUrls: string[] = [];
    let sitemapFound = false;

    const entryUrlStr = parsedEntry.toString();
    const fetchEntryWithFallback = async () => {
      try {
        return await safeFetch(entryUrlStr, {
          timeoutMs: isFast ? 7500 : 12000,
          maxBytes: 2_000_000,
        });
      } catch (primaryErr) {
        const rawTrimmed = params.url.trim().toLowerCase();
        if (!rawTrimmed.startsWith('https://') && !rawTrimmed.startsWith('http://')) {
          const httpFallback = entryUrlStr.replace(/^https:\/\//i, 'http://');
          return await safeFetch(httpFallback, {
            timeoutMs: isFast ? 6500 : 10000,
            maxBytes: 2_000_000,
          });
        }
        throw primaryErr;
      }
    };

    const externalCheckersPromise = queryConnectedExternalCheckers(
      params.userId,
      entryUrlStr
    ).catch((): Partial<Record<CheckerPillar, ExternalCheckerResult>> => ({}));

    const [robotsFetchResult, defaultSitemapFetchResult, entryFetchSettled] =
      await Promise.allSettled([
        safeFetch(`${origin}/robots.txt`, {
          timeoutMs: isFast ? 1800 : 3000,
          maxBytes: 150_000,
        }),
        safeFetch(defaultSitemapUrl, {
          timeoutMs: isFast ? 2000 : 3500,
          maxBytes: 1_500_000,
        }),
        fetchEntryWithFallback(),
      ]);

    if (
      robotsFetchResult.status === 'fulfilled' &&
      robotsFetchResult.value.response.ok &&
      robotsFetchResult.value.bodyText
    ) {
      robotsRules = parseRobotsTxt(robotsFetchResult.value.bodyText);
    }

    const allowsEntry = isPathAllowedByRobots(parsedEntry.pathname || '/', robotsRules);
    const effectiveCrawlLimit = allowsEntry ? crawlLimit : 1;
    if (!allowsEntry) {
      reportProgress({
        stage: 'robots.txt restricts automated crawling; analyzing submitted entry URL only...',
        percent: 18,
      });
    }

    const parseSitemapXml = (xmlText: string) => {
      const $xml = cheerio.load(xmlText, { xmlMode: true });
      $xml('loc').each((_, el) => {
        const loc = $xml(el).text().trim();
        if (loc) sitemapDiscoveredUrls.push(loc);
      });
    };

    const customSitemap = robotsRules.sitemaps[0];
    if (!isFast && customSitemap && customSitemap !== defaultSitemapUrl) {
      try {
        const customRes = await safeFetch(customSitemap, { timeoutMs: 3000, maxBytes: 1_500_000 });
        if (customRes.response.ok && customRes.bodyText.includes('<loc>')) {
          sitemapFound = true;
          sitemapUrl = customSitemap;
          parseSitemapXml(customRes.bodyText);
        }
      } catch {
        // ignore custom sitemap failure and fall back to default
      }
    } else if (customSitemap && customSitemap !== defaultSitemapUrl) {
      sitemapFound = true;
      sitemapUrl = customSitemap;
    }

    if (
      !sitemapFound &&
      defaultSitemapFetchResult.status === 'fulfilled' &&
      defaultSitemapFetchResult.value.response.ok &&
      defaultSitemapFetchResult.value.bodyText.includes('<loc>')
    ) {
      sitemapFound = true;
      sitemapUrl = defaultSitemapUrl;
      parseSitemapXml(defaultSitemapFetchResult.value.bodyText);
    }

    // 3. Process entry page (and additional pages when crawlLimit > 1)
    const visited = new Set<string>();
    const crawledPages: CrawledPageAnalysis[] = [];
    const queue: string[] = [];
    let entryFetchError: string | null = null;

    const normEntry = entryUrlStr.replace(/\/$/, '') || entryUrlStr;
    visited.add(normEntry);

    reportProgress({
      stage: `Analyzing entry page (1 of ${crawlLimit})...`,
      currentUrl: entryUrlStr,
      pagesCrawled: 0,
      percent: 24,
    });

    if (entryFetchSettled.status === 'fulfilled') {
      const { response, finalUrl, bodyText, elapsedMs } = entryFetchSettled.value;
      const contentType = (response.headers.get('content-type') || '').toLowerCase();
      const looksLikeHtml =
        contentType.includes('text/html') ||
        contentType.includes('application/xhtml+xml') ||
        (!contentType && /<html|<!doctype\s+html/i.test(bodyText.slice(0, 600))) ||
        /<head[\s>]/i.test(bodyText.slice(0, 1500));

      const isPureWafBlock =
        (response.status === 403 || response.status === 429 || response.status === 503) &&
        (/just a moment\.\.\./i.test(bodyText) ||
          /attention required! \| cloudflare/i.test(bodyText) ||
          bodyText.trim().length < 250);

      if (!looksLikeHtml) {
        entryFetchError = `Entry URL returned non-HTML content-type (${contentType || 'unknown'}).`;
      } else if (response.status >= 400 && (response.status >= 500 || isPureWafBlock) && !/<title>[^<]+<\/title>/i.test(bodyText)) {
        entryFetchError = `Target website returned HTTP ${response.status} (${response.statusText || 'Access Restricted'}).`;
      } else {
        try {
          effectiveOrigin = new URL(finalUrl).origin;
        } catch {
          effectiveOrigin = origin;
        }
        const normFinal = finalUrl.replace(/\/$/, '') || finalUrl;
        visited.add(normFinal);

        const entryAnalysis = analyzeHtmlPage(
          finalUrl,
          response.status,
          elapsedMs,
          bodyText,
          effectiveOrigin,
          finalUrl.startsWith('https://'),
          effectiveTargetKeywords
        );

        if (!allowsEntry) {
          entryAnalysis.detectedProblems.push(
            'robots.txt contains Disallow rule restricting wildcard crawlers on this path'
          );
          entryAnalysis.issues.push({
            category: 'Technical SEO',
            severity: 'high',
            title: 'robots.txt disallows automated crawling',
            description: `robots.txt blocks User-agent: * for "${parsedEntry.pathname || '/'}". Multi-page internal crawling was skipped out of respect for robots.txt; only the submitted URL was inspected.`,
            recommendation:
              'Review robots.txt rules if you want search and AI crawlers to index this section of the website.',
          });
        }

        if (response.status >= 400) {
          entryAnalysis.detectedProblems.push(
            `Target URL responded with HTTP ${response.status} while serving HTML`
          );
          entryAnalysis.issues.push({
            category: 'Technical SEO',
            severity: 'high',
            title: `Non-200 HTTP status returned (${response.status})`,
            description: `The remote server returned HTTP ${response.status} alongside HTML metadata/content. Crawlers may treat this page as restricted or unindexable.`,
            recommendation:
              'Verify server access controls, WAF/bot rules, or authentication gates if search engines should index this URL.',
          });
        }

        crawledPages.push(entryAnalysis);

        reportProgress({
          pagesCrawled: crawledPages.length,
          discoveredUrls: crawledPages.map((p) => p.url),
          percent: Math.min(62, 24 + Math.round((crawledPages.length / effectiveCrawlLimit) * 38)),
        });

        for (const link of entryAnalysis.internalLinkUrls) {
          const normLink = link.replace(/\/$/, '') || link;
          if (!visited.has(normLink) && queue.length < 80) {
            queue.push(link);
          }
        }
      }
    } else {
      const err = entryFetchSettled.reason;
      entryFetchError =
        err instanceof Error ? err.message : 'Unable to connect to the target website.';
    }

    if (crawledPages.length > 0 && effectiveCrawlLimit > 1) {
      for (const sUrl of sitemapDiscoveredUrls.slice(0, 25)) {
        try {
          const u = new URL(sUrl);
          const normS = u.toString().replace(/\/$/, '') || u.toString();
          if (
            (u.origin === effectiveOrigin || u.origin === origin) &&
            !SKIP_EXTENSIONS.test(u.pathname) &&
            !visited.has(normS)
          ) {
            queue.push(u.toString());
          }
        } catch {
          // skip invalid sitemap loc
        }
      }

      while (queue.length > 0 && crawledPages.length < crawlLimit) {
        const batch: string[] = [];
        const needed = Math.min(4, crawlLimit - crawledPages.length);

        while (queue.length > 0 && batch.length < needed) {
          const candidate = queue.shift()!;
          const normCandidate = candidate.replace(/\/$/, '') || candidate;
          if (visited.has(normCandidate)) continue;

          let targetPath = '/';
          try {
            targetPath = new URL(candidate).pathname || '/';
          } catch {
            continue;
          }
          if (!isPathAllowedByRobots(targetPath, robotsRules)) continue;

          visited.add(normCandidate);
          batch.push(candidate);
        }

        if (batch.length === 0) break;

        reportProgress({
          stage: `Crawling ${batch.length} page(s) concurrently (${crawledPages.length}/${crawlLimit} done)...`,
          currentUrl: batch[0],
          pagesCrawled: crawledPages.length,
          percent: Math.min(64, 24 + Math.round((crawledPages.length / crawlLimit) * 40)),
        });

        const batchResults = await Promise.allSettled(
          batch.map((pageUrl) =>
            safeFetch(pageUrl, {
              timeoutMs: 6000,
              maxBytes: 2_000_000,
            })
          )
        );

        for (const res of batchResults) {
          if (res.status !== 'fulfilled') continue;
          const { response, finalUrl, bodyText, elapsedMs } = res.value;
          const contentType = response.headers.get('content-type') || '';
          if (!contentType.includes('text/html') && !contentType.includes('application/xhtml+xml')) {
            continue;
          }
          if (crawledPages.length >= crawlLimit) break;

          const normFinal = finalUrl.replace(/\/$/, '') || finalUrl;
          visited.add(normFinal);

          const analysis = analyzeHtmlPage(
            finalUrl,
            response.status,
            elapsedMs,
            bodyText,
            effectiveOrigin,
            finalUrl.startsWith('https://'),
            effectiveTargetKeywords
          );
          crawledPages.push(analysis);

          for (const link of analysis.internalLinkUrls) {
            const normLink = link.replace(/\/$/, '') || link;
            if (!visited.has(normLink) && queue.length < 80) {
              queue.push(link);
            }
          }
        }

        reportProgress({
          pagesCrawled: crawledPages.length,
          discoveredUrls: crawledPages.map((p) => p.url),
          percent: Math.min(66, 24 + Math.round((crawledPages.length / crawlLimit) * 42)),
        });
      }
    }

    if (crawledPages.length === 0) {
      const failReason =
        entryFetchError || 'No accessible HTML pages could be crawled on the target URL.';
      await db
        .update(seoAudits)
        .set({
          status: 'failed',
          robotsTxtContent: robotsRules.raw.slice(0, 4000) || null,
          robotsAllowsCrawl: true,
          sitemapUrl,
          sitemapPagesCount: sitemapDiscoveredUrls.length,
          errorMessage: failReason,
          completedAt: new Date(),
        })
        .where(eq(seoAudits.id, auditRow.id));

      await db.insert(notifications).values({
        userId: params.userId,
        websiteId: websiteRecord.id,
        type: 'audit_failed',
        title: `Website scan failed for ${domain}`,
        message: failReason,
      });

      throw new Error(failReason);
    }

    // 4. Parallel Broken Link Check + Duplicate Content Check
    reportProgress({
      stage: 'Checking broken links and duplicate signals in parallel...',
      currentUrl: null,
      percent: 70,
    });

    const linkStatusCache = new Map<string, BrokenLinkItem | null>();
    for (const p of crawledPages) {
      linkStatusCache.set(
        p.url,
        p.statusCode >= 400
          ? { url: p.url, statusCode: p.statusCode, reason: `HTTP ${p.statusCode}` }
          : null
      );
    }

    const candidateLinks = [...new Set(crawledPages.flatMap((p) => p.internalLinkUrls))]
      .filter((u) => !linkStatusCache.has(u))
      .slice(0, isFast ? 3 : 8);

    await Promise.all(
      candidateLinks.map(async (linkUrl) => {
        try {
          const res = await safeFetch(linkUrl, {
            method: 'HEAD',
            timeoutMs: isFast ? 1500 : 2500,
          });
          if (res.response.status >= 400 && res.response.status !== 405) {
            linkStatusCache.set(linkUrl, {
              url: linkUrl,
              statusCode: res.response.status,
              reason: `HTTP ${res.response.status}`,
            });
          } else {
            linkStatusCache.set(linkUrl, null);
          }
        } catch (err) {
          linkStatusCache.set(linkUrl, {
            url: linkUrl,
            statusCode: null,
            reason: err instanceof Error ? err.message : 'Request failed',
          });
        }
      })
    );

    // Cross-page duplicate content checks
    const titleGroups = new Map<string, string[]>();
    const metaGroups = new Map<string, string[]>();
    const bodyGroups = new Map<string, string[]>();
    for (const p of crawledPages) {
      if (p.title) {
        const k = p.title.toLowerCase().trim();
        titleGroups.set(k, [...(titleGroups.get(k) ?? []), p.url]);
      }
      if (p.metaDescription) {
        const k = p.metaDescription.toLowerCase().trim();
        metaGroups.set(k, [...(metaGroups.get(k) ?? []), p.url]);
      }
      if (p.normalizedContentFingerprint.length >= 120) {
        bodyGroups.set(p.normalizedContentFingerprint, [
          ...(bodyGroups.get(p.normalizedContentFingerprint) ?? []),
          p.url,
        ]);
      }
    }

    const duplicateTitles = [...titleGroups.entries()]
      .filter(([, urls]) => urls.length > 1)
      .map(([t, urls]) => `"${t.slice(0, 50)}" shared across ${urls.length} URLs`);
    const duplicateMetaDescriptions = [...metaGroups.entries()]
      .filter(([, urls]) => urls.length > 1)
      .map(([m, urls]) => `"${m.slice(0, 55)}..." shared across ${urls.length} URLs`);
    const nearDuplicatePages = [...bodyGroups.values()]
      .filter((urls) => urls.length > 1)
      .map((urls) => urls.join(' & '));

    for (const page of crawledPages) {
      const broken: BrokenLinkItem[] = [];
      for (const link of page.internalLinkUrls) {
        const status = linkStatusCache.get(link);
        if (status) broken.push(status);
      }
      page.brokenLinksList = broken;
      page.brokenLinksCount = broken.length;
      if (broken.length > 0) {
        page.seoScore = clampScore(page.seoScore - Math.min(15, broken.length * 5));
        page.detectedProblems.push(`${broken.length} broken internal link(s) detected`);
        page.issues.push({
          category: 'Technical SEO',
          severity: 'high',
          title: `${broken.length} broken internal link(s) found`,
          description: `Links returning errors: ${broken.map((b) => `${b.url} (${b.reason})`).join(', ')}`,
          recommendation: 'Update or remove broken internal links so crawlers and users do not hit dead ends.',
        });
      }

      if (page.title && (titleGroups.get(page.title.toLowerCase().trim())?.length ?? 0) > 1) {
        page.seoScore = clampScore(page.seoScore - 5);
        page.detectedProblems.push('Duplicate <title> tag across multiple pages');
        page.issues.push({
          category: 'On-Page SEO',
          severity: 'medium',
          title: 'Duplicate page title detected',
          description: `Title "${page.title.slice(0, 60)}" appears on multiple crawled pages.`,
          recommendation: 'Write a unique <title> tag reflecting each page’s distinct topic.',
        });
      }

      if (
        page.metaDescription &&
        (metaGroups.get(page.metaDescription.toLowerCase().trim())?.length ?? 0) > 1
      ) {
        page.seoScore = clampScore(page.seoScore - 4);
        page.issues.push({
          category: 'On-Page SEO',
          severity: 'low',
          title: 'Duplicate meta description detected',
          description: 'Multiple pages share identical meta descriptions.',
          recommendation: 'Provide distinct meta descriptions tailored to each URL.',
        });
      }

      page.nullableScores.seo = page.seoScore;
      const weighted = computeWeightedOverallScore(page.nullableScores);
      page.nullableScores.overall = weighted.overall;
      page.overallScore = weighted.overall ?? page.seoScore;
      page.moduleDetails.seo.score = page.seoScore;
      page.moduleDetails.incompleteDataNote = weighted.incompleteDataNote;
    }

    // Aggregate site keywords across crawled pages
    const keywordMap = new Map<
      string,
      {
        keyword: string;
        sourceUrl: string;
        occurrences: number;
        densityPct: string;
        inTitle: boolean;
        inH1: boolean;
        inMeta: boolean;
      }
    >();
    for (const page of crawledPages) {
      for (const kw of page.extractedKeywords) {
        const existing = keywordMap.get(kw.keyword);
        if (!existing || kw.occurrences > existing.occurrences) {
          keywordMap.set(kw.keyword, { ...kw, sourceUrl: page.url });
        }
      }
    }
    const topKeywordsList = [...keywordMap.values()]
      .sort((a, b) => b.occurrences - a.occurrences)
      .slice(0, 15);

    // 5. Real Gemini AI Analysis (gemini-4-hydrogen)
    reportProgress({
      stage: 'Running SEO, AEO, AIO, GEO, E-E-A-T & Gemini AI synthesis...',
      percent: 80,
    });

    let aiInsights: GeminiSiteAuditEnrichment | null = null;
    let aiErrorMessage: string | null = null;
    const [aiResult, externalOutcomes] = await Promise.all([
      isFast
        ? Promise.resolve(null)
        : generateAuditAiInsights({
            domain,
            targetKeywords: effectiveTargetKeywords,
            pages: crawledPages.map((p) => ({
              url: p.url,
              title: p.title,
              metaDescription: p.metaDescription,
              h1Text: p.h1Text,
              h2Text: p.h2Text,
              wordCount: p.wordCount,
              schemaTypes: p.schemaTypes,
              textExcerpt: p.textExcerpt,
              baseScores: {
                seo: p.nullableScores.seo,
                aeo: p.nullableScores.aeo,
                aio: p.nullableScores.aio,
                geo: p.nullableScores.geo,
                eeat: p.nullableScores.eeat,
              },
            })),
            topKeywords: topKeywordsList.map((k) => k.keyword),
          }).catch((err) => {
            const raw = err instanceof Error ? err.message : String(err);
            aiErrorMessage =
              raw.includes('503') || raw.includes('UNAVAILABLE') || raw.includes('429')
                ? 'AI qualitative enrichment was temporarily busy; all deterministic 5-pillar scores were computed normally.'
                : 'AI qualitative enrichment unavailable for this request; deterministic 5-pillar scores were computed normally.';
            console.error('Gemini AI audit enrichment error:', err);
            return null;
          }),
      externalCheckersPromise,
    ]);
    aiInsights = aiResult;

    // Attach Gemini qualitative intelligence without mutating deterministic numerical scores
    // so identical URLs tested across SEO, AEO, AIO, GEO, E-E-A-T, and Website Scanner stay 100% consistent.
    if (aiInsights) {
      for (const page of crawledPages) {
        const weighted = computeWeightedOverallScore(page.nullableScores);
        page.nullableScores.overall = weighted.overall;
        page.overallScore = weighted.overall ?? page.seoScore;

        page.moduleDetails.aeo.score = page.nullableScores.aeo;
        page.moduleDetails.aeo.highlights = {
          snippetOpportunities: aiInsights.aeoAnalysis.snippetOpportunities,
          faqSuggestions: aiInsights.aeoAnalysis.faqSuggestions,
          answerOptimizationRecommendations:
            aiInsights.aeoAnalysis.answerOptimizationRecommendations,
        };

        page.moduleDetails.aio.score = page.nullableScores.aio;
        page.moduleDetails.aio.summary = aiInsights.aioAnalysis.entityClarity;
        page.moduleDetails.aio.strengths.push(...aiInsights.aioAnalysis.strengths.slice(0, 2));
        page.moduleDetails.aio.gaps.push(...aiInsights.aioAnalysis.gaps.slice(0, 2));
        page.moduleDetails.aio.highlights = {
          entityClarity: aiInsights.aioAnalysis.entityClarity,
          contentClarityReport: aiInsights.aioAnalysis.contentClarityReport,
          aiReadabilityReport: aiInsights.aioAnalysis.aiReadabilityReport,
          semanticTopics: aiInsights.aioAnalysis.semanticTopics,
        };

        page.moduleDetails.geo.score = page.nullableScores.geo;
        page.moduleDetails.geo.summary = `${aiInsights.geoAnalysis.brandConsistency} ${aiInsights.geoAnalysis.citationReadiness}`;
        page.moduleDetails.geo.strengths.push(...aiInsights.geoAnalysis.strengths.slice(0, 2));
        page.moduleDetails.geo.gaps.push(...aiInsights.geoAnalysis.gaps.slice(0, 2));
        page.moduleDetails.geo.highlights = {
          brandConsistency: aiInsights.geoAnalysis.brandConsistency,
          citationReadiness: aiInsights.geoAnalysis.citationReadiness,
          contentTrustAnalysis: aiInsights.geoAnalysis.contentTrustAnalysis,
        };

        page.moduleDetails.eeat.score = page.eeatScore;
        page.moduleDetails.eeat.summary = `${EEAT_DISCLAIMER} ${aiInsights.eeatAnalysis.trustAssessment}`;
        page.moduleDetails.eeat.highlights = {
          experienceSignals: aiInsights.eeatAnalysis.experienceSignals,
          expertiseSignals: aiInsights.eeatAnalysis.expertiseSignals,
          authoritativenessSignals: aiInsights.eeatAnalysis.authoritativenessSignals,
          credibilityGaps: aiInsights.eeatAnalysis.credibilityGaps,
        };
      }
    }

    // Apply exact scores returned by any connected external Checker Websites (SEO/AEO/AIO/GEO/E-E-A-T)
    const externalKeys: CheckerPillar[] = ['seo', 'aeo', 'aio', 'geo', 'eeat'];
    for (const key of externalKeys) {
      const ext = externalOutcomes[key];
      if (!ext || !ext.ok || ext.score === null) continue;
      for (const page of crawledPages) {
        page.nullableScores[key] = ext.score;
        if (key === 'seo') page.seoScore = ext.score;
        if (key === 'aeo') page.aeoScore = ext.score;
        if (key === 'aio') page.aioScore = ext.score;
        if (key === 'geo') page.geoScore = ext.score;
        if (key === 'eeat') page.eeatScore = ext.score;

        page.moduleDetails[key].score = ext.score;
        page.moduleDetails[key].available = true;
        page.moduleDetails[key].unavailableReason = null;
        page.moduleDetails[key].summary = ext.summary
          ? `[External ${ext.checkerName}] ${ext.summary}`
          : `Exact score synced from connected ${ext.checkerName} (${ext.checkerUrl}): ${ext.score}/100.`;
        page.moduleDetails[key].strengths.unshift(
          `Synced exact score from ${ext.checkerName}: ${ext.score}/100`
        );

        const weighted = computeWeightedOverallScore(page.nullableScores);
        page.nullableScores.overall = weighted.overall;
        page.overallScore = weighted.overall ?? page.seoScore;
      }
    }

    // Aggregate scores respecting Not Available entries
    const avgNullable = (vals: Array<number | null>): number | null => {
      const valid = vals.filter((v): v is number => typeof v === 'number');
      if (valid.length === 0) return null;
      return Math.round(valid.reduce((s, n) => s + n, 0) / valid.length);
    };

    const aggNullable = {
      seo: avgNullable(crawledPages.map((p) => p.nullableScores.seo)),
      aeo: avgNullable(crawledPages.map((p) => p.nullableScores.aeo)),
      aio: avgNullable(crawledPages.map((p) => p.nullableScores.aio)),
      geo: avgNullable(crawledPages.map((p) => p.nullableScores.geo)),
      eeat: avgNullable(crawledPages.map((p) => p.nullableScores.eeat)),
    };
    const siteWeighted = computeWeightedOverallScore(aggNullable);

    const aggSeo = aggNullable.seo ?? 0;
    const aggAeo = aggNullable.aeo ?? 0;
    const aggAio = aggNullable.aio ?? 0;
    const aggGeo = aggNullable.geo ?? 0;
    const aggEeat = aggNullable.eeat ?? 0;
    const aggOverall = siteWeighted.overall ?? aggSeo;

    const avgEeatSub = {
      experience: avgNullable(crawledPages.map((p) => p.moduleDetails.eeat.subScores?.experience ?? null)),
      expertise: avgNullable(crawledPages.map((p) => p.moduleDetails.eeat.subScores?.expertise ?? null)),
      authoritativeness: avgNullable(
        crawledPages.map((p) => p.moduleDetails.eeat.subScores?.authoritativeness ?? null)
      ),
      trustworthiness: avgNullable(
        crawledPages.map((p) => p.moduleDetails.eeat.subScores?.trustworthiness ?? null)
      ),
    };

    const allIssues = crawledPages.flatMap((p) =>
      p.issues.map((i) => ({ ...i, pageUrl: p.url }))
    );
    const issueCounts = {
      critical: allIssues.filter((i) => i.severity === 'critical').length,
      high: allIssues.filter((i) => i.severity === 'high').length,
      medium: allIssues.filter((i) => i.severity === 'medium').length,
      low: allIssues.filter((i) => i.severity === 'low').length,
    };

    const avgLatency = Math.round(
      crawledPages.reduce((s, p) => s + p.loadTimeMs, 0) / crawledPages.length
    );
    const avgWords = Math.round(
      crawledPages.reduce((s, p) => s + p.wordCount, 0) / crawledPages.length
    );
    const avgReadability = Math.round(
      crawledPages.reduce((s, p) => s + p.readabilityScore, 0) / crawledPages.length
    );
    const mobileReadyPages = crawledPages.filter((p) => p.hasViewportMeta).length;
    const httpsPages = crawledPages.filter((p) => p.isHttps).length;
    const totalBrokenLinks = crawledPages.reduce((s, p) => s + p.brokenLinksCount, 0);
    const totalMissingAlt = crawledPages.reduce((s, p) => s + p.imagesMissingAlt, 0);
    const totalImages = crawledPages.reduce((s, p) => s + p.imagesTotal, 0);

    const uniqueRecommendedFixes = [
      ...new Set(crawledPages.flatMap((p) => p.recommendedFixes)),
    ].slice(0, 10);

    const workingWellFallback: string[] = [];
    if (httpsPages === crawledPages.length) workingWellFallback.push('All crawled pages enforce HTTPS transport encryption.');
    if (mobileReadyPages === crawledPages.length) workingWellFallback.push('Responsive mobile viewport meta tags are configured across all crawled URLs.');
    if (sitemapFound) workingWellFallback.push(`XML sitemap discovered with ${sitemapDiscoveredUrls.length} URLs.`);
    if (totalBrokenLinks === 0) workingWellFallback.push('Zero broken internal links found in sampled links.');
    if (workingWellFallback.length === 0) workingWellFallback.push('Target domain is reachable and returns indexable HTML.');

    const problemsDetectedFallback = [
      ...new Set(crawledPages.flatMap((p) => p.detectedProblems)),
    ].slice(0, 8);

    const immediateAttentionFallback = allIssues
      .filter((i) => i.severity === 'critical' || i.severity === 'high')
      .map((i) => `${i.title} (${i.pageUrl})`)
      .slice(0, 6);

    const overallReport: OverallReportPayload = {
      websiteName: websiteRecord.name,
      websiteUrl: websiteRecord.url,
      domain,
      analysisDate: new Date().toISOString(),
      totalPagesAnalyzed: crawledPages.length,
      scoringFormula:
        'Overall = (SEO × 0.30) + (AEO × 0.20) + (AIO × 0.15) + (GEO × 0.15) + (E-E-A-T × 0.20)',
      scores: {
        seo: aggNullable.seo,
        aeo: aggNullable.aeo,
        aio: aggNullable.aio,
        geo: aggNullable.geo,
        eeat: aggNullable.eeat,
        overall: siteWeighted.overall,
        eeatSubScores: avgEeatSub,
      },
      incompleteDataNote: siteWeighted.incompleteDataNote,
      issueCounts,
      duplicateSignals: {
        duplicateTitles,
        duplicateMetaDescriptions,
        nearDuplicatePages,
      },
      subReports: {
        technicalSeo: `Crawled ${crawledPages.length} page(s). Robots.txt ${robotsRules.found ? 'found' : 'missing'}, XML Sitemap ${sitemapFound ? `found (${sitemapDiscoveredUrls.length} URLs)` : 'missing'}. Total broken internal links: ${totalBrokenLinks}. Duplicate titles: ${duplicateTitles.length}.`,
        aiSearchOptimization: aiInsights
          ? `${aiInsights.aioAnalysis.entityClarity} ${aiInsights.geoAnalysis.citationReadiness}`
          : `AEO ${aggNullable.aeo ?? 'Not Available'}/100, AIO ${aggNullable.aio ?? 'Not Available'}/100, GEO ${aggNullable.geo ?? 'Not Available'}/100 based on heading structure, question formatting, and JSON-LD coverage.`,
        contentQuality: `Average word count across crawled pages is ${avgWords} words with an average Flesch readability score of ${avgReadability}/100. ${totalMissingAlt} of ${totalImages} images lack alt attributes.`,
        websiteTrust: `${httpsPages}/${crawledPages.length} pages use HTTPS. E-E-A-T breakdown — Experience: ${avgEeatSub.experience ?? 'N/A'}, Expertise: ${avgEeatSub.expertise ?? 'N/A'}, Authoritativeness: ${avgEeatSub.authoritativeness ?? 'N/A'}, Trustworthiness: ${avgEeatSub.trustworthiness ?? 'N/A'}.`,
        mobileOptimization: `${mobileReadyPages}/${crawledPages.length} crawled pages configure a responsive viewport meta tag.`,
        pagePerformance: `Average initial HTML response time is ${avgLatency}ms. ${CWV_DISCLAIMER}`,
      },
      recommendedFixes: uniqueRecommendedFixes,
      finalImprovementStrategy: aiInsights
        ? aiInsights.recommendations.slice(0, 5).map((r) => `[${r.priority.toUpperCase()} · ${r.module}] ${r.title}: ${r.actionSteps[0] ?? r.rationale}`)
        : uniqueRecommendedFixes.slice(0, 5),
      finalAssessment: aiInsights?.finalAssessment ?? {
        workingWell: workingWellFallback,
        problemsDetected:
          problemsDetectedFallback.length > 0
            ? problemsDetectedFallback
            : ['No major structural problems detected during crawl.'],
        immediateAttention:
          immediateAttentionFallback.length > 0
            ? immediateAttentionFallback
            : ['No critical or high-severity issues detected.'],
        improveFirst:
          immediateAttentionFallback[0] ??
          uniqueRecommendedFixes[0] ??
          'Continue publishing question-led content backed by FAQPage and Organization JSON-LD schema.',
        searchReadinessNextSteps: [
          'Resolve critical and high-priority technical/on-page issues first.',
          'Add Organization, Article, and FAQPage JSON-LD structured data to strengthen AEO, AIO, and GEO.',
          'Add clear author attribution, Contact, About, and Privacy pages to raise E-E-A-T trust signals.',
        ],
      },
      eeatDisclaimer: EEAT_DISCLAIMER,
      cwvDisclaimer: CWV_DISCLAIMER,
    };

    // 6. Batch-save per-page records, issues, and URL-by-URL reports
    reportProgress({ stage: 'Saving URL reports and Overall Report...', percent: 92 });

    const now = new Date();
    const insertedUrlRows = await db
      .insert(websiteUrls)
      .values(
        crawledPages.map((page) => ({
          userId: params.userId,
          websiteId: websiteRecord.id,
          url: page.url,
          path: page.path,
          statusCode: page.statusCode,
          title: page.title,
          metaDescription: page.metaDescription,
          canonicalUrl: page.canonicalUrl,
          wordCount: page.wordCount,
          loadTimeMs: page.loadTimeMs,
          lastAnalyzedAt: now,
        }))
      )
      .returning();

    const savedResults = await db
      .insert(auditResults)
      .values(
        crawledPages.map((page, idx) => ({
          userId: params.userId,
          auditId: auditRow.id,
          websiteId: websiteRecord.id,
          websiteUrlId: insertedUrlRows[idx].id,
          pageUrl: page.url,
          statusCode: page.statusCode,
          loadTimeMs: page.loadTimeMs,
          wordCount: page.wordCount,
          title: page.title,
          titleLength: page.titleLength,
          metaDescription: page.metaDescription,
          metaDescriptionLength: page.metaDescriptionLength,
          canonicalUrl: page.canonicalUrl,
          h1Count: page.h1Count,
          h2Count: page.h2Count,
          h3Count: page.h3Count,
          imagesTotal: page.imagesTotal,
          imagesMissingAlt: page.imagesMissingAlt,
          internalLinksCount: page.internalLinksCount,
          externalLinksCount: page.externalLinksCount,
          brokenLinksCount: page.brokenLinksCount,
          brokenLinksList: page.brokenLinksList,
          hasViewportMeta: page.hasViewportMeta,
          hasStructuredData: page.hasStructuredData,
          schemaTypes: page.schemaTypes,
          seoScore: page.seoScore,
          aeoScore: page.aeoScore,
          aioScore: page.aioScore,
          geoScore: page.geoScore,
          eeatScore: page.eeatScore,
          overallScore: page.overallScore,
          moduleDetails: page.moduleDetails,
          detectedProblems: page.detectedProblems,
          priorityLevel: page.priorityLevel,
          recommendedFixes: page.recommendedFixes,
          analyzedAt: now,
        }))
      )
      .returning();

    const allIssueRows = crawledPages.flatMap((page, idx) =>
      page.issues.map((iss) => ({
        userId: params.userId,
        websiteId: websiteRecord.id,
        auditId: auditRow.id,
        auditResultId: savedResults[idx].id,
        pageUrl: page.url,
        category: iss.category,
        severity: iss.severity,
        title: iss.title,
        description: iss.description,
        recommendation: iss.recommendation,
        status: 'open',
      }))
    );

    const urlReportRows = crawledPages.map((page, idx) => ({
      userId: params.userId,
      websiteId: websiteRecord.id,
      auditId: auditRow.id,
      auditResultId: savedResults[idx].id,
      title: `URL Report: ${page.path}`,
      reportType: 'url_report' as const,
      pageUrl: page.url,
      seoScore: page.seoScore,
      aeoScore: page.aeoScore,
      aioScore: page.aioScore,
      geoScore: page.geoScore,
      eeatScore: page.eeatScore,
      overallScore: page.overallScore,
      reportData: {
        pageType: page.pageType,
        statusCode: page.statusCode,
        loadTimeMs: page.loadTimeMs,
        htmlBytes: page.htmlBytes,
        wordCount: page.wordCount,
        readabilityScore: page.readabilityScore,
        title: page.title,
        metaDescription: page.metaDescription,
        canonicalUrl: page.canonicalUrl,
        nullableScores: page.nullableScores,
        detectedProblems: page.detectedProblems,
        priorityLevel: page.priorityLevel,
        recommendedFixes: page.recommendedFixes,
        moduleDetails: page.moduleDetails,
      },
    }));

    await Promise.all([
      allIssueRows.length > 0 ? db.insert(seoIssues).values(allIssueRows) : Promise.resolve(),
      urlReportRows.length > 0 ? db.insert(reports).values(urlReportRows) : Promise.resolve(),
    ]);

    // Save Recommendations (AI-enriched or fast deterministic)
    if (aiInsights?.recommendations?.length) {
      await db.insert(aiRecommendations).values(
        aiInsights.recommendations.map((rec) => ({
          userId: params.userId,
          websiteId: websiteRecord.id,
          auditId: auditRow.id,
          module: rec.module || 'SEO',
          priority: rec.priority || 'medium',
          title: rec.title,
          rationale: rec.rationale,
          actionSteps: rec.actionSteps ?? [],
          suggestedTitle: rec.suggestedTitle || null,
          suggestedMetaDescription: rec.suggestedMetaDescription || null,
        }))
      );
    } else if (uniqueRecommendedFixes.length > 0) {
      await db.insert(aiRecommendations).values(
        uniqueRecommendedFixes.slice(0, 5).map((fix, idx) => ({
          userId: params.userId,
          websiteId: websiteRecord.id,
          auditId: auditRow.id,
          module: idx === 0 ? 'SEO' : idx === 1 ? 'AEO' : idx === 2 ? 'AIO' : idx === 3 ? 'GEO' : 'E-E-A-T',
          priority: idx < 2 ? 'high' : 'medium',
          title: fix.length > 110 ? `${fix.slice(0, 107)}...` : fix,
          rationale: fix,
          actionSteps: [fix],
          suggestedTitle: null,
          suggestedMetaDescription: null,
        }))
      );
    }

    // Save Keywords enriched with Gemini intent
    const intentLookup = new Map(
      (aiInsights?.keywordInsights ?? []).map((ki) => [ki.keyword.toLowerCase(), ki])
    );

    if (topKeywordsList.length > 0) {
      await db.insert(keywords).values(
        topKeywordsList.map((kw) => {
          const aiKw = intentLookup.get(kw.keyword.toLowerCase());
          return {
            userId: params.userId,
            websiteId: websiteRecord.id,
            auditId: auditRow.id,
            keyword: kw.keyword,
            sourceUrl: kw.sourceUrl,
            occurrences: kw.occurrences,
            densityPct: kw.densityPct,
            inTitle: kw.inTitle,
            inH1: kw.inH1,
            inMeta: kw.inMeta,
            intent: aiKw?.intent ?? 'informational',
            aiSuggestion: aiKw?.suggestion ?? null,
          };
        })
      );
    }

    // Create full site audit report with Complete Overall Report payload
    const summaryText =
      aiInsights?.executiveSummary ??
      `Crawled ${crawledPages.length} page(s) on ${domain}. Overall weighted score: ${aggOverall}/100.${
        aiErrorMessage ? ` Note: AI enrichment unavailable (${aiErrorMessage}).` : ''
      }`;

    const [savedSiteReport] = await db
      .insert(reports)
      .values({
        userId: params.userId,
        websiteId: websiteRecord.id,
        auditId: auditRow.id,
        title: `Complete Overall Report: ${domain}`,
        reportType: 'site_audit',
        pageUrl: parsedEntry.toString(),
        seoScore: aggSeo,
        aeoScore: aggAeo,
        aioScore: aggAio,
        geoScore: aggGeo,
        eeatScore: aggEeat,
        overallScore: aggOverall,
        reportData: {
          pagesCrawled: crawledPages.length,
          sitemapFound,
          sitemapPagesCount: sitemapDiscoveredUrls.length,
          robotsTxtFound: robotsRules.found,
          summary: summaryText,
          aiInsights,
          overallReport,
        },
      })
      .returning();

    // Update audit row & website summary
    const [completedAudit] = await db
      .update(seoAudits)
      .set({
        status: 'completed',
        pagesCrawled: crawledPages.length,
        sitemapUrl,
        sitemapPagesCount: sitemapDiscoveredUrls.length,
        robotsTxtContent: robotsRules.raw.slice(0, 4000) || null,
        robotsAllowsCrawl: allowsEntry,
        seoScore: aggSeo,
        aeoScore: aggAeo,
        aioScore: aggAio,
        geoScore: aggGeo,
        eeatScore: aggEeat,
        overallScore: aggOverall,
        summary: summaryText,
        errorMessage: aiErrorMessage,
        completedAt: new Date(),
      })
      .where(eq(seoAudits.id, auditRow.id))
      .returning();

    const [updatedWebsite] = await db
      .update(websites)
      .set({
        url: parsedEntry.toString(),
        lastAuditId: completedAudit.id,
        lastSeoScore: aggSeo,
        lastAeoScore: aggAeo,
        lastAioScore: aggAio,
        lastGeoScore: aggGeo,
        lastEeatScore: aggEeat,
        lastOverallScore: aggOverall,
        totalPagesFound: Math.max(crawledPages.length, sitemapDiscoveredUrls.length),
        sitemapFound,
        robotsTxtFound: robotsRules.found,
        lastScannedAt: new Date(),
      })
      .where(eq(websites.id, websiteRecord.id))
      .returning();

    await db
      .update(subscriptionPlans)
      .set({
        scansUsedThisMonth: sql`${subscriptionPlans.scansUsedThisMonth} + 1`,
      })
      .where(eq(subscriptionPlans.userId, params.userId));

    await db.insert(notifications).values({
      userId: params.userId,
      websiteId: websiteRecord.id,
      type: issueCounts.critical > 0 ? 'critical_issue' : 'audit_complete',
      title: `Audit completed for ${domain} (${aggOverall}/100)`,
      message: `Crawled ${crawledPages.length} page(s). SEO ${aggSeo} · AEO ${aggAeo} · AIO ${aggAio} · GEO ${aggGeo} · E-E-A-T ${aggEeat}${
        issueCounts.critical > 0 ? ` — ${issueCounts.critical} critical issue(s) detected.` : '.'
      }`,
    });

    reportProgress({
      stage: 'Analysis complete.',
      percent: 100,
      pagesCrawled: crawledPages.length,
    });

    return {
      audit: completedAudit,
      website: updatedWebsite ?? websiteRecord,
      results: savedResults,
      overallReportId: savedSiteReport?.id ?? null,
      overallReport,
      aiError: aiErrorMessage,
    };
  } catch (err) {
    const errMessage = err instanceof Error ? err.message : 'Website scan failed.';
    await db
      .update(seoAudits)
      .set({
        status: 'failed',
        errorMessage: errMessage,
        completedAt: new Date(),
      })
      .where(eq(seoAudits.id, auditRow.id));
    throw err;
  }
}

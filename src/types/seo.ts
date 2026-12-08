export type NavSection =
  | 'dashboard'
  | 'websites'
  | 'audits'
  | 'urls'
  | 'keywords'
  | 'issues'
  | 'seo'
  | 'aeo'
  | 'aio'
  | 'geo'
  | 'eeat'
  | 'connectors'
  | 'reports'
  | 'notifications'
  | 'settings'
  | 'profile';

export interface ExternalCheckerConnectionRecord {
  id: number;
  pillar: 'seo' | 'aeo' | 'aio' | 'geo' | 'eeat';
  checkerName: string;
  checkerUrl: string | null;
  enabled: boolean;
  httpMethod: 'GET' | 'POST';
  urlParamName: string;
  scoreJsonPath: string | null;
  authHeaderName: string | null;
  hasAuthHeader: boolean;
  lastStatus: string;
  lastError: string | null;
  lastScore: number | null;
  lastCheckedUrl: string | null;
  lastSyncedAt: string | null;
}

export interface UserRecord {
  id: number;
  uid: string;
  email: string;
  authProvider?: string;
  displayName: string | null;
  photoUrl: string | null;
  emailVerified: boolean;
  role: string;
  createdAt: string;
}

export interface UserProfileRecord {
  id: number;
  userId: number;
  companyName: string | null;
  jobTitle: string | null;
  defaultCrawlLimit: number;
  themePreference: 'dark' | 'light';
  emailNotifications: boolean;
  weeklyDigest: boolean;
}

export interface SubscriptionPlanRecord {
  id: number;
  userId: number;
  planTier: string;
  monthlyScanLimit: number;
  maxPagesPerScan: number;
  scansUsedThisMonth: number;
  status: string;
  renewsAt: string;
}

export interface SessionData {
  user: UserRecord;
  profile: UserProfileRecord | null;
  plan: SubscriptionPlanRecord | null;
}

export interface WebsiteRecord {
  id: number;
  userId: number;
  name: string;
  url: string;
  domain: string;
  targetKeywords: string[];
  lastAuditId: number | null;
  lastSeoScore: number;
  lastAeoScore: number;
  lastAioScore: number;
  lastGeoScore: number;
  lastEeatScore: number;
  lastOverallScore: number;
  totalPagesFound: number;
  sitemapFound: boolean;
  robotsTxtFound: boolean;
  lastScannedAt: string | null;
  createdAt: string;
}

export interface SeoAuditRecord {
  id: number;
  userId: number;
  websiteId: number;
  status: string;
  pagesCrawled: number;
  crawlLimit: number;
  sitemapUrl: string | null;
  sitemapPagesCount: number;
  robotsTxtContent: string | null;
  robotsAllowsCrawl: boolean;
  seoScore: number;
  aeoScore: number;
  aioScore: number;
  geoScore: number;
  eeatScore: number;
  overallScore: number;
  summary: string | null;
  errorMessage: string | null;
  startedAt: string;
  completedAt: string | null;
}

export interface ModuleCheckItem {
  name: string;
  passed: boolean;
  value: string;
  impact: 'critical' | 'high' | 'medium' | 'low';
}

export interface ModuleAnalysisDetail {
  score: number | null;
  available?: boolean;
  unavailableReason?: string | null;
  summary: string;
  strengths: string[];
  gaps: string[];
  checks: ModuleCheckItem[];
  highlights?: Record<string, string | string[]>;
  subScores?: {
    experience: number | null;
    expertise: number | null;
    authoritativeness: number | null;
    trustworthiness: number | null;
  };
}

export interface AuditModuleBreakdown {
  seo: ModuleAnalysisDetail;
  aeo: ModuleAnalysisDetail;
  aio: ModuleAnalysisDetail;
  geo: ModuleAnalysisDetail;
  eeat: ModuleAnalysisDetail;
  pageType?: string;
  readabilityScore?: number;
  htmlBytes?: number;
  incompleteDataNote?: string | null;
  cwvNote?: string;
}

export interface BrokenLinkItem {
  url: string;
  statusCode: number | null;
  reason: string;
}

export interface AuditResultRecord {
  id: number;
  userId: number;
  auditId: number;
  websiteId: number;
  websiteUrlId: number;
  pageUrl: string;
  statusCode: number;
  loadTimeMs: number;
  wordCount: number;
  title: string | null;
  titleLength: number;
  metaDescription: string | null;
  metaDescriptionLength: number;
  canonicalUrl: string | null;
  h1Count: number;
  h2Count: number;
  h3Count: number;
  imagesTotal: number;
  imagesMissingAlt: number;
  internalLinksCount: number;
  externalLinksCount: number;
  brokenLinksCount: number;
  brokenLinksList: BrokenLinkItem[];
  hasViewportMeta: boolean;
  hasStructuredData: boolean;
  schemaTypes: string[];
  seoScore: number;
  aeoScore: number;
  aioScore: number;
  geoScore: number;
  eeatScore: number;
  overallScore: number;
  moduleDetails: AuditModuleBreakdown | null;
  detectedProblems: string[];
  priorityLevel: 'critical' | 'high' | 'medium' | 'low';
  recommendedFixes: string[];
  analyzedAt: string;
}

export interface SeoIssueRecord {
  id: number;
  userId: number;
  websiteId: number;
  auditId: number;
  auditResultId: number | null;
  pageUrl: string;
  category: string;
  severity: 'critical' | 'high' | 'medium' | 'low';
  title: string;
  description: string;
  recommendation: string;
  status: 'open' | 'resolved' | 'ignored';
  createdAt: string;
}

export interface AiRecommendationRecord {
  id: number;
  userId: number;
  websiteId: number;
  auditId: number;
  module: string;
  priority: string;
  title: string;
  rationale: string;
  actionSteps: string[];
  suggestedTitle: string | null;
  suggestedMetaDescription: string | null;
  applied: boolean;
  createdAt: string;
}

export interface KeywordRecord {
  id: number;
  userId: number;
  websiteId: number;
  auditId: number | null;
  keyword: string;
  sourceUrl: string | null;
  occurrences: number;
  densityPct: string;
  inTitle: boolean;
  inH1: boolean;
  inMeta: boolean;
  intent: string;
  aiSuggestion: string | null;
  createdAt: string;
}

export interface OverallReportPayload {
  websiteName: string;
  websiteUrl: string;
  domain: string;
  analysisDate: string;
  totalPagesAnalyzed: number;
  scoringFormula: string;
  scores: {
    seo: number | null;
    aeo: number | null;
    aio: number | null;
    geo: number | null;
    eeat: number | null;
    overall: number | null;
    eeatSubScores: {
      experience: number | null;
      expertise: number | null;
      authoritativeness: number | null;
      trustworthiness: number | null;
    };
  };
  incompleteDataNote: string | null;
  issueCounts: {
    critical: number;
    high: number;
    medium: number;
    low: number;
  };
  duplicateSignals: {
    duplicateTitles: string[];
    duplicateMetaDescriptions: string[];
    nearDuplicatePages: string[];
  };
  subReports: {
    technicalSeo: string;
    aiSearchOptimization: string;
    contentQuality: string;
    websiteTrust: string;
    mobileOptimization: string;
    pagePerformance: string;
  };
  recommendedFixes: string[];
  finalImprovementStrategy: string[];
  finalAssessment: {
    workingWell: string[];
    problemsDetected: string[];
    immediateAttention: string[];
    improveFirst: string;
    searchReadinessNextSteps: string[];
  };
  eeatDisclaimer: string;
  cwvDisclaimer: string;
}

export interface ReportRecord {
  id: number;
  userId: number;
  websiteId: number;
  auditId: number;
  auditResultId: number | null;
  title: string;
  reportType: 'site_audit' | 'url_report';
  pageUrl: string | null;
  seoScore: number;
  aeoScore: number;
  aioScore: number;
  geoScore: number;
  eeatScore: number;
  overallScore: number;
  reportData: Record<string, unknown> & {
    overallReport?: OverallReportPayload;
    summary?: string;
    detectedProblems?: string[];
    recommendedFixes?: string[];
    moduleDetails?: AuditModuleBreakdown;
  };
  createdAt: string;
}

export interface NotificationRecord {
  id: number;
  userId: number;
  websiteId: number | null;
  type: string;
  title: string;
  message: string;
  isRead: boolean;
  createdAt: string;
}

export interface ScanProgressState {
  jobId: string;
  auditId: number;
  status: 'running' | 'completed' | 'failed';
  stage: string;
  percent: number;
  pagesCrawled: number;
  crawlLimit: number;
  currentUrl: string | null;
  discoveredUrls: string[];
  error: string | null;
  result?: {
    audit: SeoAuditRecord;
    website: WebsiteRecord;
    results: AuditResultRecord[];
    overallReportId: number | null;
    aiError: string | null;
  };
}

export interface DashboardData {
  totalWebsites: number;
  totalUrlsAnalyzed: number;
  scores: {
    seo: number;
    aeo: number;
    aio: number;
    geo: number;
    eeat: number;
    overall: number;
  };
  issueDistribution: {
    critical: number;
    high: number;
    medium: number;
    low: number;
  };
  urlComparison: Array<{
    id: number;
    label: string;
    pageUrl: string;
    loadTimeMs: number;
    seo: number;
    aeo: number;
    aio: number;
    geo: number;
    eeat: number;
    overall: number;
  }>;
  websites: WebsiteRecord[];
  recentAudits: SeoAuditRecord[];
  openIssues: SeoIssueRecord[];
  recommendations: AiRecommendationRecord[];
  latestOverallReportId?: number | null;
  latestOverallReport?: OverallReportPayload | null;
  latestModuleDetails?: AuditModuleBreakdown | null;
  scoreHistory: Array<{
    auditId: number;
    date: string;
    seo: number;
    aeo: number;
    aio: number;
    geo: number;
    eeat: number;
    overall: number;
  }>;
}

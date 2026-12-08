import { relations } from 'drizzle-orm';
import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

export interface BrokenLinkItem {
  url: string;
  statusCode: number | null;
  reason: string;
}

export interface ModuleCheckItem {
  name: string;
  passed: boolean;
  value: string;
  impact: 'critical' | 'high' | 'medium' | 'low';
}

export interface ModuleAnalysisDetail {
  score: number | null;
  available: boolean;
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

export const users = pgTable(
  'users',
  {
    id: serial('id').primaryKey(),
    uid: text('uid').notNull().unique(),
    email: text('email').notNull().unique(),
    passwordHash: text('password_hash'),
    authProvider: text('auth_provider').notNull().default('email'),
    displayName: text('display_name'),
    photoUrl: text('photo_url'),
    emailVerified: boolean('email_verified').notNull().default(false),
    verificationTokenHash: text('verification_token_hash'),
    verificationExpiresAt: timestamp('verification_expires_at'),
    resetTokenHash: text('reset_token_hash'),
    resetExpiresAt: timestamp('reset_expires_at'),
    role: text('role').notNull().default('user'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('users_email_idx').on(table.email)]
);

export const userProfiles = pgTable('user_profiles', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  companyName: text('company_name'),
  jobTitle: text('job_title'),
  defaultCrawlLimit: integer('default_crawl_limit').notNull().default(10),
  themePreference: text('theme_preference').notNull().default('dark'),
  emailNotifications: boolean('email_notifications').notNull().default(true),
  weeklyDigest: boolean('weekly_digest').notNull().default(false),
  bridgeToken: text('bridge_token'),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const subscriptionPlans = pgTable('subscription_plans', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  planTier: text('plan_tier').notNull().default('pro'),
  monthlyScanLimit: integer('monthly_scan_limit').notNull().default(100),
  maxPagesPerScan: integer('max_pages_per_scan').notNull().default(25),
  scansUsedThisMonth: integer('scans_used_this_month').notNull().default(0),
  status: text('status').notNull().default('active'),
  renewsAt: timestamp('renews_at').defaultNow().notNull(),
});

export const websites = pgTable(
  'websites',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    name: text('name').notNull(),
    url: text('url').notNull(),
    domain: text('domain').notNull(),
    targetKeywords: jsonb('target_keywords').$type<string[]>().notNull().default([]),
    lastAuditId: integer('last_audit_id'),
    lastSeoScore: integer('last_seo_score').notNull().default(0),
    lastAeoScore: integer('last_aeo_score').notNull().default(0),
    lastAioScore: integer('last_aio_score').notNull().default(0),
    lastGeoScore: integer('last_geo_score').notNull().default(0),
    lastEeatScore: integer('last_eeat_score').notNull().default(0),
    lastOverallScore: integer('last_overall_score').notNull().default(0),
    totalPagesFound: integer('total_pages_found').notNull().default(0),
    sitemapFound: boolean('sitemap_found').notNull().default(false),
    robotsTxtFound: boolean('robots_txt_found').notNull().default(false),
    lastScannedAt: timestamp('last_scanned_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('websites_user_idx').on(table.userId),
    index('websites_domain_idx').on(table.domain),
  ]
);

export const websiteUrls = pgTable(
  'website_urls',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    websiteId: integer('website_id')
      .references(() => websites.id, { onDelete: 'cascade' })
      .notNull(),
    url: text('url').notNull(),
    path: text('path').notNull(),
    statusCode: integer('status_code'),
    title: text('title'),
    metaDescription: text('meta_description'),
    canonicalUrl: text('canonical_url'),
    wordCount: integer('word_count').notNull().default(0),
    loadTimeMs: integer('load_time_ms').notNull().default(0),
    lastAnalyzedAt: timestamp('last_analyzed_at').defaultNow().notNull(),
  },
  (table) => [
    index('website_urls_website_idx').on(table.websiteId),
    index('website_urls_user_idx').on(table.userId),
  ]
);

export const seoAudits = pgTable(
  'seo_audits',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    websiteId: integer('website_id')
      .references(() => websites.id, { onDelete: 'cascade' })
      .notNull(),
    status: text('status').notNull().default('running'),
    pagesCrawled: integer('pages_crawled').notNull().default(0),
    crawlLimit: integer('crawl_limit').notNull().default(10),
    sitemapUrl: text('sitemap_url'),
    sitemapPagesCount: integer('sitemap_pages_count').notNull().default(0),
    robotsTxtContent: text('robots_txt_content'),
    robotsAllowsCrawl: boolean('robots_allows_crawl').notNull().default(true),
    seoScore: integer('seo_score').notNull().default(0),
    aeoScore: integer('aeo_score').notNull().default(0),
    aioScore: integer('aio_score').notNull().default(0),
    geoScore: integer('geo_score').notNull().default(0),
    eeatScore: integer('eeat_score').notNull().default(0),
    overallScore: integer('overall_score').notNull().default(0),
    summary: text('summary'),
    errorMessage: text('error_message'),
    startedAt: timestamp('started_at').defaultNow().notNull(),
    completedAt: timestamp('completed_at'),
  },
  (table) => [
    index('seo_audits_user_idx').on(table.userId),
    index('seo_audits_website_idx').on(table.websiteId),
  ]
);

export const auditResults = pgTable(
  'audit_results',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    auditId: integer('audit_id')
      .references(() => seoAudits.id, { onDelete: 'cascade' })
      .notNull(),
    websiteId: integer('website_id')
      .references(() => websites.id, { onDelete: 'cascade' })
      .notNull(),
    websiteUrlId: integer('website_url_id')
      .references(() => websiteUrls.id, { onDelete: 'cascade' })
      .notNull(),
    pageUrl: text('page_url').notNull(),
    statusCode: integer('status_code').notNull().default(200),
    loadTimeMs: integer('load_time_ms').notNull().default(0),
    wordCount: integer('word_count').notNull().default(0),
    title: text('title'),
    titleLength: integer('title_length').notNull().default(0),
    metaDescription: text('meta_description'),
    metaDescriptionLength: integer('meta_description_length').notNull().default(0),
    canonicalUrl: text('canonical_url'),
    h1Count: integer('h1_count').notNull().default(0),
    h2Count: integer('h2_count').notNull().default(0),
    h3Count: integer('h3_count').notNull().default(0),
    imagesTotal: integer('images_total').notNull().default(0),
    imagesMissingAlt: integer('images_missing_alt').notNull().default(0),
    internalLinksCount: integer('internal_links_count').notNull().default(0),
    externalLinksCount: integer('external_links_count').notNull().default(0),
    brokenLinksCount: integer('broken_links_count').notNull().default(0),
    brokenLinksList: jsonb('broken_links_list').$type<BrokenLinkItem[]>().notNull().default([]),
    hasViewportMeta: boolean('has_viewport_meta').notNull().default(false),
    hasStructuredData: boolean('has_structured_data').notNull().default(false),
    schemaTypes: jsonb('schema_types').$type<string[]>().notNull().default([]),
    seoScore: integer('seo_score').notNull().default(0),
    aeoScore: integer('aeo_score').notNull().default(0),
    aioScore: integer('aio_score').notNull().default(0),
    geoScore: integer('geo_score').notNull().default(0),
    eeatScore: integer('eeat_score').notNull().default(0),
    overallScore: integer('overall_score').notNull().default(0),
    moduleDetails: jsonb('module_details').$type<AuditModuleBreakdown>(),
    detectedProblems: jsonb('detected_problems').$type<string[]>().notNull().default([]),
    priorityLevel: text('priority_level').notNull().default('medium'),
    recommendedFixes: jsonb('recommended_fixes').$type<string[]>().notNull().default([]),
    analyzedAt: timestamp('analyzed_at').defaultNow().notNull(),
  },
  (table) => [
    index('audit_results_audit_idx').on(table.auditId),
    index('audit_results_website_idx').on(table.websiteId),
    index('audit_results_user_idx').on(table.userId),
  ]
);

export const seoIssues = pgTable(
  'seo_issues',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    websiteId: integer('website_id')
      .references(() => websites.id, { onDelete: 'cascade' })
      .notNull(),
    auditId: integer('audit_id')
      .references(() => seoAudits.id, { onDelete: 'cascade' })
      .notNull(),
    auditResultId: integer('audit_result_id').references(() => auditResults.id, {
      onDelete: 'cascade',
    }),
    pageUrl: text('page_url').notNull(),
    category: text('category').notNull(),
    severity: text('severity').notNull(),
    title: text('title').notNull(),
    description: text('description').notNull(),
    recommendation: text('recommendation').notNull(),
    status: text('status').notNull().default('open'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('seo_issues_user_idx').on(table.userId),
    index('seo_issues_website_idx').on(table.websiteId),
    index('seo_issues_audit_idx').on(table.auditId),
  ]
);

export const aiRecommendations = pgTable(
  'ai_recommendations',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    websiteId: integer('website_id')
      .references(() => websites.id, { onDelete: 'cascade' })
      .notNull(),
    auditId: integer('audit_id')
      .references(() => seoAudits.id, { onDelete: 'cascade' })
      .notNull(),
    module: text('module').notNull(),
    priority: text('priority').notNull(),
    title: text('title').notNull(),
    rationale: text('rationale').notNull(),
    actionSteps: jsonb('action_steps').$type<string[]>().notNull().default([]),
    suggestedTitle: text('suggested_title'),
    suggestedMetaDescription: text('suggested_meta_description'),
    applied: boolean('applied').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('ai_recommendations_user_idx').on(table.userId),
    index('ai_recommendations_website_idx').on(table.websiteId),
  ]
);

export const keywords = pgTable(
  'keywords',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    websiteId: integer('website_id')
      .references(() => websites.id, { onDelete: 'cascade' })
      .notNull(),
    auditId: integer('audit_id').references(() => seoAudits.id, { onDelete: 'set null' }),
    keyword: text('keyword').notNull(),
    sourceUrl: text('source_url'),
    occurrences: integer('occurrences').notNull().default(1),
    densityPct: text('density_pct').notNull().default('0.0%'),
    inTitle: boolean('in_title').notNull().default(false),
    inH1: boolean('in_h1').notNull().default(false),
    inMeta: boolean('in_meta').notNull().default(false),
    intent: text('intent').notNull().default('informational'),
    aiSuggestion: text('ai_suggestion'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('keywords_user_idx').on(table.userId),
    index('keywords_website_idx').on(table.websiteId),
  ]
);

export const reports = pgTable(
  'reports',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    websiteId: integer('website_id')
      .references(() => websites.id, { onDelete: 'cascade' })
      .notNull(),
    auditId: integer('audit_id')
      .references(() => seoAudits.id, { onDelete: 'cascade' })
      .notNull(),
    auditResultId: integer('audit_result_id').references(() => auditResults.id, {
      onDelete: 'set null',
    }),
    title: text('title').notNull(),
    reportType: text('report_type').notNull().default('url_report'),
    pageUrl: text('page_url'),
    seoScore: integer('seo_score').notNull().default(0),
    aeoScore: integer('aeo_score').notNull().default(0),
    aioScore: integer('aio_score').notNull().default(0),
    geoScore: integer('geo_score').notNull().default(0),
    eeatScore: integer('eeat_score').notNull().default(0),
    overallScore: integer('overall_score').notNull().default(0),
    reportData: jsonb('report_data').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('reports_user_idx').on(table.userId),
    index('reports_website_idx').on(table.websiteId),
  ]
);

export const notifications = pgTable(
  'notifications',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    websiteId: integer('website_id').references(() => websites.id, { onDelete: 'set null' }),
    type: text('type').notNull(),
    title: text('title').notNull(),
    message: text('message').notNull(),
    isRead: boolean('is_read').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('notifications_user_idx').on(table.userId)]
);

export const aiMessages = pgTable(
  'ai_messages',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    websiteId: integer('website_id').references(() => websites.id, { onDelete: 'set null' }),
    role: text('role').notNull(),
    content: text('content').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('ai_messages_user_idx').on(table.userId)]
);

export const externalCheckerConnections = pgTable(
  'external_checker_connections',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    pillar: text('pillar').notNull(), // 'seo' | 'aeo' | 'aio' | 'geo' | 'eeat'
    checkerName: text('checker_name').notNull(),
    checkerUrl: text('checker_url'),
    enabled: boolean('enabled').notNull().default(false),
    httpMethod: text('http_method').notNull().default('GET'), // 'GET' | 'POST'
    urlParamName: text('url_param_name').notNull().default('url'),
    scoreJsonPath: text('score_json_path'),
    authHeaderName: text('auth_header_name'),
    authHeaderValue: text('auth_header_value'),
    lastStatus: text('last_status').notNull().default('idle'),
    lastError: text('last_error'),
    lastScore: integer('last_score'),
    lastCheckedUrl: text('last_checked_url'),
    lastSyncedAt: timestamp('last_synced_at'),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('ext_checkers_user_idx').on(table.userId)]
);

// Relations
export const usersRelations = relations(users, ({ one, many }) => ({
  profile: one(userProfiles, { fields: [users.id], references: [userProfiles.userId] }),
  subscriptionPlan: one(subscriptionPlans, {
    fields: [users.id],
    references: [subscriptionPlans.userId],
  }),
  websites: many(websites),
  audits: many(seoAudits),
  notifications: many(notifications),
}));

export const websitesRelations = relations(websites, ({ one, many }) => ({
  owner: one(users, { fields: [websites.userId], references: [users.id] }),
  urls: many(websiteUrls),
  audits: many(seoAudits),
  issues: many(seoIssues),
  recommendations: many(aiRecommendations),
  keywords: many(keywords),
  reports: many(reports),
}));

export const seoAuditsRelations = relations(seoAudits, ({ one, many }) => ({
  website: one(websites, { fields: [seoAudits.websiteId], references: [websites.id] }),
  results: many(auditResults),
  issues: many(seoIssues),
  recommendations: many(aiRecommendations),
  reports: many(reports),
}));

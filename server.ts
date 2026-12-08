import 'dotenv/config';
import crypto from 'node:crypto';
import express, { Request, Response } from 'express';
import rateLimit, { ipKeyGenerator } from 'express-rate-limit';
import helmet from 'helmet';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { and, desc, eq, sql } from 'drizzle-orm';
import { db } from './src/db/index.ts';
import {
  aiRecommendations,
  auditResults,
  externalCheckerConnections,
  keywords,
  notifications,
  reports,
  seoAudits,
  seoIssues,
  userProfiles,
  users,
  websites,
  websiteUrls,
} from './src/db/schema.ts';
import {
  createEmailUser,
  findUserByEmail,
  findUserById,
  getUserWithProfile,
  upsertGoogleUser,
} from './src/db/users.ts';
import {
  clearSessionCookie,
  hashPassword,
  hashToken,
  parseCookie,
  SESSION_COOKIE_NAME,
  setSessionCookie,
  signSessionToken,
  verifyPassword,
  verifySessionToken,
} from './src/lib/session.ts';
import { AuthRequest, requireAuth } from './src/middleware/auth.ts';
import { computeWeightedOverallScore } from './src/lib/scoring.ts';
import { runWebsiteScan } from './src/server/crawler.ts';
import {
  CheckerPillar,
  ensureUserCheckerConnections,
  getOrCreateUserBridgeToken,
  queryConnectedExternalCheckers,
  rotateUserBridgeToken,
  sanitizeConnectionForClient,
  saveSyncedFiveWebsiteAudit,
  testSingleExternalChecker,
} from './src/server/externalCheckers.ts';
import { generateKeywordStrategy } from './src/server/gemini.ts';
import {
  buildRobotsTxt,
  buildSitemapXml,
  injectOriginIntoHtml,
  renderPublicPageHtml,
  resolveRequestOrigin,
} from './src/server/publicPages.ts';
import { validatePublicUrl } from './src/server/ssrf.ts';
import type { AuditModuleBreakdown, ScanProgressState } from './src/types/seo.ts';

interface InternalScanJob {
  userId: number;
  createdAt: number;
  state: ScanProgressState;
}

const scanJobs = new Map<string, InternalScanJob>();

function pruneOldScanJobs() {
  const cutoff = Date.now() - 30 * 60 * 1000;
  for (const [id, job] of scanJobs.entries()) {
    if (job.createdAt < cutoff) scanJobs.delete(id);
  }
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const isServerless = Boolean(
  process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME || process.env.NETLIFY
);

function resolveGoogleClientId(): string {
  const fromEnv = (process.env.GOOGLE_CLIENT_ID || process.env.VITE_GOOGLE_CLIENT_ID || '').trim();
  if (fromEnv) return fromEnv;
  try {
    const localConfigPath = path.resolve(__dirname, 'firebase-applet-config.json');
    if (fs.existsSync(localConfigPath)) {
      const parsed = JSON.parse(fs.readFileSync(localConfigPath, 'utf-8')) as {
        oAuthClientId?: string;
      };
      if (parsed?.oAuthClientId) return String(parsed.oAuthClientId).trim();
    }
  } catch {
    // Ignore missing/unreadable local OAuth fallback config
  }
  return '';
}

const GOOGLE_CLIENT_ID = resolveGoogleClientId();

const app = express();
app.set('trust proxy', 1);

app.use(
  helmet({
    contentSecurityPolicy: false,
    crossOriginOpenerPolicy: { policy: 'same-origin-allow-popups' },
    crossOriginEmbedderPolicy: false,
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
  })
);
app.use(express.json({ limit: '1mb' }));

function getRateLimitKey(req: Request): string {
  const authHeader = req.headers.authorization;
  const bearer = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
  const cookieToken = parseCookie(req, SESSION_COOKIE_NAME);
  const token = bearer || cookieToken;
  if (token) {
    const payload = verifySessionToken(token);
    if (payload?.userId) {
      return `user:${payload.userId}`;
    }
  }
  return ipKeyGenerator(req.ip || '127.0.0.1');
}

const generalLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 600,
  keyGenerator: getRateLimitKey,
  skip: (req) => {
    const p = req.path || '';
    return (
      p.startsWith('/audits/progress/') ||
      p === '/health' ||
      p === '/auth/session' ||
      p === '/auth/config' ||
      p === '/dashboard' ||
      p === '/notifications' ||
      p === '/pillars/latest'
    );
  },
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests. Please slow down.' },
});

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 40,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many authentication attempts. Please wait a few minutes.' },
});

const scanLimiter = rateLimit({
  windowMs: 5 * 60 * 1000,
  max: 60,
  keyGenerator: getRateLimitKey,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: 'Scan rate limit reached. Please wait a brief moment before starting another scan.',
  },
});

const aiLimiter = rateLimit({
  windowMs: 5 * 60 * 1000,
  max: 60,
  keyGenerator: getRateLimitKey,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'AI request rate limit reached. Please wait briefly.' },
});

app.use('/api', generalLimiter);

async function sendTransactionalEmail(params: {
  to: string;
  subject: string;
  html: string;
}): Promise<{ sent: boolean; reason?: string }> {
  const resendKey = process.env.RESEND_API_KEY;
  if (!resendKey) {
    return {
      sent: false,
      reason:
        'Outbound email delivery requires RESEND_API_KEY in Settings > Secrets.',
    };
  }
  const from = process.env.EMAIL_FROM || 'SEO AI PRO <onboarding@resend.dev>';
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${resendKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from,
      to: [params.to],
      subject: params.subject,
      html: params.html,
    }),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    return { sent: false, reason: `Email provider rejected request (${res.status}): ${text}` };
  }
  return { sent: true };
}

// Public Search Engine & Trust Pages (robots.txt, sitemap.xml, /about, /contact, /privacy, /terms)
app.get('/robots.txt', (req: Request, res: Response) => {
  const origin = resolveRequestOrigin(req);
  res
    .status(200)
    .set({
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=86400',
    })
    .send(buildRobotsTxt(origin));
});

app.get('/sitemap.xml', (req: Request, res: Response) => {
  const origin = resolveRequestOrigin(req);
  res
    .status(200)
    .set({
      'Content-Type': 'application/xml; charset=utf-8',
      'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=86400',
    })
    .send(buildSitemapXml(origin));
});

for (const slug of ['about', 'contact', 'privacy', 'terms'] as const) {
  app.get(`/${slug}`, (req: Request, res: Response) => {
    const origin = resolveRequestOrigin(req);
    res
      .status(200)
      .set({
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=86400',
      })
      .send(renderPublicPageHtml(slug, origin));
  });
}

// Public health & auth configuration
app.get('/api/health', (_req: Request, res: Response) => {
  res.json({
    status: 'ok',
    service: 'SEO AI PRO',
    dbConfigured: Boolean(
      process.env.SQL_HOST ||
        process.env.DATABASE_URL ||
        process.env.POSTGRES_URL ||
        process.env.POSTGRES_PRISMA_URL
    ),
    googleEnabled: Boolean(GOOGLE_CLIENT_ID),
    serverless: isServerless,
  });
});

app.get('/api/auth/config', (_req: Request, res: Response) => {
  res.json({
    googleEnabled: Boolean(GOOGLE_CLIENT_ID),
    googleClientId: GOOGLE_CLIENT_ID || null,
    emailDeliveryConfigured: Boolean(process.env.RESEND_API_KEY),
  });
});

// Restore session from HttpOnly cookie (used for "Remember me" reloads)
app.get('/api/auth/session', async (req: Request, res: Response) => {
  try {
    const cookieToken = parseCookie(req, SESSION_COOKIE_NAME);
    if (!cookieToken) {
      res.status(401).json({ error: 'No active session.' });
      return;
    }
    const payload = verifySessionToken(cookieToken);
    if (!payload) {
      clearSessionCookie(req, res);
      res.status(401).json({ error: 'Session expired.' });
      return;
    }
    const data = await getUserWithProfile(payload.userId);
    if (!data) {
      clearSessionCookie(req, res);
      res.status(401).json({ error: 'Account not found.' });
      return;
    }
    const freshToken = signSessionToken(
      { userId: data.user.id, email: data.user.email },
      payload.rememberMe
    );
    res.json({ token: freshToken, ...data });
  } catch (error) {
    console.error('GET /api/auth/session error:', error);
    res.status(500).json({ error: 'Failed to restore session.' });
  }
});

// Native Email & Password Registration
app.post('/api/auth/register', authLimiter, async (req: Request, res: Response) => {
  try {
    const { name, email, password, rememberMe } = req.body ?? {};
    if (typeof name !== 'string' || !name.trim()) {
      res.status(400).json({ error: 'Full name is required.' });
      return;
    }
    if (typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }
    if (typeof password !== 'string' || password.length < 6) {
      res.status(400).json({ error: 'Password must be at least 6 characters long.' });
      return;
    }

    const existing = await findUserByEmail(email);
    if (existing) {
      res.status(409).json({
        error: 'An account with this email already exists. Please sign in instead.',
      });
      return;
    }

    const passwordHash = hashPassword(password);
    const created = await createEmailUser({
      email,
      passwordHash,
      displayName: name,
    });

    // Generate email verification token if outbound email is configured
    const rawCode = String(crypto.randomInt(100000, 999999));
    await db
      .update(users)
      .set({
        verificationTokenHash: hashToken(rawCode),
        verificationExpiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      })
      .where(eq(users.id, created.id));

    let verificationEmailSent = false;
    if (process.env.RESEND_API_KEY) {
      const mail = await sendTransactionalEmail({
        to: created.email,
        subject: 'Verify your SEO AI PRO email',
        html: `<p>Welcome to <strong>SEO AI PRO</strong>.</p><p>Your email verification code is: <strong>${rawCode}</strong></p>`,
      });
      verificationEmailSent = mail.sent;
    }

    const remember = Boolean(rememberMe);
    const token = signSessionToken({ userId: created.id, email: created.email }, remember);
    setSessionCookie(req, res, token, remember);

    const sessionData = await getUserWithProfile(created.id);
    res.status(201).json({
      token,
      verificationEmailSent,
      ...sessionData,
    });
  } catch (error) {
    console.error('POST /api/auth/register error:', error);
    res.status(500).json({ error: 'Registration failed. Please try again.' });
  }
});

// Native Email & Password Login
app.post('/api/auth/login', authLimiter, async (req: Request, res: Response) => {
  try {
    const { email, password, rememberMe } = req.body ?? {};
    if (typeof email !== 'string' || !email.trim() || typeof password !== 'string' || !password) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }

    const user = await findUserByEmail(email);
    if (!user) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    if (!user.passwordHash) {
      res.status(401).json({
        error: 'This account uses Google Sign-In. Please click "Continue with Google".',
      });
      return;
    }

    const valid = verifyPassword(password, user.passwordHash);
    if (!valid) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    const remember = Boolean(rememberMe);
    const token = signSessionToken({ userId: user.id, email: user.email }, remember);
    setSessionCookie(req, res, token, remember);

    const sessionData = await getUserWithProfile(user.id);
    res.json({ token, ...sessionData });
  } catch (error) {
    console.error('POST /api/auth/login error:', error);
    res.status(500).json({ error: 'Sign in failed. Please try again.' });
  }
});

// Pure Google OAuth Verification (without Firebase)
app.post('/api/auth/google', authLimiter, async (req: Request, res: Response) => {
  try {
    const { accessToken, rememberMe } = req.body ?? {};
    if (typeof accessToken !== 'string' || !accessToken.trim()) {
      res.status(400).json({ error: 'Google access token is required.' });
      return;
    }

    if (GOOGLE_CLIENT_ID) {
      const tokenInfoRes = await fetch(
        `https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(accessToken)}`
      );
      if (!tokenInfoRes.ok) {
        res.status(401).json({ error: 'Invalid Google OAuth token.' });
        return;
      }
      const tokenInfo = (await tokenInfoRes.json()) as {
        aud?: string;
        issued_to?: string;
        audience?: string;
      };
      const aud = tokenInfo.aud || tokenInfo.audience || tokenInfo.issued_to;
      if (aud && aud !== GOOGLE_CLIENT_ID) {
        res.status(401).json({ error: 'Google OAuth token audience mismatch.' });
        return;
      }
    }

    const userInfoRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: `Bearer ${accessToken}` },
    });

    if (!userInfoRes.ok) {
      res.status(401).json({ error: 'Failed to verify Google account profile.' });
      return;
    }

    const profile = (await userInfoRes.json()) as {
      sub?: string;
      email?: string;
      email_verified?: boolean;
      name?: string;
      picture?: string;
    };

    if (!profile.sub || !profile.email) {
      res.status(400).json({ error: 'Google account did not provide a verified email address.' });
      return;
    }

    const user = await upsertGoogleUser({
      googleSub: profile.sub,
      email: profile.email,
      displayName: profile.name ?? null,
      photoUrl: profile.picture ?? null,
      emailVerified: Boolean(profile.email_verified),
    });

    const remember = rememberMe !== false;
    const token = signSessionToken({ userId: user.id, email: user.email }, remember);
    setSessionCookie(req, res, token, remember);

    const sessionData = await getUserWithProfile(user.id);
    res.json({ token, ...sessionData });
  } catch (error) {
    console.error('POST /api/auth/google error:', error);
    res.status(500).json({ error: 'Google authentication failed.' });
  }
});

app.post('/api/auth/logout', (req: Request, res: Response) => {
  clearSessionCookie(req, res);
  res.json({ loggedOut: true });
});

app.post('/api/auth/forgot-password', authLimiter, async (req: Request, res: Response) => {
  try {
    const { email } = req.body ?? {};
    if (typeof email !== 'string' || !email.trim()) {
      res.status(400).json({ error: 'Please enter your email address.' });
      return;
    }

    if (!process.env.RESEND_API_KEY) {
      res.status(503).json({
        error:
          'Password reset email delivery is not configured yet (missing RESEND_API_KEY in Settings > Secrets).',
      });
      return;
    }

    const user = await findUserByEmail(email);
    if (user) {
      const rawToken = crypto.randomBytes(24).toString('hex');
      await db
        .update(users)
        .set({
          resetTokenHash: hashToken(rawToken),
          resetExpiresAt: new Date(Date.now() + 30 * 60 * 1000),
        })
        .where(eq(users.id, user.id));

      const mail = await sendTransactionalEmail({
        to: user.email,
        subject: 'SEO AI PRO — Password Reset Token',
        html: `<p>Use this one-time reset code to set a new password in SEO AI PRO:</p><p><strong>${rawToken}</strong></p><p>This code expires in 30 minutes.</p>`,
      });
      if (!mail.sent) {
        res.status(502).json({ error: mail.reason || 'Failed to send password reset email.' });
        return;
      }
    }

    res.json({
      sent: true,
      message:
        'If an account exists for that email, a password reset code has been sent.',
    });
  } catch (error) {
    console.error('POST /api/auth/forgot-password error:', error);
    res.status(500).json({ error: 'Failed to process password reset request.' });
  }
});

app.post('/api/auth/reset-password', authLimiter, async (req: Request, res: Response) => {
  try {
    const { email, token, newPassword } = req.body ?? {};
    if (
      typeof email !== 'string' ||
      typeof token !== 'string' ||
      typeof newPassword !== 'string' ||
      newPassword.length < 6
    ) {
      res.status(400).json({
        error: 'Email, reset code, and a new password (min 6 chars) are required.',
      });
      return;
    }

    const user = await findUserByEmail(email);
    if (
      !user ||
      !user.resetTokenHash ||
      !user.resetExpiresAt ||
      user.resetExpiresAt.getTime() < Date.now()
    ) {
      res.status(400).json({ error: 'Invalid or expired reset code.' });
      return;
    }

    if (hashToken(token.trim()) !== user.resetTokenHash) {
      res.status(400).json({ error: 'Invalid or expired reset code.' });
      return;
    }

    await db
      .update(users)
      .set({
        passwordHash: hashPassword(newPassword),
        resetTokenHash: null,
        resetExpiresAt: null,
        updatedAt: new Date(),
      })
      .where(eq(users.id, user.id));

    res.json({ reset: true, message: 'Password updated. You may now sign in.' });
  } catch (error) {
    console.error('POST /api/auth/reset-password error:', error);
    res.status(500).json({ error: 'Failed to reset password.' });
  }
});

app.post('/api/auth/request-verification', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    if (!process.env.RESEND_API_KEY) {
      res.status(503).json({
        error:
          'Outbound verification email requires RESEND_API_KEY in Settings > Secrets.',
      });
      return;
    }
    const user = await findUserById(req.dbUser!.id);
    if (!user) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }

    const rawCode = String(crypto.randomInt(100000, 999999));
    await db
      .update(users)
      .set({
        verificationTokenHash: hashToken(rawCode),
        verificationExpiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      })
      .where(eq(users.id, user.id));

    const mail = await sendTransactionalEmail({
      to: user.email,
      subject: 'SEO AI PRO — Email Verification Code',
      html: `<p>Your SEO AI PRO verification code is: <strong>${rawCode}</strong></p>`,
    });

    if (!mail.sent) {
      res.status(502).json({ error: mail.reason || 'Failed to deliver verification email.' });
      return;
    }
    res.json({ sent: true });
  } catch (error) {
    console.error('POST /api/auth/request-verification error:', error);
    res.status(500).json({ error: 'Failed to send verification email.' });
  }
});

app.post('/api/auth/verify-email', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const { code } = req.body ?? {};
    if (typeof code !== 'string' || !code.trim()) {
      res.status(400).json({ error: 'Verification code is required.' });
      return;
    }

    const user = await findUserById(req.dbUser!.id);
    if (
      !user ||
      !user.verificationTokenHash ||
      !user.verificationExpiresAt ||
      user.verificationExpiresAt.getTime() < Date.now() ||
      hashToken(code.trim()) !== user.verificationTokenHash
    ) {
      res.status(400).json({ error: 'Invalid or expired verification code.' });
      return;
    }

    await db
      .update(users)
      .set({
        emailVerified: true,
        verificationTokenHash: null,
        verificationExpiresAt: null,
        updatedAt: new Date(),
      })
      .where(eq(users.id, user.id));

    const sessionData = await getUserWithProfile(user.id);
    res.json(sessionData);
  } catch (error) {
    console.error('POST /api/auth/verify-email error:', error);
    res.status(500).json({ error: 'Failed to verify email.' });
  }
});

app.post('/api/auth/change-password', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const { currentPassword, newPassword } = req.body ?? {};
    if (typeof newPassword !== 'string' || newPassword.length < 6) {
      res.status(400).json({ error: 'New password must be at least 6 characters long.' });
      return;
    }

    const user = await findUserById(req.dbUser!.id);
    if (!user) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }

    if (user.passwordHash) {
      if (typeof currentPassword !== 'string' || !verifyPassword(currentPassword, user.passwordHash)) {
        res.status(401).json({ error: 'Current password is incorrect.' });
        return;
      }
    }

    await db
      .update(users)
      .set({
        passwordHash: hashPassword(newPassword),
        updatedAt: new Date(),
      })
      .where(eq(users.id, user.id));

    res.json({ updated: true, message: 'Password updated successfully.' });
  } catch (error) {
    console.error('POST /api/auth/change-password error:', error);
    res.status(500).json({ error: 'Failed to update password.' });
  }
});

// Auth & Profile
app.get('/api/auth/me', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const data = await getUserWithProfile(req.dbUser!.id);
    if (!data) {
      res.status(404).json({ error: 'User profile not found.' });
      return;
    }
    res.json(data);
  } catch (error) {
    console.error('GET /api/auth/me error:', error);
    res.status(500).json({ error: 'Failed to load user session.' });
  }
});

app.put('/api/profile', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.dbUser!.id;
    const {
      displayName,
      companyName,
      jobTitle,
      defaultCrawlLimit,
      themePreference,
      emailNotifications,
      weeklyDigest,
    } = req.body ?? {};

    if (typeof displayName === 'string') {
      await db
        .update(users)
        .set({ displayName: displayName.trim().slice(0, 120), updatedAt: new Date() })
        .where(eq(users.id, userId));
    }

    const crawlLimitNum =
      typeof defaultCrawlLimit === 'number' && Number.isFinite(defaultCrawlLimit)
        ? Math.max(1, Math.min(20, Math.round(defaultCrawlLimit)))
        : undefined;

    const themeVal =
      themePreference === 'light' || themePreference === 'dark' ? themePreference : undefined;

    await db
      .update(userProfiles)
      .set({
        ...(typeof companyName === 'string'
          ? { companyName: companyName.trim().slice(0, 120) }
          : {}),
        ...(typeof jobTitle === 'string' ? { jobTitle: jobTitle.trim().slice(0, 120) } : {}),
        ...(crawlLimitNum !== undefined ? { defaultCrawlLimit: crawlLimitNum } : {}),
        ...(themeVal !== undefined ? { themePreference: themeVal } : {}),
        ...(typeof emailNotifications === 'boolean' ? { emailNotifications } : {}),
        ...(typeof weeklyDigest === 'boolean' ? { weeklyDigest } : {}),
        updatedAt: new Date(),
      })
      .where(eq(userProfiles.userId, userId));

    const updated = await getUserWithProfile(userId);
    res.json(updated);
  } catch (error) {
    console.error('PUT /api/profile error:', error);
    res.status(500).json({ error: 'Failed to update profile settings.' });
  }
});

// Dashboard Aggregation (100% real DB metrics)
app.get('/api/dashboard', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.dbUser!.id;
    const websiteIdFilter = req.query.websiteId ? Number(req.query.websiteId) : null;

    const userWebsites = await db
      .select()
      .from(websites)
      .where(eq(websites.userId, userId))
      .orderBy(desc(websites.lastScannedAt), desc(websites.createdAt));

    const auditsQuery = websiteIdFilter
      ? await db
          .select()
          .from(seoAudits)
          .where(and(eq(seoAudits.userId, userId), eq(seoAudits.websiteId, websiteIdFilter)))
          .orderBy(desc(seoAudits.startedAt))
          .limit(20)
      : await db
          .select()
          .from(seoAudits)
          .where(eq(seoAudits.userId, userId))
          .orderBy(desc(seoAudits.startedAt))
          .limit(20);

    const [{ count: totalUrlsCount }] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(websiteUrls)
      .where(
        websiteIdFilter
          ? and(eq(websiteUrls.userId, userId), eq(websiteUrls.websiteId, websiteIdFilter))
          : eq(websiteUrls.userId, userId)
      );

    const recentIssues = await db
      .select()
      .from(seoIssues)
      .where(
        websiteIdFilter
          ? and(
              eq(seoIssues.userId, userId),
              eq(seoIssues.websiteId, websiteIdFilter),
              eq(seoIssues.status, 'open')
            )
          : and(eq(seoIssues.userId, userId), eq(seoIssues.status, 'open'))
      )
      .orderBy(desc(seoIssues.createdAt))
      .limit(12);

    const topRecs = await db
      .select()
      .from(aiRecommendations)
      .where(
        websiteIdFilter
          ? and(
              eq(aiRecommendations.userId, userId),
              eq(aiRecommendations.websiteId, websiteIdFilter)
            )
          : eq(aiRecommendations.userId, userId)
      )
      .orderBy(desc(aiRecommendations.createdAt))
      .limit(8);

    const completedAudits = auditsQuery.filter((a) => a.status === 'completed');
    const scannedWebsites = websiteIdFilter
      ? userWebsites.filter((w) => w.id === websiteIdFilter && w.lastScannedAt !== null)
      : userWebsites.filter((w) => w.lastScannedAt !== null);

    const avgOf = (vals: number[]) =>
      vals.length ? Math.round(vals.reduce((a, b) => a + b, 0) / vals.length) : 0;

    const scores = {
      seo: avgOf(scannedWebsites.map((w) => w.lastSeoScore)),
      aeo: avgOf(scannedWebsites.map((w) => w.lastAeoScore)),
      aio: avgOf(scannedWebsites.map((w) => w.lastAioScore)),
      geo: avgOf(scannedWebsites.map((w) => w.lastGeoScore)),
      eeat: avgOf(scannedWebsites.map((w) => w.lastEeatScore)),
      overall: avgOf(scannedWebsites.map((w) => w.lastOverallScore)),
    };

    const scoreHistory = [...completedAudits]
      .reverse()
      .slice(-10)
      .map((a) => ({
        auditId: a.id,
        date: a.completedAt
          ? new Date(a.completedAt).toLocaleDateString('en-US', {
              month: 'short',
              day: 'numeric',
            })
          : '',
        seo: a.seoScore,
        aeo: a.aeoScore,
        aio: a.aioScore,
        geo: a.geoScore,
        eeat: a.eeatScore,
        overall: a.overallScore,
      }));

    const allStatusIssues = await db
      .select({ severity: seoIssues.severity })
      .from(seoIssues)
      .where(
        websiteIdFilter
          ? and(
              eq(seoIssues.userId, userId),
              eq(seoIssues.websiteId, websiteIdFilter),
              eq(seoIssues.status, 'open')
            )
          : and(eq(seoIssues.userId, userId), eq(seoIssues.status, 'open'))
      );

    const issueDistribution = {
      critical: allStatusIssues.filter((i) => i.severity === 'critical').length,
      high: allStatusIssues.filter((i) => i.severity === 'high').length,
      medium: allStatusIssues.filter((i) => i.severity === 'medium').length,
      low: allStatusIssues.filter((i) => i.severity === 'low').length,
    };

    const latestUrlRows = await db
      .select()
      .from(auditResults)
      .where(
        websiteIdFilter
          ? and(eq(auditResults.userId, userId), eq(auditResults.websiteId, websiteIdFilter))
          : eq(auditResults.userId, userId)
      )
      .orderBy(desc(auditResults.analyzedAt))
      .limit(8);

    const urlComparison = latestUrlRows.map((r) => {
      let shortLabel = r.pageUrl;
      try {
        const u = new URL(r.pageUrl);
        shortLabel = u.pathname === '/' ? `${u.hostname}/` : u.pathname;
      } catch {
        // fallback
      }
      return {
        id: r.id,
        label: shortLabel.length > 22 ? `${shortLabel.slice(0, 21)}…` : shortLabel,
        pageUrl: r.pageUrl,
        loadTimeMs: r.loadTimeMs,
        seo: r.seoScore,
        aeo: r.aeoScore,
        aio: r.aioScore,
        geo: r.geoScore,
        eeat: r.eeatScore,
        overall: r.overallScore,
      };
    });

    const latestCompletedAudit = completedAudits[0] ?? null;
    const latestSiteReportRows = latestCompletedAudit
      ? await db
          .select()
          .from(reports)
          .where(
            and(
              eq(reports.auditId, latestCompletedAudit.id),
              eq(reports.userId, userId),
              eq(reports.reportType, 'site_audit')
            )
          )
          .orderBy(desc(reports.id))
          .limit(1)
      : [];

    const latestSiteReport = latestSiteReportRows[0] ?? null;
    const latestOverallReport =
      latestSiteReport &&
      latestSiteReport.reportData &&
      typeof latestSiteReport.reportData === 'object' &&
      'overallReport' in latestSiteReport.reportData
        ? (latestSiteReport.reportData as { overallReport?: unknown }).overallReport ?? null
        : null;

    res.json({
      totalWebsites: userWebsites.length,
      totalUrlsAnalyzed: totalUrlsCount,
      scores,
      issueDistribution,
      urlComparison,
      websites: userWebsites,
      recentAudits: auditsQuery,
      openIssues: recentIssues,
      recommendations: topRecs,
      latestOverallReportId: latestSiteReport?.id ?? null,
      latestOverallReport,
      latestModuleDetails: latestUrlRows[0]?.moduleDetails ?? null,
      scoreHistory,
    });
  } catch (error) {
    console.error('GET /api/dashboard error:', error);
    res.status(500).json({ error: 'Failed to load dashboard metrics.' });
  }
});

// Websites CRUD
app.get('/api/websites', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const rows = await db
      .select()
      .from(websites)
      .where(eq(websites.userId, req.dbUser!.id))
      .orderBy(desc(websites.createdAt));
    res.json(rows);
  } catch (error) {
    console.error('GET /api/websites error:', error);
    res.status(500).json({ error: 'Failed to load websites.' });
  }
});

app.post('/api/websites', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const { url, name, targetKeywords } = req.body ?? {};
    if (typeof url !== 'string' || !url.trim()) {
      res.status(400).json({ error: 'Website URL is required.' });
      return;
    }

    const parsed = await validatePublicUrl(url);
    const domain = parsed.hostname;
    const kwArray = Array.isArray(targetKeywords)
      ? targetKeywords.map((k) => String(k).trim()).filter(Boolean).slice(0, 20)
      : [];

    const [created] = await db
      .insert(websites)
      .values({
        userId: req.dbUser!.id,
        name: typeof name === 'string' && name.trim() ? name.trim().slice(0, 120) : domain,
        url: parsed.toString(),
        domain,
        targetKeywords: kwArray,
      })
      .returning();

    res.status(201).json(created);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to register website.';
    res.status(400).json({ error: message });
  }
});

app.delete('/api/websites/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const websiteId = Number(req.params.id);
    if (!Number.isInteger(websiteId)) {
      res.status(400).json({ error: 'Invalid website ID.' });
      return;
    }

    const deleted = await db
      .delete(websites)
      .where(and(eq(websites.id, websiteId), eq(websites.userId, req.dbUser!.id)))
      .returning();

    if (!deleted.length) {
      res.status(404).json({ error: 'Website not found.' });
      return;
    }
    res.json({ deleted: true, id: websiteId });
  } catch (error) {
    console.error('DELETE /api/websites/:id error:', error);
    res.status(500).json({ error: 'Failed to delete website.' });
  }
});

// Fast Website Analyze & Audits
app.post('/api/audits/fast-analyze', requireAuth, scanLimiter, async (req: AuthRequest, res: Response) => {
  try {
    const { url, websiteId } = req.body ?? {};
    let targetUrl = typeof url === 'string' ? url.trim() : '';

    if (!targetUrl && websiteId) {
      const [site] = await db
        .select()
        .from(websites)
        .where(and(eq(websites.id, Number(websiteId)), eq(websites.userId, req.dbUser!.id)));
      if (!site) {
        res.status(404).json({ error: 'Website not found.' });
        return;
      }
      targetUrl = site.url;
    }

    if (!targetUrl) {
      res.status(400).json({ error: 'Please enter a valid website URL to analyze.' });
      return;
    }

    const result = await runWebsiteScan({
      userId: req.dbUser!.id,
      url: targetUrl,
      websiteId: websiteId ? Number(websiteId) : undefined,
      crawlLimit: 1,
      fastMode: true,
    });

    res.status(201).json(result);
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'Website analysis failed.';
    console.error('POST /api/audits/fast-analyze error:', msg);
    res.status(400).json({ error: msg });
  }
});

app.post('/api/audits/scan', requireAuth, scanLimiter, async (req: AuthRequest, res: Response) => {
  try {
    const { url, websiteId, websiteName, targetKeywords, crawlLimit, fast } = req.body ?? {};
    let targetUrl = typeof url === 'string' ? url.trim() : '';

    if (!targetUrl && websiteId) {
      const [site] = await db
        .select()
        .from(websites)
        .where(and(eq(websites.id, Number(websiteId)), eq(websites.userId, req.dbUser!.id)));
      if (!site) {
        res.status(404).json({ error: 'Website not found.' });
        return;
      }
      targetUrl = site.url;
    }

    if (!targetUrl) {
      res.status(400).json({ error: 'Please provide a valid website URL to scan.' });
      return;
    }

    const result = await runWebsiteScan({
      userId: req.dbUser!.id,
      url: targetUrl,
      websiteId: websiteId ? Number(websiteId) : undefined,
      websiteName: typeof websiteName === 'string' ? websiteName : undefined,
      targetKeywords: Array.isArray(targetKeywords)
        ? targetKeywords.map(String).filter(Boolean)
        : undefined,
      crawlLimit: typeof crawlLimit === 'number' ? crawlLimit : undefined,
      fastMode: Boolean(fast),
    });

    res.status(201).json(result);
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'Website scan failed.';
    console.error('POST /api/audits/scan error:', msg);
    res.status(400).json({ error: msg });
  }
});

// Asynchronous Website Scan with real-time progress tracking
app.post('/api/audits/start', requireAuth, scanLimiter, async (req: AuthRequest, res: Response) => {
  try {
    pruneOldScanJobs();
    const { url, websiteId, websiteName, targetKeywords, crawlLimit } = req.body ?? {};
    let targetUrl = typeof url === 'string' ? url.trim() : '';

    if (!targetUrl && websiteId) {
      const [site] = await db
        .select()
        .from(websites)
        .where(and(eq(websites.id, Number(websiteId)), eq(websites.userId, req.dbUser!.id)));
      if (!site) {
        res.status(404).json({ error: 'Website not found.' });
        return;
      }
      targetUrl = site.url;
    }

    if (!targetUrl) {
      res.status(400).json({ error: 'Please provide a valid website URL to scan.' });
      return;
    }

    await validatePublicUrl(targetUrl);

    const jobId = crypto.randomUUID();
    const initialState: ScanProgressState = {
      jobId,
      auditId: 0,
      status: 'running',
      stage: 'Initializing website analyzer...',
      percent: 2,
      pagesCrawled: 0,
      crawlLimit: typeof crawlLimit === 'number' ? Math.max(1, Math.min(20, crawlLimit)) : 8,
      currentUrl: targetUrl,
      discoveredUrls: [],
      error: null,
    };

    if (isServerless) {
      const scanOutput = await runWebsiteScan({
        userId: req.dbUser!.id,
        url: targetUrl,
        websiteId: websiteId ? Number(websiteId) : undefined,
        websiteName: typeof websiteName === 'string' ? websiteName : undefined,
        targetKeywords: Array.isArray(targetKeywords)
          ? targetKeywords.map(String).filter(Boolean)
          : undefined,
        crawlLimit: typeof crawlLimit === 'number' ? crawlLimit : undefined,
      });

      const completedState: ScanProgressState = {
        ...initialState,
        status: 'completed',
        stage: 'Complete Overall Report ready.',
        percent: 100,
        currentUrl: null,
        auditId: scanOutput.audit.id,
        pagesCrawled: scanOutput.audit.pagesCrawled,
        discoveredUrls: scanOutput.results.map((r) => r.pageUrl),
        result: {
          audit: scanOutput.audit as unknown as NonNullable<ScanProgressState['result']>['audit'],
          website: scanOutput.website as unknown as NonNullable<
            ScanProgressState['result']
          >['website'],
          results: scanOutput.results as unknown as NonNullable<
            ScanProgressState['result']
          >['results'],
          overallReportId: scanOutput.overallReportId,
          aiError: scanOutput.aiError,
        },
      };
      res.status(200).json(completedState);
      return;
    }

    const job: InternalScanJob = {
      userId: req.dbUser!.id,
      createdAt: Date.now(),
      state: initialState,
    };
    scanJobs.set(jobId, job);

    // Execute scan asynchronously while streaming progress into scanJobs
    void runWebsiteScan({
      userId: req.dbUser!.id,
      url: targetUrl,
      websiteId: websiteId ? Number(websiteId) : undefined,
      websiteName: typeof websiteName === 'string' ? websiteName : undefined,
      targetKeywords: Array.isArray(targetKeywords)
        ? targetKeywords.map(String).filter(Boolean)
        : undefined,
      crawlLimit: typeof crawlLimit === 'number' ? crawlLimit : undefined,
      onProgress: (update) => {
        job.state = {
          ...job.state,
          ...update,
        };
      },
    })
      .then((scanOutput) => {
        job.state = {
          ...job.state,
          status: 'completed',
          stage: 'Complete Overall Report ready.',
          percent: 100,
          currentUrl: null,
          auditId: scanOutput.audit.id,
          pagesCrawled: scanOutput.audit.pagesCrawled,
          result: {
            audit: scanOutput.audit as unknown as ScanProgressState['result'] extends infer T
              ? T extends { audit: infer A }
                ? A
                : never
              : never,
            website: scanOutput.website as unknown as NonNullable<ScanProgressState['result']>['website'],
            results: scanOutput.results as unknown as NonNullable<ScanProgressState['result']>['results'],
            overallReportId: scanOutput.overallReportId,
            aiError: scanOutput.aiError,
          },
        };
      })
      .catch((err) => {
        job.state = {
          ...job.state,
          status: 'failed',
          stage: 'Scan stopped',
          percent: 100,
          error: err instanceof Error ? err.message : 'Website scan failed.',
        };
      });

    res.status(202).json(initialState);
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'Unable to start website scan.';
    res.status(400).json({ error: msg });
  }
});

app.get('/api/audits/progress/:jobId', requireAuth, (req: AuthRequest, res: Response) => {
  const job = scanJobs.get(String(req.params.jobId));
  if (!job || job.userId !== req.dbUser!.id) {
    res.status(404).json({ error: 'Scan job not found.' });
    return;
  }
  res.json(job.state);
});

app.get('/api/audits', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const websiteId = req.query.websiteId ? Number(req.query.websiteId) : null;
    const rows = await db
      .select()
      .from(seoAudits)
      .where(
        websiteId
          ? and(eq(seoAudits.userId, req.dbUser!.id), eq(seoAudits.websiteId, websiteId))
          : eq(seoAudits.userId, req.dbUser!.id)
      )
      .orderBy(desc(seoAudits.startedAt))
      .limit(50);
    res.json(rows);
  } catch (error) {
    console.error('GET /api/audits error:', error);
    res.status(500).json({ error: 'Failed to load audits.' });
  }
});

app.get('/api/audits/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const auditId = Number(req.params.id);
    const [audit] = await db
      .select()
      .from(seoAudits)
      .where(and(eq(seoAudits.id, auditId), eq(seoAudits.userId, req.dbUser!.id)));

    if (!audit) {
      res.status(404).json({ error: 'Audit not found.' });
      return;
    }

    const results = await db
      .select()
      .from(auditResults)
      .where(and(eq(auditResults.auditId, auditId), eq(auditResults.userId, req.dbUser!.id)));

    const issues = await db
      .select()
      .from(seoIssues)
      .where(and(eq(seoIssues.auditId, auditId), eq(seoIssues.userId, req.dbUser!.id)));

    const recs = await db
      .select()
      .from(aiRecommendations)
      .where(
        and(eq(aiRecommendations.auditId, auditId), eq(aiRecommendations.userId, req.dbUser!.id))
      );

    res.json({ audit, results, issues, recommendations: recs });
  } catch (error) {
    console.error('GET /api/audits/:id error:', error);
    res.status(500).json({ error: 'Failed to load audit details.' });
  }
});

// URL-by-URL Analysis
app.get('/api/urls', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const websiteId = req.query.websiteId ? Number(req.query.websiteId) : null;
    const rows = await db
      .select()
      .from(auditResults)
      .where(
        websiteId
          ? and(eq(auditResults.userId, req.dbUser!.id), eq(auditResults.websiteId, websiteId))
          : eq(auditResults.userId, req.dbUser!.id)
      )
      .orderBy(desc(auditResults.analyzedAt))
      .limit(100);
    res.json(rows);
  } catch (error) {
    console.error('GET /api/urls error:', error);
    res.status(500).json({ error: 'Failed to load analyzed URLs.' });
  }
});

app.get('/api/urls/:resultId', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const resultId = Number(req.params.resultId);
    const [result] = await db
      .select()
      .from(auditResults)
      .where(and(eq(auditResults.id, resultId), eq(auditResults.userId, req.dbUser!.id)));

    if (!result) {
      res.status(404).json({ error: 'URL analysis record not found.' });
      return;
    }

    const issues = await db
      .select()
      .from(seoIssues)
      .where(and(eq(seoIssues.auditResultId, resultId), eq(seoIssues.userId, req.dbUser!.id)));

    res.json({ result, issues });
  } catch (error) {
    console.error('GET /api/urls/:resultId error:', error);
    res.status(500).json({ error: 'Failed to load URL report.' });
  }
});

// Unified 5-Pillar Sync Helper (PostgreSQL canonical scores — zero Firebase)
async function buildUnifiedPillarPayload(params: {
  userId: number;
  websiteId?: number | null;
  url?: string | null;
}) {
  let targetWebsite = null;

  if (params.url && params.url.trim()) {
    const raw = params.url.trim();
    const withProto = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
    try {
      const parsed = new URL(withProto);
      const host = parsed.hostname.toLowerCase();
      const [byDomain] = await db
        .select()
        .from(websites)
        .where(and(eq(websites.userId, params.userId), eq(websites.domain, host)))
        .orderBy(desc(websites.lastScannedAt))
        .limit(1);
      if (byDomain) targetWebsite = byDomain;
    } catch {
      // ignore invalid URL parse here
    }
  }

  if (!targetWebsite && params.websiteId) {
    const [byId] = await db
      .select()
      .from(websites)
      .where(and(eq(websites.id, params.websiteId), eq(websites.userId, params.userId)))
      .limit(1);
    if (byId) targetWebsite = byId;
  }

  if (!targetWebsite && !params.url) {
    const [latestSite] = await db
      .select()
      .from(websites)
      .where(eq(websites.userId, params.userId))
      .orderBy(desc(websites.lastScannedAt), desc(websites.createdAt))
      .limit(1);
    if (latestSite) targetWebsite = latestSite;
  }

  if (!targetWebsite) {
    return {
      website: null,
      audit: null,
      results: [],
      issues: [],
      recommendations: [],
      overallReportId: null,
      nullableScores: {
        seo: null,
        aeo: null,
        aio: null,
        geo: null,
        eeat: null,
        overall: null,
      },
    };
  }

  let latestAudit = null;
  if (targetWebsite.lastAuditId) {
    const [a] = await db
      .select()
      .from(seoAudits)
      .where(
        and(
          eq(seoAudits.id, targetWebsite.lastAuditId),
          eq(seoAudits.userId, params.userId),
          eq(seoAudits.status, 'completed')
        )
      )
      .limit(1);
    if (a) latestAudit = a;
  }

  if (!latestAudit) {
    const [a] = await db
      .select()
      .from(seoAudits)
      .where(
        and(
          eq(seoAudits.websiteId, targetWebsite.id),
          eq(seoAudits.userId, params.userId),
          eq(seoAudits.status, 'completed')
        )
      )
      .orderBy(desc(seoAudits.completedAt), desc(seoAudits.id))
      .limit(1);
    if (a) latestAudit = a;
  }

  if (!latestAudit) {
    return {
      website: targetWebsite,
      audit: null,
      results: [],
      issues: [],
      recommendations: [],
      overallReportId: null,
      nullableScores: {
        seo: null,
        aeo: null,
        aio: null,
        geo: null,
        eeat: null,
        overall: null,
      },
    };
  }

  const [auditResultRows, auditIssueRows, auditRecRows, siteReportRows] = await Promise.all([
    db
      .select()
      .from(auditResults)
      .where(and(eq(auditResults.auditId, latestAudit.id), eq(auditResults.userId, params.userId))),
    db
      .select()
      .from(seoIssues)
      .where(and(eq(seoIssues.auditId, latestAudit.id), eq(seoIssues.userId, params.userId))),
    db
      .select()
      .from(aiRecommendations)
      .where(
        and(
          eq(aiRecommendations.auditId, latestAudit.id),
          eq(aiRecommendations.userId, params.userId)
        )
      ),
    db
      .select({ id: reports.id })
      .from(reports)
      .where(
        and(
          eq(reports.auditId, latestAudit.id),
          eq(reports.userId, params.userId),
          eq(reports.reportType, 'site_audit')
        )
      )
      .orderBy(desc(reports.id))
      .limit(1),
  ]);

  const avgNullable = (vals: Array<number | null>): number | null => {
    const valid = vals.filter((v): v is number => typeof v === 'number');
    if (valid.length === 0) return null;
    return Math.round(valid.reduce((s, n) => s + n, 0) / valid.length);
  };

  const getPillarNullable = (
    row: typeof auditResultRows[number],
    key: 'seo' | 'aeo' | 'aio' | 'geo' | 'eeat'
  ): number | null => {
    const details = row.moduleDetails as AuditModuleBreakdown | null;
    if (details?.[key]?.available === false) return null;
    if (key === 'seo') return row.seoScore;
    if (key === 'aeo') return row.aeoScore;
    if (key === 'aio') return row.aioScore;
    if (key === 'geo') return row.geoScore;
    return row.eeatScore;
  };

  const nullableScores =
    auditResultRows.length > 0
      ? (() => {
          const base = {
            seo: avgNullable(auditResultRows.map((r) => getPillarNullable(r, 'seo'))),
            aeo: avgNullable(auditResultRows.map((r) => getPillarNullable(r, 'aeo'))),
            aio: avgNullable(auditResultRows.map((r) => getPillarNullable(r, 'aio'))),
            geo: avgNullable(auditResultRows.map((r) => getPillarNullable(r, 'geo'))),
            eeat: avgNullable(auditResultRows.map((r) => getPillarNullable(r, 'eeat'))),
          };
          const weighted = computeWeightedOverallScore(base);
          return { ...base, overall: weighted.overall ?? latestAudit!.overallScore };
        })()
      : {
          seo: latestAudit.seoScore,
          aeo: latestAudit.aeoScore,
          aio: latestAudit.aioScore,
          geo: latestAudit.geoScore,
          eeat: latestAudit.eeatScore,
          overall: latestAudit.overallScore,
        };

  return {
    website: targetWebsite,
    audit: latestAudit,
    results: auditResultRows,
    issues: auditIssueRows,
    recommendations: auditRecRows,
    overallReportId: siteReportRows[0]?.id ?? null,
    nullableScores,
  };
}

// Get synchronized latest 5-pillar audit for a website or URL
app.get('/api/pillars/latest', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const websiteId = req.query.websiteId ? Number(req.query.websiteId) : null;
    const urlParam = typeof req.query.url === 'string' ? req.query.url : null;
    const payload = await buildUnifiedPillarPayload({
      userId: req.dbUser!.id,
      websiteId: websiteId && Number.isFinite(websiteId) ? websiteId : null,
      url: urlParam,
    });
    res.json(payload);
  } catch (error) {
    console.error('GET /api/pillars/latest error:', error);
    res.status(500).json({ error: 'Failed to load synchronized pillar scores.' });
  }
});

// Unified URL tester for SEO, AEO, AIO, GEO, and E-E-A-T modules
// Returns existing recent canonical scores for the same URL (so all 5 modules show identical scores)
// or executes a fresh scan and persists to Cloud SQL PostgreSQL.
app.post('/api/pillars/test', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const { url, crawlLimit, forceRefresh } = req.body ?? {};
    if (typeof url !== 'string' || !url.trim()) {
      res.status(400).json({ error: 'Please enter a valid website URL.' });
      return;
    }

    const parsed = await validatePublicUrl(url.trim());
    const userId = req.dbUser!.id;

    if (!forceRefresh) {
      const existing = await buildUnifiedPillarPayload({
        userId,
        url: parsed.toString(),
      });
      if (existing.audit && existing.audit.completedAt && existing.results.length > 0) {
        const ageMs = Date.now() - new Date(existing.audit.completedAt).getTime();
        // Reuse canonical PostgreSQL scores if analyzed within 30 minutes
        if (ageMs < 30 * 60 * 1000) {
          res.json({ cached: true, aiError: null, ...existing });
          return;
        }
      }
    }

    const limit =
      typeof crawlLimit === 'number' && Number.isFinite(crawlLimit)
        ? Math.max(1, Math.min(20, Math.round(crawlLimit)))
        : 1;

    const scanResult = await runWebsiteScan({
      userId,
      url: parsed.toString(),
      crawlLimit: limit,
      fastMode: limit <= 1,
    });

    const unified = await buildUnifiedPillarPayload({
      userId,
      websiteId: scanResult.website.id,
    });

    res.status(201).json({
      cached: false,
      aiError: scanResult.aiError,
      ...unified,
    });
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'Unable to test website URL.';
    res.status(400).json({ error: msg });
  }
});

// 5-Website External Checker Connector Endpoints (Cloud SQL PostgreSQL — zero Firebase)
const VALID_PILLARS = new Set<CheckerPillar>(['seo', 'aeo', 'aio', 'geo', 'eeat']);

app.get('/api/external-checkers', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.dbUser!.id;
    const [rows, bridgeToken] = await Promise.all([
      ensureUserCheckerConnections(userId),
      getOrCreateUserBridgeToken(userId),
    ]);
    res.json({
      connections: rows.map(sanitizeConnectionForClient),
      bridgeToken,
    });
  } catch (error) {
    console.error('GET /api/external-checkers error:', error);
    res.status(500).json({ error: 'Failed to load external checker connections.' });
  }
});

app.put('/api/external-checkers/:pillar', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const pillar = String(req.params.pillar).toLowerCase() as CheckerPillar;
    if (!VALID_PILLARS.has(pillar)) {
      res.status(400).json({ error: 'Invalid pillar name.' });
      return;
    }

    const userId = req.dbUser!.id;
    await ensureUserCheckerConnections(userId);

    const {
      checkerName,
      checkerUrl,
      enabled,
      httpMethod,
      urlParamName,
      scoreJsonPath,
      authHeaderName,
      authHeaderValue,
      clearAuthHeader,
    } = req.body ?? {};

    let cleanCheckerUrl: string | null = null;
    if (typeof checkerUrl === 'string' && checkerUrl.trim()) {
      const testSample = checkerUrl.trim().replace(/\{url\}/g, 'https://example.com');
      await validatePublicUrl(testSample);
      cleanCheckerUrl = checkerUrl.trim();
    }

    const updatePayload: Record<string, unknown> = {
      ...(typeof checkerName === 'string' && checkerName.trim()
        ? { checkerName: checkerName.trim().slice(0, 100) }
        : {}),
      checkerUrl: cleanCheckerUrl,
      enabled: Boolean(enabled && cleanCheckerUrl),
      httpMethod:
        typeof httpMethod === 'string' && httpMethod.toUpperCase() === 'POST' ? 'POST' : 'GET',
      urlParamName:
        typeof urlParamName === 'string' && urlParamName.trim()
          ? urlParamName.trim().slice(0, 40)
          : 'url',
      scoreJsonPath:
        typeof scoreJsonPath === 'string' && scoreJsonPath.trim()
          ? scoreJsonPath.trim().slice(0, 120)
          : null,
      authHeaderName:
        typeof authHeaderName === 'string' && authHeaderName.trim()
          ? authHeaderName.trim().slice(0, 80)
          : null,
      updatedAt: new Date(),
    };

    if (clearAuthHeader) {
      updatePayload.authHeaderValue = null;
    } else if (typeof authHeaderValue === 'string' && authHeaderValue.trim()) {
      updatePayload.authHeaderValue = authHeaderValue.trim();
    }

    const [updated] = await db
      .update(externalCheckerConnections)
      .set(updatePayload)
      .where(
        and(
          eq(externalCheckerConnections.userId, userId),
          eq(externalCheckerConnections.pillar, pillar)
        )
      )
      .returning();

    res.json(sanitizeConnectionForClient(updated));
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'Failed to update checker connection.';
    res.status(400).json({ error: msg });
  }
});

app.post('/api/external-checkers/:pillar/test', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const pillar = String(req.params.pillar).toLowerCase() as CheckerPillar;
    if (!VALID_PILLARS.has(pillar)) {
      res.status(400).json({ error: 'Invalid pillar name.' });
      return;
    }
    const { targetUrl } = req.body ?? {};
    const testTarget =
      typeof targetUrl === 'string' && targetUrl.trim() ? targetUrl.trim() : 'https://example.com';

    const rows = await ensureUserCheckerConnections(req.dbUser!.id);
    const conn = rows.find((r) => r.pillar === pillar);
    if (!conn) {
      res.status(404).json({ error: 'Connection record not found.' });
      return;
    }

    const outcome = await testSingleExternalChecker(conn, testTarget);
    await db
      .update(externalCheckerConnections)
      .set({
        lastStatus: outcome.ok ? 'connected' : 'error',
        lastError: outcome.error,
        lastScore: outcome.score,
        lastCheckedUrl: testTarget,
        lastSyncedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(externalCheckerConnections.id, conn.id));

    res.json(outcome);
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'Connection test failed.';
    res.status(400).json({ error: msg });
  }
});

app.post('/api/external-checkers/sync-run', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const { url, fillMissingWithBuiltIn = true } = req.body ?? {};
    if (typeof url !== 'string' || !url.trim()) {
      res.status(400).json({ error: 'Please enter a website URL to test across the 5 checkers.' });
      return;
    }

    const userId = req.dbUser!.id;
    const parsed = await validatePublicUrl(url.trim());
    const normalized = parsed.toString();

    if (fillMissingWithBuiltIn) {
      const scanResult = await runWebsiteScan({
        userId,
        url: normalized,
        crawlLimit: 3,
      });
      const unified = await buildUnifiedPillarPayload({
        userId,
        websiteId: scanResult.website.id,
      });
      const refreshedRows = await ensureUserCheckerConnections(userId);
      res.status(201).json({
        mode: 'hybrid_external_and_builtin',
        connections: refreshedRows.map(sanitizeConnectionForClient),
        ...unified,
      });
      return;
    }

    const externalOutcomes = await queryConnectedExternalCheckers(userId, normalized);
    const scores = {
      seo: externalOutcomes.seo?.ok ? externalOutcomes.seo.score : null,
      aeo: externalOutcomes.aeo?.ok ? externalOutcomes.aeo.score : null,
      aio: externalOutcomes.aio?.ok ? externalOutcomes.aio.score : null,
      geo: externalOutcomes.geo?.ok ? externalOutcomes.geo.score : null,
      eeat: externalOutcomes.eeat?.ok ? externalOutcomes.eeat.score : null,
    };

    const saved = await saveSyncedFiveWebsiteAudit({
      userId,
      targetUrl: normalized,
      scores,
      sources: {
        seo: externalOutcomes.seo?.checkerUrl,
        aeo: externalOutcomes.aeo?.checkerUrl,
        aio: externalOutcomes.aio?.checkerUrl,
        geo: externalOutcomes.geo?.checkerUrl,
        eeat: externalOutcomes.eeat?.checkerUrl,
      },
    });
    const refreshedRows = await ensureUserCheckerConnections(userId);
    res.status(201).json({
      mode: 'external_only',
      externalOutcomes,
      connections: refreshedRows.map(sanitizeConnectionForClient),
      ...saved,
    });
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'Failed to sync 5 checker websites.';
    res.status(400).json({ error: msg });
  }
});

app.post('/api/external-checkers/manual-sync', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const { url, scores, sources } = req.body ?? {};
    if (typeof url !== 'string' || !url.trim()) {
      res.status(400).json({ error: 'Website URL is required.' });
      return;
    }

    const cleanScore = (v: unknown): number | null => {
      if (v === null || v === undefined || v === '') return null;
      const n = Number(v);
      if (!Number.isFinite(n)) return null;
      return Math.max(0, Math.min(100, Math.round(n)));
    };

    const saved = await saveSyncedFiveWebsiteAudit({
      userId: req.dbUser!.id,
      targetUrl: url.trim(),
      scores: {
        seo: cleanScore(scores?.seo),
        aeo: cleanScore(scores?.aeo),
        aio: cleanScore(scores?.aio),
        geo: cleanScore(scores?.geo),
        eeat: cleanScore(scores?.eeat),
      },
      sources: typeof sources === 'object' && sources ? sources : undefined,
    });

    res.status(201).json(saved);
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'Failed to save synced 5-website scores.';
    res.status(400).json({ error: msg });
  }
});

app.post('/api/external-checkers/rotate-token', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const bridgeToken = await rotateUserBridgeToken(req.dbUser!.id);
    res.json({ bridgeToken });
  } catch (error) {
    console.error('POST /api/external-checkers/rotate-token error:', error);
    res.status(500).json({ error: 'Failed to rotate Bridge Token.' });
  }
});

// Public CORS-enabled Bridge Endpoints so your 5 separate checker websites can call or push scores directly (PostgreSQL — zero Firebase)
app.use('/api/bridge', (req: Request, res: Response, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Bridge-Token, Authorization');
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  next();
});

async function resolveBridgeUser(req: Request): Promise<number | null> {
  const token =
    (typeof req.headers['x-bridge-token'] === 'string' ? req.headers['x-bridge-token'] : null) ||
    (typeof req.query.token === 'string' ? req.query.token : null) ||
    (typeof req.headers.authorization === 'string' && req.headers.authorization.startsWith('Bearer ')
      ? req.headers.authorization.slice(7).trim()
      : null);

  if (!token || !token.trim()) return null;
  const [profile] = await db
    .select({ userId: userProfiles.userId })
    .from(userProfiles)
    .where(eq(userProfiles.bridgeToken, token.trim()))
    .limit(1);

  return profile?.userId ?? null;
}

app.get('/api/bridge/check/:pillar', async (req: Request, res: Response) => {
  try {
    const userId = await resolveBridgeUser(req);
    if (!userId) {
      res.status(401).json({ error: 'Missing or invalid X-Bridge-Token.' });
      return;
    }

    const pillar = String(req.params.pillar).toLowerCase() as CheckerPillar;
    if (!VALID_PILLARS.has(pillar)) {
      res.status(400).json({ error: 'Pillar must be seo, aeo, aio, geo, or eeat.' });
      return;
    }

    const urlParam = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    if (!urlParam) {
      res.status(400).json({ error: 'Query parameter ?url=https://... is required.' });
      return;
    }

    const parsed = await validatePublicUrl(urlParam);
    const existing = await buildUnifiedPillarPayload({
      userId,
      url: parsed.toString(),
    });

    if (existing.audit && existing.audit.completedAt && existing.results.length > 0) {
      const ageMs = Date.now() - new Date(existing.audit.completedAt).getTime();
      if (ageMs < 30 * 60 * 1000) {
        res.json({
          pillar,
          url: parsed.toString(),
          score: existing.nullableScores[pillar],
          overallScore: existing.nullableScores.overall,
          scores: existing.nullableScores,
          cached: true,
        });
        return;
      }
    }

    const scanResult = await runWebsiteScan({
      userId,
      url: parsed.toString(),
      crawlLimit: 3,
    });
    const unified = await buildUnifiedPillarPayload({
      userId,
      websiteId: scanResult.website.id,
    });

    res.json({
      pillar,
      url: parsed.toString(),
      score: unified.nullableScores[pillar],
      overallScore: unified.nullableScores.overall,
      scores: unified.nullableScores,
      cached: false,
    });
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'Bridge check failed.';
    res.status(400).json({ error: msg });
  }
});

app.post('/api/bridge/sync', async (req: Request, res: Response) => {
  try {
    const userId = await resolveBridgeUser(req);
    if (!userId) {
      res.status(401).json({ error: 'Missing or invalid X-Bridge-Token.' });
      return;
    }

    const { url, pillar, score, scores, sourceName } = req.body ?? {};
    if (typeof url !== 'string' || !url.trim()) {
      res.status(400).json({ error: 'url is required.' });
      return;
    }

    const parsed = await validatePublicUrl(url.trim());
    const existing = await buildUnifiedPillarPayload({
      userId,
      url: parsed.toString(),
    });

    const baseScores = {
      seo: existing.nullableScores.seo,
      aeo: existing.nullableScores.aeo,
      aio: existing.nullableScores.aio,
      geo: existing.nullableScores.geo,
      eeat: existing.nullableScores.eeat,
    };

    const normalizeNum = (val: unknown): number | null => {
      if (val === null || val === undefined || val === '') return null;
      const n = Number(val);
      return Number.isFinite(n) ? Math.max(0, Math.min(100, Math.round(n))) : null;
    };

    if (typeof pillar === 'string' && VALID_PILLARS.has(pillar.toLowerCase() as CheckerPillar)) {
      const pKey = pillar.toLowerCase() as CheckerPillar;
      const pScore = normalizeNum(score);
      if (pScore === null) {
        res.status(400).json({ error: 'Valid numeric score (0-100) is required.' });
        return;
      }
      baseScores[pKey] = pScore;
    } else if (scores && typeof scores === 'object') {
      for (const pKey of ['seo', 'aeo', 'aio', 'geo', 'eeat'] as CheckerPillar[]) {
        const nextVal = normalizeNum((scores as Record<string, unknown>)[pKey]);
        if (nextVal !== null) baseScores[pKey] = nextVal;
      }
    } else {
      res.status(400).json({ error: 'Provide either { pillar, score } or { scores: { ... } }.' });
      return;
    }

    const saved = await saveSyncedFiveWebsiteAudit({
      userId,
      targetUrl: parsed.toString(),
      scores: baseScores,
      sources:
        typeof pillar === 'string' && VALID_PILLARS.has(pillar.toLowerCase() as CheckerPillar)
          ? { [pillar.toLowerCase() as CheckerPillar]: String(sourceName || 'External Bridge Push') }
          : undefined,
    });

    res.status(201).json({
      synced: true,
      url: parsed.toString(),
      scores: saved.nullableScores,
      overallScore: saved.nullableScores.overall,
      auditId: saved.audit.id,
    });
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'Bridge sync failed.';
    res.status(400).json({ error: msg });
  }
});

// Issues
app.get('/api/issues', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const websiteId = req.query.websiteId ? Number(req.query.websiteId) : null;
    const rows = await db
      .select()
      .from(seoIssues)
      .where(
        websiteId
          ? and(eq(seoIssues.userId, req.dbUser!.id), eq(seoIssues.websiteId, websiteId))
          : eq(seoIssues.userId, req.dbUser!.id)
      )
      .orderBy(desc(seoIssues.createdAt))
      .limit(200);
    res.json(rows);
  } catch (error) {
    console.error('GET /api/issues error:', error);
    res.status(500).json({ error: 'Failed to load SEO issues.' });
  }
});

app.patch('/api/issues/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const issueId = Number(req.params.id);
    const { status } = req.body ?? {};
    if (!['open', 'resolved', 'ignored'].includes(status)) {
      res.status(400).json({ error: 'Invalid status value.' });
      return;
    }

    const [updated] = await db
      .update(seoIssues)
      .set({ status })
      .where(and(eq(seoIssues.id, issueId), eq(seoIssues.userId, req.dbUser!.id)))
      .returning();

    if (!updated) {
      res.status(404).json({ error: 'Issue not found.' });
      return;
    }
    res.json(updated);
  } catch (error) {
    console.error('PATCH /api/issues/:id error:', error);
    res.status(500).json({ error: 'Failed to update issue status.' });
  }
});

// Keywords
app.get('/api/keywords', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const websiteId = req.query.websiteId ? Number(req.query.websiteId) : null;
    const rows = await db
      .select()
      .from(keywords)
      .where(
        websiteId
          ? and(eq(keywords.userId, req.dbUser!.id), eq(keywords.websiteId, websiteId))
          : eq(keywords.userId, req.dbUser!.id)
      )
      .orderBy(desc(keywords.occurrences), desc(keywords.createdAt))
      .limit(150);
    res.json(rows);
  } catch (error) {
    console.error('GET /api/keywords error:', error);
    res.status(500).json({ error: 'Failed to load keywords.' });
  }
});

app.post(
  '/api/keywords/analyze',
  requireAuth,
  aiLimiter,
  async (req: AuthRequest, res: Response) => {
    try {
      const { websiteId, seedKeywords } = req.body ?? {};
      if (!websiteId) {
        res.status(400).json({ error: 'websiteId is required.' });
        return;
      }

      const [site] = await db
        .select()
        .from(websites)
        .where(and(eq(websites.id, Number(websiteId)), eq(websites.userId, req.dbUser!.id)));

      if (!site) {
        res.status(404).json({ error: 'Website not found.' });
        return;
      }

      const existing = await db
        .select()
        .from(keywords)
        .where(and(eq(keywords.websiteId, site.id), eq(keywords.userId, req.dbUser!.id)))
        .limit(20);

      const suggestions = await generateKeywordStrategy({
        domain: site.domain,
        seedKeywords: Array.isArray(seedKeywords)
          ? seedKeywords.map(String).filter(Boolean)
          : site.targetKeywords ?? [],
        existingKeywords: existing.map((k) => k.keyword),
      });

      const inserted = await db
        .insert(keywords)
        .values(
          suggestions.map((s) => ({
            userId: req.dbUser!.id,
            websiteId: site.id,
            keyword: s.keyword,
            sourceUrl: site.url,
            occurrences: 0,
            densityPct: 'AI Opportunity',
            inTitle: false,
            inH1: false,
            inMeta: false,
            intent: s.intent,
            aiSuggestion: s.suggestion,
          }))
        )
        .returning();

      res.status(201).json(inserted);
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Failed to generate keyword insights.';
      res.status(500).json({ error: msg });
    }
  }
);

// Recommendations
app.get('/api/recommendations', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const websiteId = req.query.websiteId ? Number(req.query.websiteId) : null;
    const rows = await db
      .select()
      .from(aiRecommendations)
      .where(
        websiteId
          ? and(
              eq(aiRecommendations.userId, req.dbUser!.id),
              eq(aiRecommendations.websiteId, websiteId)
            )
          : eq(aiRecommendations.userId, req.dbUser!.id)
      )
      .orderBy(desc(aiRecommendations.createdAt))
      .limit(100);
    res.json(rows);
  } catch (error) {
    console.error('GET /api/recommendations error:', error);
    res.status(500).json({ error: 'Failed to load AI recommendations.' });
  }
});

app.patch('/api/recommendations/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const recId = Number(req.params.id);
    const { applied } = req.body ?? {};
    const [updated] = await db
      .update(aiRecommendations)
      .set({ applied: Boolean(applied) })
      .where(and(eq(aiRecommendations.id, recId), eq(aiRecommendations.userId, req.dbUser!.id)))
      .returning();

    if (!updated) {
      res.status(404).json({ error: 'Recommendation not found.' });
      return;
    }
    res.json(updated);
  } catch (error) {
    console.error('PATCH /api/recommendations/:id error:', error);
    res.status(500).json({ error: 'Failed to update recommendation.' });
  }
});

// Reports
app.get('/api/reports', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const websiteId = req.query.websiteId ? Number(req.query.websiteId) : null;
    const rows = await db
      .select()
      .from(reports)
      .where(
        websiteId
          ? and(eq(reports.userId, req.dbUser!.id), eq(reports.websiteId, websiteId))
          : eq(reports.userId, req.dbUser!.id)
      )
      .orderBy(desc(reports.createdAt))
      .limit(100);
    res.json(rows);
  } catch (error) {
    console.error('GET /api/reports error:', error);
    res.status(500).json({ error: 'Failed to load reports.' });
  }
});

app.get('/api/reports/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const reportId = Number(req.params.id);
    if (!Number.isInteger(reportId)) {
      res.status(400).json({ error: 'Invalid report ID.' });
      return;
    }
    const [row] = await db
      .select()
      .from(reports)
      .where(and(eq(reports.id, reportId), eq(reports.userId, req.dbUser!.id)));
    if (!row) {
      res.status(404).json({ error: 'Report not found.' });
      return;
    }
    res.json(row);
  } catch (error) {
    console.error('GET /api/reports/:id error:', error);
    res.status(500).json({ error: 'Failed to load report.' });
  }
});

// Notifications
app.get('/api/notifications', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const rows = await db
      .select()
      .from(notifications)
      .where(eq(notifications.userId, req.dbUser!.id))
      .orderBy(desc(notifications.createdAt))
      .limit(50);
    res.json(rows);
  } catch (error) {
    console.error('GET /api/notifications error:', error);
    res.status(500).json({ error: 'Failed to load notifications.' });
  }
});

app.patch('/api/notifications/:id/read', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const notifId = Number(req.params.id);
    const [updated] = await db
      .update(notifications)
      .set({ isRead: true })
      .where(and(eq(notifications.id, notifId), eq(notifications.userId, req.dbUser!.id)))
      .returning();

    if (!updated) {
      res.status(404).json({ error: 'Notification not found.' });
      return;
    }
    res.json(updated);
  } catch (error) {
    console.error('PATCH /api/notifications/:id/read error:', error);
    res.status(500).json({ error: 'Failed to mark notification read.' });
  }
});

app.post('/api/notifications/read-all', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    await db
      .update(notifications)
      .set({ isRead: true })
      .where(eq(notifications.userId, req.dbUser!.id));
    res.json({ success: true });
  } catch (error) {
    console.error('POST /api/notifications/read-all error:', error);
    res.status(500).json({ error: 'Failed to mark notifications read.' });
  }
});

// Vite / Static Serving
async function startServer() {
  const PORT = Number(process.env.PORT) || 3000;
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
    });

    app.get('/@vite/client', async (_req, res, next) => {
      try {
        const result = await vite.transformRequest('/@vite/client');
        if (!result) return next();
        const patched = result.code
          .replace(
            'transport.connect(createHMRHandler(handleMessage));',
            '/* HMR WebSocket disabled */'
          )
          .replace(
            'await wsTransport.connect(handlers);',
            'return; /* HMR WebSocket disabled */'
          );
        res.status(200).set({ 'Content-Type': 'application/javascript; charset=utf-8' }).end(patched);
      } catch (e) {
        next(e);
      }
    });

    app.get('/', async (req, res, next) => {
      try {
        const indexPath = path.resolve(__dirname, 'index.html');
        let template = fs.readFileSync(indexPath, 'utf-8');
        template = await vite.transformIndexHtml(req.originalUrl, template);
        template = injectOriginIntoHtml(template, resolveRequestOrigin(req));
        res.status(200).set({ 'Content-Type': 'text/html' }).end(template);
      } catch (e) {
        vite.ssrFixStacktrace(e as Error);
        next(e);
      }
    });

    app.use(vite.middlewares);

    app.get('*', async (req, res, next) => {
      if (req.path.startsWith('/api')) {
        return next();
      }
      try {
        const indexPath = path.resolve(__dirname, 'index.html');
        let template = fs.readFileSync(indexPath, 'utf-8');
        template = await vite.transformIndexHtml(req.originalUrl, template);
        template = injectOriginIntoHtml(template, resolveRequestOrigin(req));
        res.status(200).set({ 'Content-Type': 'text/html' }).end(template);
      } catch (e) {
        vite.ssrFixStacktrace(e as Error);
        next(e);
      }
    });
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir, { index: false }));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api')) {
        return next();
      }
      const distIndexPath = path.resolve(distDir, 'index.html');
      if (fs.existsSync(distIndexPath)) {
        const raw = fs.readFileSync(distIndexPath, 'utf-8');
        const html = injectOriginIntoHtml(raw, resolveRequestOrigin(req));
        res.status(200).set({ 'Content-Type': 'text/html; charset=utf-8' }).send(html);
        return;
      }
      res.sendFile(distIndexPath);
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SEO AI PRO server listening on http://0.0.0.0:${PORT}`);
  });
}

if (!isServerless) {
  startServer().catch((err) => {
    console.error('Failed to start SEO AI PRO server:', err);
    process.exit(1);
  });
}

export default app;
export { app };

import { NextFunction, Request, Response } from 'express';
import { findUserById } from '../db/users.ts';
import { parseCookie, SESSION_COOKIE_NAME, verifySessionToken } from '../lib/session.ts';

export interface DbUser {
  id: number;
  uid: string;
  email: string;
  authProvider: string;
  displayName: string | null;
  photoUrl: string | null;
  emailVerified: boolean;
  role: string;
}

export interface AuthRequest extends Request {
  dbUser?: DbUser;
  authTokenPayload?: {
    userId: number;
    email: string;
    rememberMe: boolean;
  };
}

function isSameOriginMutationAllowed(req: Request): boolean {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
    return true;
  }
  if (req.headers['x-requested-with'] === 'XMLHttpRequest') {
    return true;
  }
  const origin = req.headers.origin;
  const host = (req.headers['x-forwarded-host'] as string | undefined) || req.headers.host;
  if (origin && host) {
    try {
      const originHost = new URL(origin).host;
      return originHost === host;
    } catch {
      return false;
    }
  }
  return false;
}

export const requireAuth = async (req: AuthRequest, res: Response, next: NextFunction) => {
  let token: string | null = null;
  let usedCookie = false;

  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    token = authHeader.slice('Bearer '.length).trim();
  } else {
    token = parseCookie(req, SESSION_COOKIE_NAME);
    usedCookie = Boolean(token);
  }

  if (!token) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }

  if (usedCookie && !isSameOriginMutationAllowed(req)) {
    res.status(403).json({ error: 'Cross-site request blocked.' });
    return;
  }

  const payload = verifySessionToken(token);
  if (!payload) {
    res.status(401).json({ error: 'Invalid or expired session. Please sign in again.' });
    return;
  }

  try {
    const user = await findUserById(payload.userId);
    if (!user) {
      res.status(401).json({ error: 'Account not found. Please sign in again.' });
      return;
    }

    req.authTokenPayload = {
      userId: payload.userId,
      email: payload.email,
      rememberMe: payload.rememberMe,
    };
    req.dbUser = {
      id: user.id,
      uid: user.uid,
      email: user.email,
      authProvider: user.authProvider,
      displayName: user.displayName,
      photoUrl: user.photoUrl,
      emailVerified: user.emailVerified,
      role: user.role,
    };
    next();
  } catch (error) {
    console.error('Auth user lookup failed:', error);
    res.status(500).json({ error: 'Failed to verify session.' });
  }
};

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { apiRequest, setAuthToken } from '../lib/api';
import { SessionData } from '../types/seo';

interface AuthConfig {
  googleEnabled: boolean;
  googleClientId: string | null;
  emailDeliveryConfigured: boolean;
}

interface AuthResponse extends SessionData {
  token: string;
  verificationEmailSent?: boolean;
}

interface GoogleTokenClient {
  requestAccessToken: (overrideConfig?: { prompt?: string }) => void;
}

declare global {
  interface Window {
    google?: {
      accounts?: {
        oauth2?: {
          initTokenClient: (config: {
            client_id: string;
            scope: string;
            callback: (response: { access_token?: string; error?: string }) => void;
            error_callback?: (error: { type?: string; message?: string }) => void;
          }) => GoogleTokenClient;
        };
      };
    };
  }
}

interface AuthContextValue {
  isAuthenticated: boolean;
  sessionData: SessionData | null;
  authConfig: AuthConfig;
  loading: boolean;
  authError: string | null;
  clearError: () => void;
  signInWithGoogle: (rememberMe?: boolean) => Promise<void>;
  signInWithEmail: (email: string, password: string, rememberMe: boolean) => Promise<void>;
  registerWithEmail: (
    name: string,
    email: string,
    password: string,
    rememberMe: boolean
  ) => Promise<void>;
  sendPasswordReset: (email: string) => Promise<string>;
  completePasswordReset: (email: string, token: string, newPassword: string) => Promise<string>;
  resendVerificationEmail: () => Promise<void>;
  verifyEmailCode: (code: string) => Promise<void>;
  changePassword: (currentPassword: string, newPassword: string) => Promise<string>;
  refreshSession: () => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [sessionData, setSessionData] = useState<SessionData | null>(null);
  const [authConfig, setAuthConfig] = useState<AuthConfig>({
    googleEnabled: false,
    googleClientId: null,
    emailDeliveryConfigured: false,
  });
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function init() {
      try {
        const configRes = await fetch('/api/auth/config');
        if (configRes.ok && active) {
          const cfg = (await configRes.json()) as AuthConfig;
          setAuthConfig(cfg);
        }
      } catch {
        // ignore config fetch error
      }

      try {
        const restored = await apiRequest<AuthResponse>('/api/auth/session');
        if (active && restored?.token) {
          setAuthToken(restored.token);
          setSessionData({
            user: restored.user,
            profile: restored.profile,
            plan: restored.plan,
          });
        }
      } catch {
        setAuthToken(null);
        if (active) setSessionData(null);
      } finally {
        if (active) setLoading(false);
      }
    }

    init();
    return () => {
      active = false;
    };
  }, []);

  const clearError = useCallback(() => setAuthError(null), []);

  const signInWithEmail = useCallback(
    async (email: string, password: string, rememberMe: boolean) => {
      setAuthError(null);
      try {
        const res = await apiRequest<AuthResponse>('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({ email, password, rememberMe }),
        });
        setAuthToken(res.token);
        setSessionData({ user: res.user, profile: res.profile, plan: res.plan });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Sign in failed.';
        setAuthError(msg);
        throw new Error(msg);
      }
    },
    []
  );

  const registerWithEmail = useCallback(
    async (name: string, email: string, password: string, rememberMe: boolean) => {
      setAuthError(null);
      try {
        const res = await apiRequest<AuthResponse>('/api/auth/register', {
          method: 'POST',
          body: JSON.stringify({ name, email, password, rememberMe }),
        });
        setAuthToken(res.token);
        setSessionData({ user: res.user, profile: res.profile, plan: res.plan });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Registration failed.';
        setAuthError(msg);
        throw new Error(msg);
      }
    },
    []
  );

  const ensureGoogleGsiLoaded = useCallback(async () => {
    if (window.google?.accounts?.oauth2) {
      return window.google.accounts.oauth2;
    }

    await new Promise<void>((resolve, reject) => {
      const existingScript = document.querySelector<HTMLScriptElement>(
        'script[src^="https://accounts.google.com/gsi/client"]'
      );
      if (!existingScript) {
        const script = document.createElement('script');
        script.src = 'https://accounts.google.com/gsi/client';
        script.async = true;
        script.defer = true;
        script.onerror = () =>
          reject(new Error('Failed to load Google Sign-In script. Check your network or ad blocker.'));
        document.head.appendChild(script);
      }

      const startedAt = Date.now();
      const poll = () => {
        if (window.google?.accounts?.oauth2) {
          resolve();
          return;
        }
        if (Date.now() - startedAt > 8000) {
          reject(new Error('Google Sign-In library timed out while loading. Please try again.'));
          return;
        }
        window.setTimeout(poll, 120);
      };
      poll();
    });

    const oauth2 = window.google?.accounts?.oauth2;
    if (!oauth2) {
      throw new Error('Google Sign-In library is unavailable.');
    }
    return oauth2;
  }, []);

  const signInWithGoogle = useCallback(
    async (rememberMe = true) => {
      setAuthError(null);
      if (!authConfig.googleClientId) {
        const msg =
          'Google Sign-In is not configured on this server yet. Add GOOGLE_CLIENT_ID in Environment Variables and authorize this domain in Google Cloud Console.';
        setAuthError(msg);
        throw new Error(msg);
      }

      let oauth2;
      try {
        oauth2 = await ensureGoogleGsiLoaded();
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : 'Google Sign-In library could not be initialized.';
        setAuthError(msg);
        throw new Error(msg);
      }

      const accessToken = await new Promise<string>((resolve, reject) => {
        const client = oauth2.initTokenClient({
          client_id: authConfig.googleClientId!,
          scope: 'openid email profile',
          callback: (resp) => {
            if (resp.error || !resp.access_token) {
              reject(new Error(resp.error || 'Google sign-in was cancelled.'));
              return;
            }
            resolve(resp.access_token);
          },
          error_callback: (err) => {
            reject(new Error(err.message || 'Google sign-in popup was closed or blocked.'));
          },
        });
        client.requestAccessToken({ prompt: 'select_account' });
      });

      try {
        const res = await apiRequest<AuthResponse>('/api/auth/google', {
          method: 'POST',
          body: JSON.stringify({ accessToken, rememberMe }),
        });
        setAuthToken(res.token);
        setSessionData({ user: res.user, profile: res.profile, plan: res.plan });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Google authentication failed.';
        setAuthError(msg);
        throw new Error(msg);
      }
    },
    [authConfig.googleClientId, ensureGoogleGsiLoaded]
  );

  const sendPasswordReset = useCallback(async (email: string) => {
    setAuthError(null);
    const res = await apiRequest<{ message: string }>('/api/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ email }),
    });
    return res.message;
  }, []);

  const completePasswordReset = useCallback(
    async (email: string, token: string, newPassword: string) => {
      setAuthError(null);
      const res = await apiRequest<{ message: string }>('/api/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify({ email, token, newPassword }),
      });
      return res.message;
    },
    []
  );

  const resendVerificationEmail = useCallback(async () => {
    await apiRequest('/api/auth/request-verification', { method: 'POST' });
  }, []);

  const verifyEmailCode = useCallback(async (code: string) => {
    const updated = await apiRequest<SessionData>('/api/auth/verify-email', {
      method: 'POST',
      body: JSON.stringify({ code }),
    });
    setSessionData(updated);
  }, []);

  const changePassword = useCallback(async (currentPassword: string, newPassword: string) => {
    const res = await apiRequest<{ message: string }>('/api/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword }),
    });
    return res.message;
  }, []);

  const refreshSession = useCallback(async () => {
    const data = await apiRequest<SessionData>('/api/auth/me');
    setSessionData(data);
  }, []);

  const logout = useCallback(async () => {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore network error on logout
    }
    setAuthToken(null);
    setSessionData(null);
    setAuthError(null);
    try {
      if (window.location.pathname !== '/' || window.location.search) {
        window.history.replaceState({}, '', '/');
      }
      document.title = 'SEO AI PRO — 5-Pillar SEO, AEO, AIO, GEO & E-E-A-T Tool';
    } catch {
      // ignore history errors
    }
  }, []);

  return (
    <AuthContext.Provider
      value={{
        isAuthenticated: Boolean(sessionData),
        sessionData,
        authConfig,
        loading,
        authError,
        clearError,
        signInWithGoogle,
        signInWithEmail,
        registerWithEmail,
        sendPasswordReset,
        completePasswordReset,
        resendVerificationEmail,
        verifyEmailCode,
        changePassword,
        refreshSession,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider.');
  }
  return ctx;
}

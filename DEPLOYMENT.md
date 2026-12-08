# SEO AI PRO — Production & Vercel Deployment Guide

## 1. Environment Variables (Vercel -> Project Settings -> Environment Variables)
Configure the following variables before deploying (zero Firebase required):

- `DATABASE_URL` (recommended on Vercel, e.g. Neon, Supabase, or PostgreSQL connection URI) **OR** `SQL_HOST`, `SQL_DB_NAME`, `SQL_USER`, `SQL_PASSWORD` (and `SQL_SSL=true`).
- `SESSION_SECRET`: Long random string (e.g. `openssl rand -hex 32`) so signed HttpOnly session cookies work seamlessly across all Vercel serverless functions.
- `GEMINI_API_KEY`: Server-side Gemini API key (`@google/genai`). Never expose to client code.
- `GOOGLE_CLIENT_ID`: Google OAuth 2.0 Web Client ID for "Continue with Google".
- `APP_URL`: Your live production domain (e.g. `https://seo-ai-pro.vercel.app`).
- `RESEND_API_KEY` (optional): Resend API key for outbound verification and password reset emails.
- `EMAIL_FROM` (optional): Verified sender address when `RESEND_API_KEY` is configured.

## 2. Database Schema Setup (PostgreSQL Only)
Before first use on a brand-new PostgreSQL database, push the Drizzle schema:
```bash
npx drizzle-kit push --config=src/db/drizzle.config.ts
```

## 3. Google Sign-In Setup (Without Firebase)
- Uses Google Identity Services (`accounts.google.com/gsi/client`) directly on the frontend and verifies tokens server-side against Google's `oauth2.googleapis.com/tokeninfo` and `userinfo` APIs.
- In **Google Cloud Console -> APIs & Services -> Credentials -> OAuth 2.0 Web Client**, add your live Vercel URL (e.g. `https://your-app.vercel.app`) under **Authorized JavaScript origins**.

## 4. Vercel & Node Deployment
- Vercel automatically builds the React frontend (`npm run build` -> `dist/`) and routes `/api/*` to `/api/index.ts` (Express serverless handler configured in `vercel.json`).
- For standalone Node hosting:
```bash
npm install
npm run build
NODE_ENV=production npm start
```

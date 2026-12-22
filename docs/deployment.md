# Deployment Guide

Target stack: **MongoDB Atlas** (database), **Render** (backend), **Vercel** (frontend).

## 1. MongoDB Atlas Setup

1. Create an Atlas cluster (M0/M10+ replica set — supports multi-document transactions).
2. Create a database user with read/write access on the `prowider` database.
3. Configure Network Access allowlist for Render outbound IPs.
4. Copy the SRV connection string (`mongodb+srv://...`).
5. Run migrations and seeds once locally (or as a Render release command):
   ```bash
   MONGODB_URI="<atlas-uri>" npm run build:db
   MONGODB_URI="<atlas-uri>" npm run db:migrate
   MONGODB_URI="<atlas-uri>" ADMIN_EMAIL="evaluator@yourdomain.com" ADMIN_PASSWORD="<strong-password>" npm run db:seed
   ```

## 2. Backend Deployment (Render)

- **Root Directory**: repo root (monorepo)
- **Build Command**: `npm ci && npm run build:db && npm run build:backend`
- **Start Command**: `npm run start --workspace=@prowider/backend`
- **Health Check Path**: `/api/health`
- **Required Environment Variables**:
  - `NODE_ENV=production`
  - `HOST=0.0.0.0`
  - `PORT=5000` *(Render provides `PORT` automatically)*
  - `MONGODB_URI=<atlas-srv-uri>`
  - `JWT_SECRET=<random-64-char-hex>`
  - `WEBHOOK_SECRET=<random-64-char-hex>`
  - `CORS_ALLOWED_ORIGINS=https://<your-vercel-app>.vercel.app`
  - `COOKIE_SECURE=true`
  - `COOKIE_SAME_SITE=lax`
  - `ADMIN_EMAIL=<evaluator-email>`
  - `ADMIN_PASSWORD=<strong-password>`
  - `EVALUATION_ACCESS_ENABLED=true`
  - `EVALUATION_SESSION_TTL=8h`
  - *(Optional env-based fallback token if not generating via DB CLI)*: `EVALUATION_ACCESS_TOKEN=<random-24+-char-token>` and `EVALUATION_TOKEN_EXPIRES_AT=<ISO-8601-expiry>`

To generate a revocable DB-backed evaluation link token:
```bash
npm run build:db
npm run eval:token -- "Internship Evaluation" 30
```
Shareable URL format: `https://<your-vercel-app>.vercel.app/evaluate?token=<TOKEN>` (or `/evaluate/<TOKEN>`).

## 3. Frontend Deployment (Vercel)

- **Root Directory**: `frontend`
- **Build Command**: `npm run build`
- **Install Command**: `npm install` (from repo root if using monorepo workspace) or `cd .. && npm ci`
- **Required Environment Variables**:
  - `BACKEND_INTERNAL_URL=https://<your-render-service>.onrender.com`
  - `NEXT_PUBLIC_API_BASE_URL=` *(leave empty so `/api/*` proxies through the same origin via `next.config.ts` rewrites, keeping HTTP-only cookies and CSRF first-party)*

## 4. Production Checklist

- Confirm `GET /api/health` returns `databaseConnected: true` and `transactionsSupported: true`.
- Verify `POST /api/leads`, `POST /api/auth/login`, `/dashboard`, and `/test-tools`.
- Rotate `JWT_SECRET` and `WEBHOOK_SECRET` before sharing production access.
- Confirm `.env` files are never committed to version control.

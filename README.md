# Prowider — Lead Generation and Automatic Distribution System

A full-stack, transaction-safe lead capture and automatic Round Robin distribution platform built with **Next.js (App Router)**, **Express.js**, **TypeScript**, and **MongoDB** using **npm workspaces**.

> **Workspace note**: The project root is structured directly as the monorepo root (`frontend/`, `backend/`, `database/`, `docs/`).

## Features

- **Customer Enquiry Form (`/request-service`)**: Accessible, mobile-responsive form with frontend + backend Zod validation, E.164 mobile normalization, HTTP `409` duplicate prevention per `(normalizedMobile, serviceId)`, and clear reference ID confirmations for both `ALLOCATED` and `PENDING_ALLOCATION` outcomes.
- **Transactional Lead Allocation Engine**:
  - **Service 1**: `Provider 1` (mandatory) + 2 from `P2, P3, P4` (Round Robin)
  - **Service 2**: `Provider 5` (mandatory) + 2 from `P6, P7, P8` (Round Robin)
  - **Service 3**: `Provider 1` & `Provider 4` (mandatory) + 1 from `P2, P3, P5, P6, P7, P8` (Round Robin)
  - Multi-document MongoDB snapshot transactions with jittered retry on transient conflicts (`TransientTransactionError`, `UnknownTransactionCommitResult`, `WriteConflict`).
  - Zero partial allocations, zero negative remaining quotas, zero duplicate assignments, persisted rotation cursors across restarts.
- **Provider Dashboard (`/dashboard`)**: Protected by JWT HTTP-only cookies + CSRF double-submit tokens. Shows live KPIs, persisted Round Robin cursors, all 8 providers with quota utilization progress bars, lifetime & current-cycle counts, debounced provider/customer search, service filtering, server-side pagination, pending allocation recovery, failed notification recovery, and 4-second TanStack Query polling (paused when tab is hidden).
- **Subscription & Webhook Security**: HMAC-SHA256 verification over `${timestamp}.${rawBody}` using `crypto.timingSafeEqual`, ±5 minute replay protection, unique `eventId` idempotency, and protection against different event IDs re-resetting an already completed payment.
- **Transactional Notification Outbox**: Created inside the same transaction as lead assignments. Delivered outside allocation transactions with atomic `findOneAndUpdate` worker leases, abandoned job recovery, exponential backoff, and simulated/HTTP email adapters.
- **Evaluator Test Tools (`/test-tools`)**: Real API-driven testing panel with concurrent 1/10/20 lead generation (`Promise.allSettled`), duplicate testing, signed payment success/failure/duplicate/invalid-signature tests, notification failure simulation, and live execution metrics.

## Tech Stack

- **Frontend**: Next.js 15 (App Router), TypeScript, Tailwind CSS v4, TanStack Query v5, React Hook Form, Zod, Lucide React
- **Backend**: Node.js 20+, Express 4, TypeScript, Mongoose 8, JWT, bcryptjs, Helmet, express-rate-limit, structured JSON logging
- **Database**: MongoDB Atlas (replica set / transaction-capable), npm workspace package `@prowider/database`
- **Testing**: Vitest + Supertest against an isolated local MongoDB replica set

## Folder Structure

```text
├── frontend/          # Next.js App Router UI (/request-service, /dashboard, /test-tools, /login)
├── backend/           # Express REST API, services, controllers, middleware, jobs, Vitest suite
├── database/          # Shared @prowider/database package (models, indexes, migrations, seeds)
├── docs/              # Architecture, database design, API docs, deployment guide
├── .gitignore
├── package.json       # npm workspaces root
└── README.md
```

## Quick Start (Local Development)

### Prerequisites

- Node.js `>= 20` and npm `>= 10`
- A **transaction-capable** MongoDB deployment (MongoDB Atlas M0+ or a local replica set `mongod --replSet rs0`)

### 1. Install & Build Shared Database Package

```bash
npm install
npm run build:db
```

### 2. Configure Environment Files

Copy the `.env.example` templates and set real values:

- `backend/.env` (from `backend/.env.example`)
- `frontend/.env.local` (from `frontend/.env.example`)

Key backend variables:
- `MONGODB_URI`: replica set / Atlas URI
- `JWT_SECRET`: random string (`>= 16` chars; use 64 hex chars in production)
- `WEBHOOK_SECRET`: random string (`>= 16` chars)
- `ADMIN_EMAIL` & `ADMIN_PASSWORD`: evaluator account seeded idempotently on startup

### 3. Run Migrations & Seed

```bash
npm run db:migrate
npm run db:seed
```

### 4. Start Backend & Frontend

In terminal 1:
```bash
npm run dev:backend
```

In terminal 2:
```bash
npm run dev:frontend
```

- Customer Enquiry Page: `http://localhost:3000/request-service`
- Evaluator Login: `http://localhost:3000/login`
- Provider Dashboard: `http://localhost:3000/dashboard`
- Testing Panel: `http://localhost:3000/test-tools`

## Verification & Testing

```bash
npm run test        # Runs all 24 Vitest + Supertest scenarios on an isolated MongoDB replica set
npm run typecheck   # TypeScript checks across database, backend, and frontend
npm run lint        # Workspace lint/type checks
npm run build       # Production build for all three workspace packages
```

## Design Assumptions & Known Limitations

1. **Monthly Quota Cycle**: Quota resets follow the provider's **subscription billing cycle** (1 UTC month from verified payment), while historical `leadassignments` remain intact for lifetime lead counts.
2. **Payment Gateway**: Payments are simulated via backend-initiated pending records and HMAC-SHA256 signed webhooks; no real payment processor keys are required.
3. **Email Delivery**: Defaults to the deterministic `simulated` adapter; set `NOTIFICATION_PROVIDER=http_email` with `EMAIL_API_URL`, `EMAIL_API_KEY`, and `EMAIL_FROM` for real HTTP email delivery.
4. **Evaluator Credentials**: Credentials are never hardcoded in source or frontend code; configure `ADMIN_EMAIL` and `ADMIN_PASSWORD` in environment variables before seeding/starting.
5. **Single-Region Background Worker**: The outbox worker runs inside the Node process using atomic MongoDB leases (`lockedAt`/`lockedBy`), making multi-instance deployments safe without Redis.

## Documentation

- [Architecture](docs/architecture.md)
- [Database Design](docs/database-design.md)
- [API Documentation](docs/api-documentation.md)
- [Deployment Guide](docs/deployment.md)

# Prowider System Architecture

## High-Level Overview

```mermaid
flowchart LR
  Customer["Customer (/request-service)"] --> Next["Next.js App Router (Vercel)"]
  Evaluator["Evaluator/Admin (/dashboard, /test-tools)"] --> Next
  Next -->|"Same-origin /api rewrite"| Express["Express.js REST API (Render)"]
  Gateway["Payment Webhook Sender"] -->|"HMAC-SHA256 raw body"| Express
  Express --> DatabasePkg["@prowider/database"]
  DatabasePkg --> Mongo[("MongoDB Atlas Replica Set")]
  Worker["In-Process Outbox Worker"] --> DatabasePkg
  Worker --> Email["Simulated / HTTP Email Adapter"]
```

## Workspace Responsibility Boundaries

- **`database/` (`@prowider/database`)**: Single source of truth for MongoDB connection pooling, `withTransaction` retry helpers, Mongoose models, unique/compound indexes, versioned migrations, and idempotent seed scripts.
- **`backend/` (`@prowider/backend`)**: Stateless Express REST API enforcing authentication, CSRF double-submit verification, Helmet headers, strict CORS, rate limiting, operator sanitization, Zod validation, and all business logic inside dedicated service modules.
- **`frontend/` (`@prowider/frontend`)**: Next.js 15 App Router UI with TanStack Query polling (`refetchIntervalInBackground: false`), React Hook Form + Zod validation, accessible responsive layouts from 320px upward, and a same-origin `/api` rewrite proxy.

## Key Engineering Guarantees

1. **Multi-Document Transactions**: Allocation and payment webhook processing execute inside MongoDB snapshot transactions with `w: "majority"` write concern and jittered retries for `TransientTransactionError` / `UnknownTransactionCommitResult`.
2. **Horizontal Scalability**: Zero process-local locks are used for correctness. Concurrency relies exclusively on MongoDB unique indexes, conditional updates (`remainingQuota: { $gte: 1 }`), transactional `AllocationState` version increments, and atomic `findOneAndUpdate` outbox leases.
3. **Stateless Polling → SSE/WebSocket Ready**: Dashboard queries are isolated in `frontend/src/services/api.ts` and keyed cleanly in TanStack Query so a future SSE/WebSocket transport can replace polling by invalidating the exact same query keys.

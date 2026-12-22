# REST API Documentation

All responses follow a consistent envelope:

```json
{
  "success": true,
  "message": "Human readable summary",
  "data": {}
}
```

Error responses include a structured error code:

```json
{
  "success": false,
  "message": "Human readable error",
  "error": {
    "code": "DUPLICATE_ENQUIRY",
    "details": []
  }
}
```

## Public Endpoints

- `GET /api/health` — Database & transaction support health check (`200` / `503`).
- `GET /api/services` — Lists active services.
- `POST /api/leads` — Rate-limited customer enquiry creation + automatic allocation (`201`, `400`, `409` duplicate, `429`).

## Authentication

- `POST /api/auth/login` — Rate-limited login; sets HTTP-only JWT cookie (`prowider_session`) and CSRF cookie (`prowider_csrf`).
- `POST /api/auth/evaluator-session` — Rate-limited exchange of an expiring/revocable evaluation access token for a restricted HTTP-only `EVALUATOR` demo session cookie.
- `POST /api/auth/logout` — Clears session & CSRF cookies (requires auth + `X-CSRF-Token`).
- `GET /api/auth/me` — Returns current authenticated user + CSRF token (validates active revocation status for evaluator tokens).

## Admin-Only Evaluation Token Management (`ADMIN` Role)

- `GET /api/admin/evaluation-tokens` — Lists hashed token metadata (expiry, usage count, revocation status).
- `POST /api/admin/evaluation-tokens` *(CSRF)* — Generates a new unguessable expiring token (returned once; only SHA-256 hash is stored).
- `DELETE /api/admin/evaluation-tokens/:id` *(CSRF)* — Immediately revokes a token and invalidates active evaluator sessions linked to it.

## Dashboard (Auth Required)

- `GET /api/dashboard/summary` — Live KPIs & persisted Round Robin cursors.
- `GET /api/providers?search=&serviceId=` — All matching providers with quotas, lifetime leads, and current-period leads.
- `GET /api/providers/:id/leads?page=1&limit=5&search=&serviceId=` — Server-side paginated assigned leads for a provider.
- `GET /api/leads/pending?page=1&limit=10` — Pending leads queue with pending reasons.

## Subscriptions & Webhooks

- `POST /api/subscribe` *(Auth + CSRF)* — Creates a pending payment record and returns a unique `paymentReference`. Does **not** activate subscriptions or reset quotas.
- `POST /api/webhook/payment-success` *(HMAC-SHA256 Signed)* — Requires headers:
  - `X-Prowider-Timestamp`: Unix epoch seconds (must be within ±300s).
  - `X-Prowider-Signature`: Hex HMAC-SHA256 of `${timestamp}.${rawBody}` using `WEBHOOK_SECRET`.

## Recovery (Auth + CSRF on mutations)

- `POST /api/leads/:id/retry` — Idempotent transactional retry for a pending lead.
- `GET /api/notifications/failed?page=1&limit=10` — Lists failed outbox notifications.
- `POST /api/notifications/:id/retry` — Atomically claims and retries a failed notification.

## Testing Panel (Auth + CSRF)

- `POST /api/test/generate-leads` — Fires 1–20 concurrent lead enquiries via `Promise.allSettled`.
- `POST /api/test/payment/success` — Initiates + signs + verifies a `payment.succeeded` webhook.
- `POST /api/test/payment/failure` — Initiates + signs + verifies a `payment.failed` webhook.
- `POST /api/test/payment/duplicate` — Replays an existing signed event ID to prove idempotency.
- `POST /api/test/payment/invalid-signature` — Verifies invalid signatures are rejected (`401`).
- `POST /api/test/notifications/failure` — Allocates a lead with deterministic email delivery failure.

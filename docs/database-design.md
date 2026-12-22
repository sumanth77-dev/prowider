# Database Design

## Collections & Schemas

| Collection | Purpose | Key Indexes |
|---|---|---|
| `services` | Service 1, Service 2, Service 3 | Unique `{ code: 1 }` |
| `providers` | 8 service providers, quotas, subscription cycle | Unique `{ code: 1 }`, `{ offeredServices: 1, isActive: 1, remainingQuota: 1 }` |
| `leads` | Customer enquiries + allocation status | Unique `{ referenceId: 1 }`, **Unique `{ normalizedMobile: 1, serviceId: 1 }`**, `{ allocationStatus: 1, createdAt: 1 }` |
| `leadassignments` | Junction between lead & provider | **Unique `{ leadId: 1, providerId: 1 }`**, `{ providerId: 1, assignedAt: -1 }`, `{ providerId: 1, subscriptionPeriodStart: 1, assignedAt: -1 }` |
| `allocationstates` | Persistent Round Robin cursor per service | **Unique `{ serviceId: 1 }`** |
| `subscriptions` | Historical provider subscription cycles | **Unique `{ paymentReference: 1 }`**, `{ providerId: 1, createdAt: -1 }` |
| `payments` | Payment records created before verification | **Unique `{ paymentReference: 1 }`**, `{ providerId: 1, status: 1, createdAt: -1 }` |
| `paymentevents` | Immutable webhook event audit trail | **Unique `{ eventId: 1 }`**, `{ paymentReference: 1, createdAt: -1 }` |
| `notifications` | Transactional outbox for email delivery | **Unique `{ leadAssignmentId: 1 }`**, `{ status: 1, nextRetryAt: 1 }`, `{ status: 1, lockedAt: 1 }` |
| `adminusers` | Bcrypt-hashed evaluator/admin accounts | Unique `{ email: 1 }` |
| `migrations` | Applied versioned migration log | Unique `{ version: 1 }` |

## Billing Period Assumption

The assignment specifies a monthly quota limit of **10 leads per provider** and that a successful subscription payment resets the quota to 10. Because the specification does not dictate calendar-month vs subscription-cycle resets, Prowider models the monthly quota period as the **provider's active subscription cycle** (`currentSubscriptionPeriod.start` to `currentSubscriptionPeriod.end`, 1 UTC month from verified payment). Historical `leadassignments` are never deleted, so lifetime totals remain exact while current-period totals count assignments within `[start, end]`.

## Derived Counters Strategy

No redundant `totalLeadsReceived` counter is stored on `Provider` documents. Dashboard counts are computed directly from `leadassignments` via indexed `$group` aggregations so counts can never drift from actual assignment records.

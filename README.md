# Fena Orders Module — Full-Stack E-Commerce Showcase

A production-oriented, modular e-commerce Orders application built as a TypeScript npm workspace monorepo. It demonstrates transactional inventory locking (`SELECT ... FOR UPDATE`), currency- and VAT-aware pricing shared across backend and frontend, decoupled asynchronous workflows (delayed order expiration, retried confirmation emails, and DB reconciliation via BullMQ), end-to-end restart and failure resilience, and a five-layer automated test pyramid.

---

## System Architecture

The system separates synchronous request handling from background job execution while sharing a single source of truth for database schemas, Zod contracts, and pricing calculations.

```mermaid
flowchart LR
    Browser["Browser (Next.js App Router)"]

    subgraph Monorepo["npm Workspaces"]
        Client["packages/client\nNext.js 16 + TanStack Query + Zustand"]
        API["packages/server (API)\nNestJS HTTP :4000"]
        Worker["packages/server (Worker)\nStandalone BullMQ Consumer"]
        Shared["packages/shared (shared)\nDrizzle Schema, Zod DTOs, Pricing Engine"]
    end

    PG[("PostgreSQL 17\nTransactional State")]
    Redis[("Redis 7\nBullMQ Queues")]

    Browser <--> Client
    Client -- "REST JSON" --> API
    API <--> PG
    API -- "Enqueue delayed expiry\n& email jobs" --> Redis
    Redis -- "Process jobs\nwith backoff" --> Worker
    Worker <--> PG

    Shared -. "types, schemas, pricing" .-> Client
    Shared -. "schema, DTOs, pricing" .-> API
    Shared -. "schema, pricing" .-> Worker
```

### Monorepo Workspaces

| Workspace         | Package  | Responsibility                                                                                                                                                                                                                                |
| :---------------- | :------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/shared` | `shared` | Drizzle ORM PostgreSQL schema, seed script, Zod request/response schemas, pure integer pricing/VAT/coupon engine, and typed `ApiError` / `fetchWithError` utility (built to CJS + ESM + `.d.ts` via `tsup`).                                  |
| `packages/server` | `server` | NestJS REST API (`dist/main.js`) for products, customer lookup, and order lifecycle; standalone BullMQ worker (`dist/worker.js`) for order expiration, email retry delivery, and periodic DB reconciliation sweeps.                           |
| `packages/client` | `client` | Next.js 16.5 (App Router, Turbopack, Partial Prerendering) with Tailwind CSS v4 + DaisyUI v5. Splits server state (status-aware TanStack Query with conditional live polling) from `sessionStorage`-persisted checkout draft state (Zustand). |
| `packages/e2e`    | `e2e`    | Playwright Chromium test suite executing real browser flows against the compiled API, BullMQ worker, Next.js production server, isolated `fena_orders_test` database, and Redis DB `1`.                                                       |

### Key Architectural Patterns

- **Transactional Stock Reservation & Deadlock Prevention:** Creating an order executes inside a PostgreSQL transaction that sorts requested `productId` values deterministically and acquires row-level locks via `SELECT ... FOR UPDATE`. This guarantees concurrent checkouts cannot oversell the last unit or trigger `40P01` cross-lock deadlocks.
- **Idempotent Checkout (`Idempotency-Key`):** `POST /orders` accepts an optional `Idempotency-Key` header (up to 128 characters) backed by a nullable `UNIQUE` constraint on `orders.idempotency_key`. Sequential retries hit a pre-check, and simultaneous races recover from PostgreSQL `23505` conflicts by returning the original order snapshot without deducting stock twice.
- **Single Pricing Engine Across Tiers:** `shared/pricing` runs identically in the browser (live checkout preview) and on the server (authoritative order persistence), eliminating client/server rounding drift.
- **Decoupled Asynchronous Workers & Reconciliation:**
  - **Order Expiration (`order-expiration` queue):** Enqueued with a configurable delay (`ORDER_EXPIRATION_MS`, default 10 minutes). If the order remains unpaid (`PENDING` or `FAILED`), the worker atomically transitions it to `CANCELLED` / `EXPIRED`, restores reserved stock, and increments `abandonedOrdersCount`. Successful payment removes the pending delayed job.
  - **Confirmation Email (`order-email` queue):** Enqueued after payment commits. Uses exponential backoff retries (up to 5 attempts) and persists every attempt, error, and timestamp to `email_logs`. Transient SMTP errors or Redis enqueue outages never roll back a completed payment.
  - **DB Reconciliation Sweep (`ReconciliationService`):** Runs on worker startup and every `RECONCILE_INTERVAL_MS` (default 30s) to expire overdue `PENDING` orders and re-enqueue stuck `QUEUED` emails (`attempts = 0`) missed during temporary Redis outages.
- **Live UI Feedback Without WebSockets:** The Order Detail page (`/orders/[id]`) pairs a client-side countdown timer against `expiresAt` with conditional TanStack Query polling (`2.5s`) active only while payment is pending/failed or an email log is `QUEUED`, backing off to `5s` on transient connection errors while preserving the last loaded snapshot.

---

## Tech Stack

| Layer                     | Technologies                                                                                      |
| :------------------------ | :------------------------------------------------------------------------------------------------ |
| **Backend & Workers**     | Node.js 24, TypeScript 5, NestJS, Swagger/OpenAPI, BullMQ, ioredis                                |
| **Database & Validation** | PostgreSQL 17, Drizzle ORM, Zod                                                                   |
| **Frontend**              | Next.js 16.5 (App Router), React 19, TanStack Query, Zustand, Tailwind CSS v4, DaisyUI v5, Lucide |
| **Testing**               | Vitest, Supertest, PGlite (in-memory WASM Postgres), `pg` Pool concurrency suite, Playwright      |
| **Build & Delivery**      | npm Workspaces, `tsup`, `concurrently`, Multi-stage Docker, Caddy, GitHub Actions, GHCR, Ansible  |

---

## Local Setup

### Prerequisites

- **Node.js** 20+ (24 recommended) and **npm** 10+
- **PostgreSQL** 15+ running locally (default port `5432`)
- **Redis** 7+ running locally (default port `6379`)

### 1. Install Dependencies

```bash
npm install
npx playwright install chromium
```

### 2. Configure Environment Variables

Create a root `.env` file:

```env
DATABASE_URL="postgresql://<your-pg-user>@localhost:5432/fena_orders"
E2E_DATABASE_URL="postgresql://<your-pg-user>@localhost:5432/fena_orders_test"

REDIS_HOST="localhost"
REDIS_PORT="6379"
REDIS_DB="0"
E2E_REDIS_DB="1"

PORT="4000"
FRONTEND_URL="http://localhost:3000"
NEXT_PUBLIC_API_URL="http://localhost:4000/api"

ORDER_EXPIRATION_MS="600000"
SIMULATE_EMAIL_FAILURE_ONCE="true"

# Optional worker reconciliation overrides (defaults: 30000 ms)
RECONCILE_INTERVAL_MS="30000"
STUCK_EMAIL_AGE_MS="30000"
```

### 3. Initialize Databases & Seed Data

```bash
createdb fena_orders
createdb fena_orders_test
npm run db:setup
```

`npm run db:setup` pushes the Drizzle schema to `fena_orders` and runs the idempotent seed script.

### 4. Start All Services

```bash
npm run dev
```

This builds `shared` and `packages/server`, then runs five parallel watchers via `concurrently`:

- `shared` (`tsup --watch`)
- `tsc` (`nest build --watch`)
- `api` (`http://localhost:4000`, Swagger UI at `http://localhost:4000/api/docs`)
- `worker` (BullMQ consumer + reconciliation service)
- `client` (`http://localhost:3000`)

### Seeded Demo Data

| Customer           | Email                 | Country / Currency / VAT | Coupons                                                           |
| :----------------- | :-------------------- | :----------------------- | :---------------------------------------------------------------- |
| **Alice Thompson** | `alice@example.co.uk` | `GB` / `GBP` / `20%`     | `FURNITURE15` (15% furniture, active), `OLD10` (10% all, expired) |
| **Liam O'Connor**  | `liam@example.ie`     | `IE` / `EUR` / `23%`     | `WELCOME10` (10% all, active), `TECH20` (20% electronics, active) |

**Catalog Edge Cases Included:**

- **Standing Desk Pro** — `furniture`, 5 in stock, sold in GBP & EUR.
- **Ergonomic Mesh Chair** — `furniture`, `0` in stock, `allowSellingWhenOutOfStock: true` (backorderable).
- **27-inch 4K IPS Monitor** — `electronics`, 2 in stock, sold in GBP & EUR.
- **UK Smart Power Strip** — `electronics`, 10 in stock, **GBP only** (blocked for EUR customers).
- **Hardcover Dot Notebook** — uncategorized (`null`), `0` in stock, not backorderable.

---

## API Overview

Interactive OpenAPI documentation is served at `GET /api/docs`.

| Method & Path                     | Description                                                                                                                                                                             |
| :-------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /products`                   | List all catalog products with stock levels and minor-unit price lists.                                                                                                                 |
| `GET /customers/lookup?email=...` | Look up a customer profile, country/currency settings, order counters, and coupons.                                                                                                     |
| `POST /orders`                    | Validate customer, currency, coupon, and stock; lock rows, reserve stock, create order snapshot, and enqueue expiration job. Supports optional `Idempotency-Key` header (<= 128 chars). |
| `GET /orders`                     | List all orders newest-first with status badges and formatted totals.                                                                                                                   |
| `GET /orders/:id`                 | Fetch full order details including line-item snapshots and `emailLogs`.                                                                                                                 |
| `POST /orders/:id/pay`            | Simulate payment (`{ "outcome": "SUCCESS" \| "FAILURE" }`). Confirms order and enqueues email on success; retains reservation for retry on failure.                                     |
| `POST /orders/:id/refund`         | Fully refund a `PAID` order and atomically restore all item quantities to inventory.                                                                                                    |

---

## Business Assumptions & Domain Rules

1. **Integer Minor-Unit Arithmetic:** All monetary values are stored and calculated in minor units (pence/cents) with half-up integer rounding per discount and VAT step—never IEEE-754 floating-point currency math.
2. **VAT Calculation Order:** Discounts apply to eligible line items first; VAT (`20%` for `GB`, `23%` for `IE`) is calculated on the post-discount taxable subtotal.
3. **Currency Enforcement:** Every order is locked to the customer's `orderCurrency`. Attempting to purchase a product without a price in that currency is blocked both in the UI and on the server.
4. **Coupon Scoping:** Coupons belong to a specific customer and cannot be shared. Category-scoped coupons (e.g., `FURNITURE15`) discount only matching line items and are rejected if no matching items are in the cart or if `expired: true`.
5. **Immutable Order Snapshots:** Unit prices, product names, categories, coupon codes, VAT rates, and totals are snapshotted onto `orders` and `order_items` at creation so later catalog edits never alter historical orders.
6. **Stock Reservation & Backorders:** Stock is decremented immediately on order creation. Products with `allowSellingWhenOutOfStock: true` may go negative to track backorder depth; all other products reject orders exceeding `inStock`.
7. **Payment Retries vs. Expiration:** A `FAILURE` outcome marks `paymentStatus = FAILED` while keeping `orderStatus = PENDING` and stock reserved until `expiresAt`. Once expired, payment attempts are rejected with `409 Conflict`.
8. **Full Refunds Only:** Refunds apply to the entire `PAID` order, transition both statuses to `REFUNDED`, and return every line item's quantity back to `products.inStock`.

---

## Restart & Failure Resilience

Both backend and frontend handle container restarts, temporary Redis outages, network drops, and client reloads without corrupting inventory or creating duplicate orders.

| Layer                                                                     | Mechanism                                                                              | Behavior During Failure / Restart                                                                                                                                                                                                                                                                                                                                        |
| :------------------------------------------------------------------------ | :------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Reverse proxy (`Caddyfile`)**                                           | `lb_try_duration 10s`, `lb_try_interval 500ms`                                         | Buffers and retries upstream connections across `/api/docs*`, `/api/*`, and the frontend during brief container restarts before surfacing `502`.                                                                                                                                                                                                                         |
| **Containers (`docker-compose.prod.yml`)**                                | `restart: unless-stopped`, `stop_grace_period: 15s`                                    | Gives `api`, `worker`, and `client` time to finish in-flight requests and release BullMQ locks cleanly on `SIGTERM`.                                                                                                                                                                                                                                                     |
| **Graceful shutdown (`main.ts`, `worker.ts`, `database.module.ts`)**      | `app.enableShutdownHooks()`, `OnApplicationShutdown`, `pool.on('error')`               | Drains HTTP listeners, stops the reconciliation timer (`onModuleDestroy`), closes `pg.Pool`, and logs dropped idle Postgres connections instead of crashing.                                                                                                                                                                                                             |
| **Idempotent checkout (`POST /orders`)**                                  | `Idempotency-Key` header + nullable `UNIQUE` `orders.idempotency_key` (`<= 128` chars) | Sequential retries hit a pre-check; simultaneous races catch PostgreSQL `23505` conflicts and return the original order snapshot without double stock deduction or duplicate expiration jobs.                                                                                                                                                                            |
| **Non-blocking queue enqueue (`orders.service.ts`)**                      | `try/catch` around BullMQ `add` / `remove` calls                                       | Transient Redis outages after a PostgreSQL transaction commits never fail order creation or payment confirmation.                                                                                                                                                                                                                                                        |
| **Worker DB reconciliation (`reconciliation.service.ts`)**                | Startup + periodic sweep (`RECONCILE_INTERVAL_MS`, default `30000` ms)                 | Expires overdue `PENDING` orders via `OrderExpirationProcessor` and re-enqueues stuck `QUEUED` emails (`attempts = 0`, older than `STUCK_EMAIL_AGE_MS`, default `30000` ms) as `send-confirmation` with deterministic `jobId: email-<id>` (5 attempts, 2s exponential backoff). Uses an overlap guard (`isRunning`), batch limit (`50`), and per-record error isolation. |
| **Shared HTTP client (`shared/utils`)**                                   | `ApiError` + `10000` ms default `AbortController` timeout                              | Merges custom headers (including `Idempotency-Key`) via `Headers` alongside default JSON headers, and tags `isTransient` (`true` for timeouts, network drops, `429`, and `5xx`; `false` for other `4xx`).                                                                                                                                                                |
| **Query retries (`providers.tsx`)**                                       | Status-aware TanStack Query retry policy                                               | Retries transient errors up to 3 times with exponential backoff (`1s → 2s → 4s`, capped at `8s`) plus `refetchOnReconnect: true`; fails immediately on domain errors (`400`, `404`, `409`).                                                                                                                                                                              |
| **Order detail recovery (`order-detail.tsx`)**                            | Preserved snapshot, warning banner, polling backoff, mutation `onError` invalidation   | Keeps the last loaded order visible when background polling fails, displays a reconnect alert with a manual **Retry** button, backs off polling to `5s` on transient errors (stops on permanent `4xx`), and invalidates the order query on payment/refund errors to reconcile state committed before a timeout or `409`.                                                 |
| **Checkout draft persistence (`checkout.store.ts`, `order-summary.tsx`)** | Zustand `persist` (`sessionStorage`) + rotating `idempotencyKey`                       | Survives page reloads and Next.js restarts (using a `noopStorage` fallback in Node/SSR). Regenerates `idempotencyKey` on every cart, customer, or coupon edit and forwards it via `Idempotency-Key` on submit.                                                                                                                                                           |
| **Route error boundary (`app/error.tsx`)**                                | Scoped client error fallback                                                           | Catches unhandled render/streaming errors with **Try again** (`reset()`) and **Reload page** actions, and detects `ChunkLoadError` mismatches after new frontend deploys.                                                                                                                                                                                                |

---

## Testing Strategy

The repository uses a five-layer testing pyramid so fast feedback (and automated pre-deploy CI checks) require zero external services, while high-risk concurrency and distributed browser flows are verified against real PostgreSQL and Redis instances.

| Layer                                           | Command                                       | Suites & Coverage                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | External Infra                                   |
| :---------------------------------------------- | :-------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------- |
| **1. Unit (Shared & Client)**                   | `npm test`                                    | `pricing.spec.ts` (10), `schemas.spec.ts` (4), `utils.spec.ts` (23), `packages/client/lib/api.spec.ts` (4), `packages/client/store/checkout.store.spec.ts` (6) — currency lookup & formatting, `.5` half-up rounding ties, `100%` discount zero-VAT, eligible 1p coupon rounding (`hasEligibleItem`), uncategorized item rejection, Zod request schemas, error extraction, `ApiError.isTransient` classification (`429`/`5xx`/timeouts/network vs. `4xx`), `fetchWithError` timeouts, non-JSON fallbacks & `Headers` merging, query-key normalization, JSON `POST` payloads & `Idempotency-Key` forwarding, Zustand cart/customer draft transitions, `idempotencyKey` rotation across draft edits, and `sessionStorage` persistence/rehydration.                                                                                                                                                                                                                                                                                                                                     | None                                             |
| **2. Service, Controller & Worker Integration** | `npm test`                                    | `products.service.spec.ts` (1), `customers.service.spec.ts` (2), `orders.service.spec.ts` (22), `controllers.spec.ts` (3), `workers.spec.ts` (11) via **Vitest + PGlite** — alphabetical catalog listing, case-insensitive customer lookup, duplicate `productId` merging, 404 transaction rollback, cross-customer/expired/category coupon guards, immutable order snapshots, newest-first listing, payment state guards, `Idempotency-Key` max-length validation, trimmed sequential deduplication, nullable `UNIQUE` handling, concurrent `23505` conflict recovery (re-throwing unrelated constraints), non-blocking `expirationQueue.add`/`remove` during Redis outages, multi-item & backorderable refunds, `FAILED` order expiration (`abandonedOrdersCount`), no-op expiration on `REFUNDED`/missing orders, final email retry marking `email_logs` as `FAILED`, `ReconciliationService` sweeps (overdue `PENDING` orders, stuck 0-attempt `QUEUED` emails, per-item error isolation, overlap guard, interval teardown), and NestJS DI controller/response-schema contracts. | None                                             |
| **3. HTTP API E2E**                             | `npm run test:api` _(included in `npm test`)_ | `packages/server/test/app.e2e-spec.ts` (2) via **Vitest + Supertest + PGlite** — verifies `400` validation via `ParseUUIDPipe` and global `StandardSchemaValidationPipe`, plus the full `lookup → create → pay → refund` HTTP lifecycle.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | None                                             |
| **4. Real-Postgres Concurrency**                | `npm run test:concurrency`                    | `orders.concurrency.pg-spec.ts` (6) via **Vitest + `pg.Pool` (`max: 20`)** — proves `SELECT ... FOR UPDATE` prevents overselling under 10 concurrent checkouts, caps partial-stock bursts, prevents opposite-order deadlocks (`40P01`), deduplicates 5 simultaneous `create` calls sharing one `Idempotency-Key`, blocks double-pay/double-refund races, and serializes racing `simulatePayment` vs. `OrderExpirationProcessor` calls with consistent `email_logs` state.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | PostgreSQL (`fena_orders_test`)                  |
| **5. Full-Stack Browser E2E**                   | `npm run test:e2e`                            | `packages/e2e/tests/` (3 files, 4 tests) via **Playwright Chromium** against the compiled NestJS API, BullMQ worker, and production Next.js server with a 10s expiration override and simulated first-attempt email failure: `checkout-and-payment.spec.ts` (coupon, currency guard, failed-to-paid retry, email retry, refund), `order-expiration.spec.ts` (delayed BullMQ expiration, stock restoration, `/orders` listing), and `checkout-edge-cases.spec.ts` (unknown customer, out-of-stock guard, backorder checkout, expired/mismatched coupon recovery, and `390×844` mobile layout overflow checks on `/` and `/orders/[id]`).                                                                                                                                                                                                                                                                                                                                                                                                                                              | PostgreSQL (`fena_orders_test`) + Redis (DB `1`) |

### Test Commands

```bash
npm test                  # Zero-infra gate: build shared + server unit/integration + API e2e + client unit tests
npm run test:api          # Build shared + Supertest HTTP API e2e suite only
npm run test:watch        # Watch mode for server Vitest specs
npm run test:concurrency  # Real-Postgres SELECT ... FOR UPDATE & Idempotency-Key concurrency suite
npm run test:e2e          # Full build + schema push + serial Playwright Chromium suite
npm run test:e2e:ui       # Playwright interactive UI runner
```

`.github/workflows/deploy.yml` runs `npm test` on every push to `main` before building and pushing GHCR images, verifying layers 1–3 automatically.

### Test Isolation Safeguards

- `packages/e2e` and the concurrency suite refuse to start unless `E2E_DATABASE_URL` is set, differs from `DATABASE_URL`, and contains `test` in the database name.
- E2E uses `E2E_REDIS_DB=1` so queue drains never disturb local development jobs on Redis DB `0`.
- Playwright runs serially (`workers: 1`) against a shared `pg.Pool` configured with `allowExitOnIdle: true`, preventing cross-spec truncation races and premature pool teardown between files.
- Playwright pins explicit `PORT` overrides (`4000` for API, `3000` for Next.js) so a root `.env` `PORT` never causes client/server collisions; still stop `npm run dev` before running `npm run test:e2e` so those ports are free.

---

## Production-Readiness Trade-Offs

### Implemented Now

- Pessimistic row-level locking (`SELECT ... FOR UPDATE`) with deterministic lock ordering.
- Idempotent order creation (`Idempotency-Key` header + nullable `UNIQUE` DB constraint + `23505` conflict recovery) paired with `sessionStorage`-persisted checkout drafts and rotating client keys.
- Separated API and Worker runtimes built from one multi-stage Docker image, with NestJS graceful shutdown hooks, `pg.Pool` teardown, `stop_grace_period: 15s`, and Caddy upstream retry buffering (`lb_try_duration 10s`).
- Non-blocking BullMQ enqueue calls backed by persistent `email_logs`, exponential backoff retries, and a startup/periodic worker DB reconciliation sweep (`ReconciliationService`) for overdue `PENDING` orders and stuck `QUEUED` emails.
- Status-aware TanStack Query retries (`ApiError.isTransient`), non-blocking Order Detail reconnect banners, mutation `onError` state invalidation, and a Next.js route error boundary (`app/error.tsx`) with `ChunkLoadError` detection.
- Strict schema validation at API boundaries via Zod and shared contracts.
- Full CI/CD deployment pipeline (`server.Dockerfile`, `client.Dockerfile`, `Caddyfile`, `docker-compose.prod.yml`, GHCR publishing, and Ansible deployment).

### Deliberate Scope Trade-Offs & Next Steps for Production

- **Horizontal Scaling & Kubernetes Manifests:** Excluded intentionally for this single-VM showcase (`docker-compose.prod.yml` + Caddy keep operations minimal). The services are already stateless and split into `api`, `worker`, and an ephemeral `migrator` target; moving to multi-replica Kubernetes later would add `/health/live` and `/health/ready` probes, trigger the reconciliation sweep via a BullMQ repeatable job or `CronJob` so replicas do not overlap, pool Postgres connections (e.g., PgBouncer), move PostgreSQL/Redis to managed services, and configure a shared Next.js cache handler.
- **Transactional Outbox vs. Reconciliation Sweep:** Rather than maintaining a dedicated `outbox_events` relay table, BullMQ jobs are enqueued inside `try/catch` blocks after PostgreSQL commits, with `ReconciliationService` recovering any missed expirations or emails from durable DB rows. At higher throughput or with more event types, a transactional outbox with CDC/relay workers provides lower recovery latency.
- **Fail-Fast API Redis Producer:** Adding `enableOfflineQueue: false` with a short `connectTimeout` on the API's BullMQ producer connection would further cap request tail latency if Redis hangs rather than refusing connections immediately.
- **Payment Provider Integration:** `POST /orders` supports `Idempotency-Key`, while payment execution is simulated via `POST /orders/:id/pay`. Production requires Stripe/Fena webhook signature verification, outbound provider idempotency keys, and partial refund support.
- **Authentication & Authorization:** Customer lookup by email is intentionally open to simplify demo review. Production requires session/JWT authentication, RBAC for refund/admin endpoints, and ownership checks on `/orders/:id`.
- **Coupon Usage Enforcement:** Coupons currently model `expired` status without tracking per-order redemption counts or `maxRedemptions`. Production should record redemptions inside the order transaction to prevent concurrent reuse of single-use vouchers.
- **Versioned SQL Migrations:** Local and demo deploys use `drizzle-kit push --force` for speed. Production should commit generated SQL migrations (`drizzle-kit generate` + `drizzle-kit migrate`) with zero-downtime expand/contract discipline.
- **Real Email Transport & Dead-Letter Alerting:** The email worker simulates SMTP delivery and logs output. Production would swap the transport for Resend/SES/Postmark and attach Dead-Letter Queue alerting and OpenTelemetry metrics/tracing.
- **Polling vs. Push Updates:** Conditional TanStack Query polling keeps the showcase stateless and proxy-friendly; high-traffic production stores would migrate status updates to Server-Sent Events (SSE) or WebSockets backed by Redis Pub/Sub.

---

## Containerized Deployment (Optional)

The repository includes a complete GHCR + Ansible deployment setup for hosting a live instance behind Caddy:

- **`server.Dockerfile`:** Multi-stage build with a `migrator` target (Drizzle push + idempotent seed) and a lean non-root `runner` target shared by both the `api` and `worker` services.
- **`client.Dockerfile`:** Multi-stage Next.js standalone build using `NEXT_PUBLIC_API_URL=/api` so requests route same-origin through Caddy without baking host IPs into the image.
- **`docker-compose.prod.yml` & `Caddyfile`:** Orchestrates PostgreSQL 17, Redis 7 (AOF enabled), API, BullMQ Worker, Next.js Client, and Caddy with healthcheck-gated startup, `stop_grace_period: 15s`, and upstream restart buffering (`lb_try_duration 10s`, `lb_try_interval 500ms`).
- **`.github/workflows/deploy.yml` & `infra/deploy-playbook.yml`:** On pushes to `main`, verifies tests and builds, publishes `sha-*` images to GHCR, and deploys via Ansible using ephemeral `GITHUB_TOKEN` registry auth.

---

## AI Usage Summary

AI assistance (Gemini) was used as a pair-programming collaborator throughout development under direct architectural review and local verification:

- **Architecture & Scaffolding:** Used to plan the npm workspace layout, Drizzle schema relations, NestJS/BullMQ module separation, and Next.js App Router component structure.
- **Test Suite & Concurrency Hardening:** Used to accelerate boilerplate for the PGlite integration harness, real-Postgres `SELECT ... FOR UPDATE` concurrency tests, and Playwright E2E fixtures.
- **Debugging & Review:** Used to diagnose framework-specific issues discovered during local execution (including Next.js 16.5 Cache Components `<Suspense>` prerender boundaries, Vitest ESM config loading, Playwright strict-mode locators, port-variable collisions, and pool lifecycle handling across serial E2E workers).
- **Verification & Ownership:** Every schema, business rule, API contract, Docker configuration, and test assertion was reviewed, adapted to repository conventions, and verified locally against live PostgreSQL, Redis, Vitest, and Playwright runs.

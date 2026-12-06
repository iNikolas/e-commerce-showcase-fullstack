# Fena Orders Module — Full-Stack E-Commerce Showcase

A production-oriented, modular e-commerce Orders application built as a TypeScript npm workspace monorepo. It demonstrates transactional inventory locking (`SELECT ... FOR UPDATE`), currency- and VAT-aware pricing shared across backend and frontend, decoupled asynchronous workflows (delayed order expiration and retried confirmation emails via BullMQ), and a four-layer automated test pyramid.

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

| Workspace         | Package  | Responsibility                                                                                                                                                                                              |
| :---------------- | :------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/shared` | `shared` | Drizzle ORM PostgreSQL schema, seed script, Zod request/response schemas, pure integer pricing/VAT/coupon engine, and typed fetch utility (built to CJS + ESM + `.d.ts` via `tsup`).                        |
| `packages/server` | `server` | NestJS REST API (`dist/main.js`) for products, customer lookup, and order lifecycle; standalone BullMQ worker (`dist/worker.js`) for order expiration and email retry delivery.                             |
| `packages/client` | `client` | Next.js 16.5 (App Router, Turbopack, Partial Prerendering) with Tailwind CSS v4 + DaisyUI v5. Splits server state (TanStack Query with conditional live polling) from local checkout draft state (Zustand). |
| `packages/e2e`    | `e2e`    | Playwright Chromium test suite executing real browser flows against the compiled API, BullMQ worker, Next.js production server, isolated `fena_orders_test` database, and Redis DB `1`.                     |

### Key Architectural Patterns

- **Transactional Stock Reservation & Deadlock Prevention:** Creating an order executes inside a PostgreSQL transaction that sorts requested `productId` values deterministically and acquires row-level locks via `SELECT ... FOR UPDATE`. This guarantees concurrent checkouts cannot oversell the last unit or trigger `40P01` cross-lock deadlocks.
- **Single Pricing Engine Across Tiers:** `shared/pricing` runs identically in the browser (live checkout preview) and on the server (authoritative order persistence), eliminating client/server rounding drift.
- **Decoupled Asynchronous Workers:**
  - **Order Expiration (`order-expiration` queue):** Enqueued with a configurable delay (`ORDER_EXPIRATION_MS`, default 10 minutes). If the order remains unpaid (`PENDING` or `FAILED`), the worker atomically transitions it to `CANCELLED` / `EXPIRED`, restores reserved stock, and increments `abandonedOrdersCount`. Successful payment removes the pending delayed job.
  - **Confirmation Email (`order-email` queue):** Enqueued after payment commits. Uses exponential backoff retries (up to 5 attempts) and persists every attempt, error, and timestamp to `email_logs`. Transient SMTP errors or Redis enqueue outages never roll back a completed payment.
- **Live UI Feedback Without WebSockets:** The Order Detail page (`/orders/[id]`) pairs a client-side countdown timer against `expiresAt` with conditional TanStack Query polling (`2.5s`) active only while payment is pending/failed or an email log is `QUEUED`.

---

## Tech Stack

| Layer                     | Technologies                                                                                      |
| :------------------------ | :------------------------------------------------------------------------------------------------ |
| **Backend & Workers**     | Node.js 24, TypeScript 5, NestJS, BullMQ, ioredis                                                 |
| **Database & Validation** | PostgreSQL 17, Drizzle ORM, Zod                                                                   |
| **Frontend**              | Next.js 16.5 (App Router), React 19, TanStack Query, Zustand, Tailwind CSS v4, DaisyUI v5, Lucide |
| **Testing**               | Vitest, PGlite (in-memory WASM Postgres), `pg` Pool concurrency suite, Playwright                 |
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
NEXT_PUBLIC_API_URL="http://localhost:4000"

ORDER_EXPIRATION_MS="600000"
SIMULATE_EMAIL_FAILURE_ONCE="true"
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
- `api` (`http://localhost:4000`)
- `worker` (BullMQ consumer)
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

| Method & Path                     | Description                                                                                                                                         |
| :-------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /products`                   | List all catalog products with stock levels and minor-unit price lists.                                                                             |
| `GET /customers/lookup?email=...` | Look up a customer profile, country/currency settings, order counters, and coupons.                                                                 |
| `POST /orders`                    | Validate customer, currency, coupon, and stock; lock rows, reserve stock, create order snapshot, and enqueue expiration job.                        |
| `GET /orders`                     | List all orders newest-first with status badges and formatted totals.                                                                               |
| `GET /orders/:id`                 | Fetch full order details including line-item snapshots and `emailLogs`.                                                                             |
| `POST /orders/:id/pay`            | Simulate payment (`{ "outcome": "SUCCESS" \| "FAILURE" }`). Confirms order and enqueues email on success; retains reservation for retry on failure. |
| `POST /orders/:id/refund`         | Fully refund a `PAID` order and atomically restore all item quantities to inventory.                                                                |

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

## Testing Strategy

The repository uses a five-layer testing pyramid so fast feedback (and automated pre-deploy CI checks) require zero external services, while high-risk concurrency and distributed browser flows are verified against real PostgreSQL and Redis instances.

| Layer                                           | Command                                       | Suites & Coverage                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | External Infra                                   |
| :---------------------------------------------- | :-------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :----------------------------------------------- |
| **1. Unit (Shared & Client)**                   | `npm test`                                    | `pricing.spec.ts` (10), `schemas.spec.ts` (4), `utils.spec.ts` (5), `packages/client/lib/api.spec.ts` (3), `packages/client/store/checkout.store.spec.ts` (3) — currency lookup & formatting, `.5` half-up rounding ties, `100%` discount zero-VAT, eligible 1p coupon rounding (`hasEligibleItem`), uncategorized item rejection, Zod request schemas, error extraction, `fetchWithError` timeouts/non-JSON responses, query-key normalization, JSON `POST` payloads/headers, and Zustand cart/customer draft transitions.                                                                                                                                                                                   | None                                             |
| **2. Service, Controller & Worker Integration** | `npm test`                                    | `products.service.spec.ts` (1), `customers.service.spec.ts` (2), `orders.service.spec.ts` (16), `controllers.spec.ts` (3), `workers.spec.ts` (6) via **Vitest + PGlite** — alphabetical catalog listing, case-insensitive customer lookup, duplicate `productId` merging, 404 transaction rollback, cross-customer/expired/category coupon guards, immutable order snapshots, newest-first listing, payment state guards, `expirationQueue.remove` resilience, multi-item & backorderable refunds, `FAILED` order expiration (`abandonedOrdersCount`), no-op expiration on `REFUNDED`/missing orders, final email retry marking `email_logs` as `FAILED`, and NestJS DI controller/response-schema contracts. | None                                             |
| **3. HTTP API E2E**                             | `npm run test:api` _(included in `npm test`)_ | `packages/server/test/app.e2e-spec.ts` (2) via **Vitest + Supertest + PGlite** — verifies `400` validation via `ParseUUIDPipe` and global `StandardSchemaValidationPipe`, plus the full `lookup → create → pay → refund` HTTP lifecycle.                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | None                                             |
| **4. Real-Postgres Concurrency**                | `npm run test:concurrency`                    | `orders.concurrency.pg-spec.ts` (5) via **Vitest + `pg.Pool` (`max: 20`)** — proves `SELECT ... FOR UPDATE` prevents overselling under 10 concurrent checkouts, caps partial-stock bursts, prevents opposite-order deadlocks (`40P01`), blocks double-pay/double-refund races, and serializes racing `simulatePayment` vs. `OrderExpirationProcessor` calls with consistent `email_logs` state.                                                                                                                                                                                                                                                                                                               | PostgreSQL (`fena_orders_test`)                  |
| **5. Full-Stack Browser E2E**                   | `npm run test:e2e`                            | `packages/e2e/tests/` (3 files, 4 tests) via **Playwright Chromium** against the compiled NestJS API, BullMQ worker, and production Next.js server with a 10s expiration override and simulated first-attempt email failure: `checkout-and-payment.spec.ts` (coupon, currency guard, failed-to-paid retry, email retry, refund), `order-expiration.spec.ts` (delayed BullMQ expiration, stock restoration, `/orders` listing), and `checkout-edge-cases.spec.ts` (unknown customer, out-of-stock guard, backorder checkout, expired/mismatched coupon recovery, and `390×844` mobile layout overflow checks on `/` and `/orders/[id]`).                                                                       | PostgreSQL (`fena_orders_test`) + Redis (DB `1`) |

### Test Commands

```bash
npm test                  # Zero-infra gate: build shared + server unit/integration + API e2e + client unit tests
npm run test:api          # Build shared + Supertest HTTP API e2e suite only
npm run test:watch        # Watch mode for server Vitest specs
npm run test:concurrency  # Real-Postgres SELECT ... FOR UPDATE concurrency suite
npm run test:e2e          # Full build + schema push + serial Playwright Chromium suite
npm run test:e2e:ui       # Playwright interactive UI runner
```

`.github/workflows/deploy.yml` runs `npm test` on every push to `main` before building and pushing GHCR images, verifying layers 1–3 automatically.

### Test Isolation Safeguards

- `packages/e2e` and the concurrency suite refuse to start unless `E2E_DATABASE_URL` is set, differs from `DATABASE_URL`, and contains `test` in the database name.
- E2E uses `E2E_REDIS_DB=1` so queue drains never disturb local development jobs on Redis DB `0`.
- Playwright runs serially (`workers: 1`) against a shared `pg.Pool` configured with `allowExitOnIdle: true`, preventing cross-spec truncation races and premature pool teardown between files.
- Stop `npm run dev` before running `npm run test:e2e` so Playwright can bind ports `3000` and `4000` with its test environment overrides.

---

## Production-Readiness Trade-Offs

### Implemented Now

- Pessimistic row-level locking (`SELECT ... FOR UPDATE`) with deterministic lock ordering.
- Separated API and Worker runtimes built from one multi-stage Docker image.
- Non-blocking email notifications with persistent `email_logs`, exponential backoff retries, and graceful handling of Redis publish failures.
- Strict schema validation at API boundaries via Zod and shared contracts.
- Full CI/CD deployment pipeline (`server.Dockerfile`, `client.Dockerfile`, `Caddyfile`, `docker-compose.prod.yml`, GHCR publishing, and Ansible deployment).

### Deliberate Scope Trade-Offs & Next Steps for Production

- **Transactional Outbox Pattern:** Currently, BullMQ jobs are enqueued immediately after the Postgres transaction commits. If Redis is briefly unreachable during `POST /orders`, an expiration job could be missed (email failures are already logged to `email_logs`). In production, persist job intent in an `outbox_events` table inside the same DB transaction and relay it asynchronously, alongside a periodic reconciliation sweep for overdue `PENDING` orders.
- **Payment Provider Integration & Idempotency Keys:** Payment is simulated via `POST /orders/:id/pay`. Production requires Stripe/Fena webhook signature verification, client-supplied `Idempotency-Key` headers stored with unique constraints, and partial refund support.
- **Authentication & Authorization:** Customer lookup by email is intentionally open to simplify demo review. Production requires session/JWT authentication, RBAC for refund/admin endpoints, and ownership checks on `/orders/:id`.
- **Coupon Usage Enforcement:** Coupons currently model `expired` status without tracking per-order redemption counts or `maxRedemptions`. Production should record redemptions inside the order transaction to prevent concurrent reuse of single-use vouchers.
- **Versioned SQL Migrations:** Local and demo deploys use `drizzle-kit push` for speed. Production should commit generated SQL migrations (`drizzle-kit generate` + `drizzle-kit migrate`) with zero-downtime expand/contract discipline.
- **Real Email Transport & Dead-Letter Alerting:** The email worker simulates SMTP delivery and logs output. Production would swap the transport for Resend/SES/Postmark and attach Dead-Letter Queue alerting and OpenTelemetry metrics/tracing.
- **Polling vs. Push Updates:** Conditional TanStack Query polling keeps the showcase stateless and proxy-friendly; high-traffic production stores would migrate status updates to Server-Sent Events (SSE) or WebSockets backed by Redis Pub/Sub.

---

## Containerized Deployment (Optional)

The repository includes a complete GHCR + Ansible deployment setup for hosting a live instance behind Caddy:

- **`server.Dockerfile`:** Multi-stage build with a `migrator` target (Drizzle push + idempotent seed) and a lean non-root `runner` target shared by both the `api` and `worker` services.
- **`client.Dockerfile`:** Multi-stage Next.js standalone build using `NEXT_PUBLIC_API_URL=/api` so requests route same-origin through Caddy without baking host IPs into the image.
- **`docker-compose.prod.yml` & `Caddyfile`:** Orchestrates PostgreSQL 17, Redis 7 (AOF enabled), API, BullMQ Worker, Next.js Client, and Caddy with healthcheck-gated startup.
- **`.github/workflows/deploy.yml` & `infra/deploy-playbook.yml`:** On pushes to `main`, verifies tests and builds, publishes `sha-*` images to GHCR, and deploys via Ansible using ephemeral `GITHUB_TOKEN` registry auth.

---

## AI Usage Summary

AI assistance (Gemini) was used as a pair-programming collaborator throughout development under direct architectural review and local verification:

- **Architecture & Scaffolding:** Used to plan the npm workspace layout, Drizzle schema relations, NestJS/BullMQ module separation, and Next.js App Router component structure.
- **Test Suite & Concurrency Hardening:** Used to accelerate boilerplate for the PGlite integration harness, real-Postgres `SELECT ... FOR UPDATE` concurrency tests, and Playwright E2E fixtures.
- **Debugging & Review:** Used to diagnose framework-specific issues discovered during local execution (including Next.js 16.5 Cache Components `<Suspense>` prerender boundaries, Vitest ESM config loading, Playwright strict-mode locators, and pool lifecycle handling across serial E2E workers).
- **Verification & Ownership:** Every schema, business rule, API contract, Docker configuration, and test assertion was reviewed, adapted to repository conventions, and verified locally against live PostgreSQL, Redis, Vitest, and Playwright runs.

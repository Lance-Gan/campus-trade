# CampusTrade

A secondhand marketplace for students and their neighbours. Find a bike near a public pickup point, agree on a price in a private Deal Room, and confirm the handoff together. Buyers and sellers can see what contributed to a reputation score and how much evidence supports it.

[![CampusTrade Next acceptance on the development branch](https://github.com/Lance-Gan/campus-trade/actions/workflows/next.yml/badge.svg?branch=redesign%2Fcampustrade-next)](https://github.com/Lance-Gan/campus-trade/actions/workflows/next.yml?query=branch%3Aredesign%2Fcampustrade-next)

<a href="docs/showcase/media/campustrade.mp4?raw=true">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/showcase/media/cover.webp">
    <img src="docs/showcase/media/preview.gif" alt="Play the CampusTrade product tour, from the campus market and pickup map to a counteroffer and receipt.">
  </picture>
</a>

**[Watch or download the 81-second product tour](docs/showcase/media/campustrade.mp4?raw=true)** · [Static cover and transcript](docs/showcase/README.md#the-product-tour) · [Screenshots and short films](docs/showcase/README.md#explore-the-market) · [Run locally](#run-locally)

Recorded in a running local marketplace with synthetic accounts, listings and transactions. All prices are in Australian dollars.

## From listing to pickup

- **Find something nearby.** Community Radar connects the visible map area to the same filtered listings and counts. Explore public pickup areas, compare items, or use Move-out Market to find a pickup deadline that fits. Buyers can also post a Want and inspect why a listing matches their budget, category and other terms. [Explore the market](docs/showcase/README.md#explore-the-market)
- **Sell one item or a whole set.** In Listing Studio, upload and reorder photos, disclose defects and preview the saved listing. Bundle Builder attaches an inventory item and photo to each component. One accepted price reserves the complete set. [Inside Listing Studio](docs/showcase/README.md#publish-a-listing)
- **Agree on the exchange.** The private Deal Room keeps the conversation, offer revisions, next available action and pickup plan together. Acceptance reserves the item, the seller records handoff, and the buyer confirms receipt. [Follow a two-person trade](docs/showcase/README.md#agree-on-a-trade)
- **Read the evidence.** Public profiles distinguish buyer and seller history, observed outcomes and adjusted estimates. Reviews follow a verified trade. Assigned staff can examine case evidence, and a different reviewer handles an appeal. [Reputation and casework](docs/showcase/README.md#understand-the-evidence)
- **Run the market.** Sellers return from a listing to the same inventory view. Operators work within their assigned scopes and permissions, select a reporting day, inspect its hourly activity and reconcile an export to its cutoff. [Seller and operations workspaces](docs/showcase/README.md#operate-the-market)

## Engineering

The browser and API share an Nginx origin. One Java application owns seven domain packages. PostgreSQL stores marketplace records, accepted terms, command receipts and recipient events. SeaweedFS holds the private photos that the API serves after checking access.

```mermaid
flowchart LR
    Browser[React client] --> Edge[Nginx edge]
    Edge -->|HTTP and WebSocket| App[Spring Boot application]
    App -->|JDBC| DB[(PostgreSQL)]
    App -->|S3 API| Objects[(SeaweedFS)]
```

| Engineering question | Evidence from the working system |
| --- | --- |
| Can competing accepted offers reserve the same item? | Twenty competing HTTP accepts produced one reservation. Ten identical retries returned the original result. [Transaction and recovery evidence](docs/evidence/t07-t08/README.md) |
| Can a participant recover messages after a restart? | Recipient changes persist with the business event. An authorized browser can catch up after reconnecting. The restart exercise checks committed deliveries and reads a private attachment after recovery. [Room and event flow](docs/showcase/engineering.md) |
| What has been measured? | Two 600-request synthetic search runs used 50,000 listings and 30 concurrent clients. Overall p95 was 231 ms and 183 ms. The rendered audit covered 30 route patterns and 128 role/viewport observations. [Search samples](docs/evidence/t09-t10/search-results.json) · [Browser measurements and limits](docs/evidence/t12-5/REVIEW.md) |

CampusTrade coordinates in-person handoffs. Payments and shipping are outside the app. Swaps across separately listed items remain deferred. [Measured product decisions](docs/evidence/t11-t12/P2.md)

The accepted T12.5 product passed all twelve Next jobs and six original compatibility jobs. The Next workflow builds and exercises an isolated stack. This branch has no public deployment. T13–T15 still cover broader security and accessibility checks, sustained load, operational hardening and release acceptance. [Next checks](https://github.com/Lance-Gan/campus-trade/actions/runs/46378199420) · [Compatibility checks](https://github.com/Lance-Gan/campus-trade/actions/runs/46378199452) · [Milestone status](docs/STATUS.md)

## Run locally

From the repository root on `redesign/campustrade-next`, use JDK 21, Node.js 22.12 or later in the 22.x series with npm, Python 3 and Docker with the Compose plugin. The first build downloads pinned dependencies and container images.

```sh
(cd frontend && npm ci)
python3 scripts/next/stack.py up dev --demo
```

Open **`http://127.0.0.1:15173`**. On a fresh demo realm, the launcher publishes six public listings and one campus listing through the normal Studio and moderation APIs. Browse as a guest, or choose **Sign in** and a demo buyer, seller or moderator. Each role has a different workspace.

The launcher creates a private `.env.next-dev.local` on first start, alongside dedicated database credentials, Docker volumes and a private bucket. `--demo` selects the realm at creation. Use `python3 scripts/next/stack.py stop dev` to stop its services and retain the data. The test realm has its own configuration, storage and loopback port `25173`. [Environment and local deployment](docs/NEXT_WORKFLOW.md#local-resource-contract)

```sh
python3 scripts/next/stack.py build dev
python3 scripts/next/check-resource-isolation.py
python3 scripts/next/generate-api-types.py --check
python3 scripts/next/stack.py up test --demo
(cd frontend && npx playwright install chromium && npx playwright test -c playwright.next.config.ts experience-market.spec.ts)
```

`GET /api/v2/health` reports readiness after checking application state, a PostgreSQL query and the private object bucket. The operations activity chart measures marketplace events. Wider infrastructure monitoring is part of T14. [Readiness implementation](backend/next/src/main/java/com/campustrade/next/Readiness.java)

## Find your way around

| Path | Contents |
| --- | --- |
| [frontend/next](frontend/next) | React 19, TypeScript, Vite, TanStack Query and MapLibre GL JS. Marketplace, Studio, rooms and staff workspaces. |
| [backend/next](backend/next) | Java 21, Spring Boot 4.2 and JDBC. Identity, catalogue, discovery, trade, communication, trust and operations are in the [application packages](backend/next/src/main/java/com/campustrade/next). |
| [Database migrations](backend/next/src/main/resources/db/migration) | Flyway schema, constraints, claim and reputation rules for PostgreSQL 18. |
| [deploy/next](deploy/next) · [scripts/next](scripts/next) | Loopback-only Compose deployment, database and object storage setup, fixtures, build, verification and restore commands. |
| [frontend/tests/next](frontend/tests/next) · [CI](.github/workflows/next.yml) | Real-browser journeys, isolated database proof and the acceptance matrix. |

[System, trade and trust diagrams](docs/showcase/engineering.md) · [API contracts](docs/api/README.md) · [Access and privacy](docs/COMMUNITY_ACCESS_SPEC.md) · [Threat model](docs/THREAT_MODEL.md) · [Tests](docs/TEST_PLAN.md) · [Migration and rollback](docs/MIGRATION_PLAN.md) · [Reproduce the showcase](docs/showcase/reproduce.md) · [Portfolio notes](docs/portfolio/RESUME.md)

The [original v1.0.0 README](https://github.com/Lance-Gan/campus-trade/blob/v1.0.0/README.md) documents the earlier MySQL, Redis and MinIO implementation. This repository declares no project-wide software license. The bundled typefaces have their own [DM Sans](frontend/next/public/licenses/dmsans-OFL.txt) and [DM Serif Text](frontend/next/public/licenses/dmseriftext-OFL.txt) notices.

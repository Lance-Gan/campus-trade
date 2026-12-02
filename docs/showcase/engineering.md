# CampusTrade engineering walkthrough

CampusTrade Next runs a campus marketplace on a static browser app, a modular Java API and one PostgreSQL transaction boundary. The diagrams trace the local Compose deployment and the flows behind exclusive reservations, recoverable Deal Rooms and explainable reputation.

## System and deployment

```mermaid
flowchart TB
    browser["Browser"] <-->|"Same-origin HTTP and WebSocket"| edge["Nginx edge serves React SPA"]
    subgraph services["Private Compose network"]
        subgraph api["One Spring Boot API process"]
            http["HTTP and WebSocket endpoints"]
            domain["Identity · Catalog · Discovery<br/>Trade · Communication · Trust<br/>Operations"]
            workers["Scheduled processing"]
            http --> domain
            workers --> domain
        end
        migrate["One-off Flyway migration"] --> pg[("PostgreSQL 18.7")]
        domain -->|"JDBC and SQL"| pg
        domain -->|"Media gateway"| objects[("Private SeaweedFS bucket")]
    end
    edge <-->|"/api/v2 requests and upgrades"| http
```

Nginx is the only service with a published port. The development and test stacks bind to `127.0.0.1` on separate ports and use dedicated database and object volumes. The edge image contains the Vite-built React and TypeScript application. The Java 21 and Spring Boot 4.2 API runs as a non-root user and starts after a successful Flyway migration under a separate database role. Spring Modulith verifies Java module boundaries in a test. [Compose topology](../../deploy/next/compose.yaml) · [Edge routing](../../deploy/next/edge.conf) · [API build](../../backend/next/pom.xml) · [API image](../../deploy/next/Api.Dockerfile) · [Database roles](../../deploy/next/init-db.sh) · [Boundary test](../../backend/next/src/test/java/com/campustrade/next/ModuleBoundaryTest.java) · [Architecture decision](../adr/0001-marketplace-architecture.md)

Identity manages sessions, campus affiliation and staff grants. Catalog owns listing moderation, availability, media and scoped search. Discovery runs Want Board matching against eligible listings. Trade owns offers, claims, pickup and handoff. Communication persists the participant experience and relays change hints. Trust consumes admitted trading and case events. Seller and Operations Centre reporting use authorized projections of recorded facts, with scoped staff controls and audited exports. [Domain packages](../../backend/next/src/main/java/com/campustrade/next) · [Trade and room API](../api/next-trade-v2.json) · [Operations API](../api/next-operations-v2.json) · [Reporting sources and tests](../evidence/t11-t12/README.md)

## Negotiation and exclusive reservation

```mermaid
flowchart TD
    propose["Buyer submits offer"] --> open["OPEN offer"]
    open -->|"Counter"| counter["SUPERSEDED"]
    counter -->|"New offer"| open
    open -->|"Close without claim"| closed["REJECTED · WITHDRAWN · EXPIRED<br/>ITEM_CHANGED · ITEM_CLAIMED"]
    open -->|"Accept"| accepted["ACCEPTED"] --> reserved["RESERVED"]
    buy["Reserve at asking price"] --> reserved
    reserved -->|"Cancel or unheld deadline"| released["CANCELLED or EXPIRED"]
    reserved -->|"Seller reports handoff"| handoff["HANDOFF_REPORTED"]
    handoff -->|"Buyer confirms receipt"| complete["COMPLETED"]
    reserved -. Hold .-> casework["Assigned case review"]
    handoff -. Hold .-> casework
    casework -. Resume .-> resumed["Keep current state"]
    casework -. Verified handoff .-> complete
    casework -. Verified return or non-handoff .-> cancelled["CANCELLED"]
```

This is the native exchange path. The addressee can accept, reject or counter. A counter closes its predecessor and creates a new open offer with reversed proposer and addressee. The proposer can withdraw, and an expired offer, material listing change or competing claim can close the offer. Acceptance records `ACCEPTED` and creates the reservation in the same transaction. Pickup negotiation runs alongside the reservation. A dispute or restriction hold retains the claim and suspends ordinary transitions. A late receipt follows reminders and staff review. Native buyer receipt following seller handoff opens the verified-review window. Staff can record a completion as a case outcome with a distinct basis. Imported obligations have a separate confirmation path. [Offer commands](../../backend/next/src/main/java/com/campustrade/next/trade/Offers.java) · [Trade transitions](../../backend/next/src/main/java/com/campustrade/next/trade/TradeWork.java) · [Case decisions](../../backend/next/src/main/java/com/campustrade/next/trade/TradeCases.java) · [Trade contract](../TRADE_CONTRACT.md)

Writers lock account and listing rows in a consistent order, recheck authority and validate the expected revision. The partial unique index enforces one retained claim per listing, and the accepted snapshot keeps the agreed terms. Actor-scoped idempotency receipts bind a command key to its input, so the same write can be retried after a lost response. A committed reservation includes its events and recipient notifications. Cancel or expiry releases an uncompleted claim, while completion writes a durable consumption marker. A precomposed bundle uses one listing and one claim for all of its inventory units. PostgreSQL exclusion constraints prevent overlapping active representations of the same unit. [Claim storage](../../backend/next/src/main/java/com/campustrade/next/trade/TradeStore.java) · [Receipts](../../backend/next/src/main/java/com/campustrade/next/trade/TradeReceipts.java) · [Claim constraint](../../backend/next/src/main/resources/db/migration/V3__offers_and_reservations.sql) · [Offer and snapshot constraints](../../backend/next/src/main/resources/db/migration/V7__versioned_trades.sql) · [Bundle inventory](../../backend/next/src/main/resources/db/migration/V15__bundles_and_meetup.sql)

## Deal Room delivery and recovery

```mermaid
sequenceDiagram
    participant S as Sender or participant
    participant A as Next API
    participant D as PostgreSQL
    participant W as Dispatch worker
    participant R as Recipient browser
    S->>A: Send message or run trade command
    A->>D: Commit record, changes and outbox
    D-->>A: Commit
    par Command response
        A-->>S: Saved result
    and Dispatch
        W->>D: Lease rows and check visibility
        opt Active authorized socket
            W-->>R: changes-available hint
        end
        W->>D: Mark dispatched or retry
    end
    Note over A,R: A live hint or reconnect initiates catch-up
    R->>A: GET /api/v2/sync with opaque cursor
    A->>D: Read this recipient's visible changes
    A-->>R: Changes and cursor or reset instruction
    R->>A: Refresh authorized room, trade and Inbox views
```

Message retries use the sender's client message ID. Read acknowledgements target individual visible messages. Recipient rows have their own sequence, and the HTTP catch-up path rechecks current visibility. WebSocket payloads are invalidation hints, so duplicate hints can trigger a refresh without duplicating stored messages. An expired worker lease permits retry after a crash. The dispatch retry limit moves work to a replayable dead state with an audit record. An out-of-retention cursor prompts the browser to reload its projections. [Messages](../../backend/next/src/main/java/com/campustrade/next/communication/Rooms.java) · [Recipient stream and outbox](../../backend/next/src/main/resources/db/migration/V8__durable_rooms.sql) · [Participant event audiences](../../backend/next/src/main/resources/db/migration/V9__participant_event_audiences.sql) · [Dispatch worker](../../backend/next/src/main/java/com/campustrade/next/communication/RoomDispatch.java) · [Sync endpoint](../../backend/next/src/main/java/com/campustrade/next/communication/Inbox.java) · [Browser catch-up](../../frontend/next/room-sync.ts)

## Trust evidence and scores

```mermaid
flowchart TB
    native["Admissible native trade events"] --> ledger["Source envelope ledger"]
    casework["Released reviews and case rulings"] --> ledger
    ledger --> validation{"Identity, hash and<br/>prerequisite checks"}
    validation -->|"Missing prerequisite"| pending["Pending"]
    validation -->|"Conflicting input"| quarantine["Quarantine"]
    validation -->|"Admit once"| observations["Observations and watermark"]
    observations --> projection["Versioned buyer and seller scores"]
    projection --> profile["Public aggregates and explanation"]
    observations --> history["Private trust history"]
    ledger --> replay["Steward shadow replay"]
    replay -->|"Validated activation"| projection
```

The score uses the previous 365 complete UTC days and up to two qualifying trades per counterparty. A public number requires five eligible trades, three counterparties and scored evidence. Role-specific weights combine observed dimensions after smoothing each ratio with a Beta(2,2) prior. The profile exposes rule, cutoff and dimension counts. Blind reviews release when both submit or the 14-day window closes. Corrective rulings append linked facts, and replay can activate a different rule on the currently corrected ledger. Pending events can be applied when their dependencies arrive. Private fraud indicators feed scoped human triage. [Evidence capture and replay](../../backend/next/src/main/resources/db/migration/V16__reputation_ledger.sql) · [Correction dependencies](../../backend/next/src/main/resources/db/migration/V30__validate_correction_dependencies.sql) · [Scoring SQL](../../backend/next/src/main/resources/db/migration/V31__trust_observation_window.sql) · [Blind review implementation](../../backend/next/src/main/java/com/campustrade/next/trust/TrustReviews.java) · [Risk triage](../../backend/next/src/main/java/com/campustrade/next/trust/TrustRisk.java) · [Trust rule and examples](../TRUST_ENGINE_SPEC.md)

## Access, discovery and service health

- **Identity and private data.** The browser uses HttpOnly opaque session cookies with digests stored in PostgreSQL. Unsafe requests require the exact Origin and a CSRF token. Server-side policy rechecks membership expiry, blocks, session revocation, participant access and staff scope. Listing and room media reads pass through API access checks. Startup checks that the dedicated object bucket rejects unsigned reads. [Sessions](../../backend/next/src/main/java/com/campustrade/next/identity/BrowserSessions.java) · [Request security](../../backend/next/src/main/java/com/campustrade/next/identity/IdentitySecurity.java) · [Media gateway](../../backend/next/src/main/java/com/campustrade/next/catalog/PrivateMediaStorage.java) · [Threat model](../THREAT_MODEL.md)
- **Discovery and location privacy.** The catalogue selects eligible listings before search counts, facets, cursor pages and Radar aggregation. PostgreSQL handles keyword, typo and ISBN retrieval. Want Board matching applies permission, terms, budget, pickup and expiry rules in SQL. Radar uses same-origin schematic geometry and curated pickup areas. Its accessible area list can drive selection without WebGL. [Catalogue queries](../../backend/next/src/main/java/com/campustrade/next/catalog/CatalogStore.java) · [Matching](../../backend/next/src/main/java/com/campustrade/next/discovery/WantMatches.java) · [Radar](../../frontend/next/radar.tsx) · [Discovery decision](../adr/0002-discovery-and-reputation.md)
- **Readiness and diagnostic evidence.** `GET /api/v2/health` checks Spring readiness, a PostgreSQL query and bucket availability. The launcher polls it on startup. Service logs, worker retry state and staff audit and export receipts provide local diagnostic records. The checked-in Next stack has no dedicated System Health screen or metrics, tracing and alerting deployment. [Health endpoint](../../backend/next/src/main/java/com/campustrade/next/Readiness.java) · [Launcher](../../scripts/next/stack.py) · [Production-style verification plan](../TEST_PLAN.md)

## Verification receipts

| Area | Recorded result |
| --- | --- |
| Automation and accessibility | The accepted T12.5 revision `ff4400b` passed all 12 isolated Next acceptance jobs and six legacy compatibility jobs. The independent Chromium review catalogued 30 route patterns and 128 role and viewport observations. Its 32 axe scans recorded zero violation nodes. [Acceptance receipt](../evidence/t12-5/README.md#acceptance-receipt) · [Review and lab results](../evidence/t12-5/REVIEW.md) · [Next workflow](../../.github/workflows/next.yml) |
| Transaction races and delivery | Twenty concurrent HTTP accepts produced one reservation. An induced database failure rolled back the claim, receipt and notifications together. Restart recovered six committed pending deliveries. The suite also checked exact-message read acknowledgements and scoped media. [Race and recovery tests](../evidence/t07-t08/README.md) |
| Database and object recovery | Two independent restores of the same V38 synthetic snapshot reproduced row digests and private object manifests. In each controls restore, authenticated HTTP showed exactly one quarantine and one dispute opening for the targeted reservation. [Restore evidence](../evidence/t11-t12/README.md#recovery-evidence) |
| Search performance | On an Apple M4 Docker environment, two 600-request runs with 30 concurrent clients and 50,000 synthetic listings measured p95 of 230.87 ms and 182.87 ms for the defined T09 search workload. [Method and results](../evidence/t09-t10/README.md#search-measurements) · [Raw results](../evidence/t09-t10/search-results.json) |

T12.5 is the accepted product milestone. T13–T15 are marked `NOT_STARTED`. The remaining gates include end-to-end migration and rollback, a broader security and privacy regression, manual accessibility and real-device checks, mixed workload and observability validation, deployment hardening and release checks. Existing measurements describe their isolated environments and fixtures. [Milestone status](../STATUS.md) · [Migration and rollback plan](../MIGRATION_PLAN.md) · [Test plan](../TEST_PLAN.md)

For local commands and environment isolation, see the [working agreement](../NEXT_WORKFLOW.md). The [dependency assessment](../evidence/t04-t06/DEPENDENCIES.md) records the scope and limitations of the historical package and image review.

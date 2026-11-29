# CampusTrade Next milestone status

2026-11-30. Dedicated branch `redesign/campustrade-next` in the original checkout. Legacy `main` and `v1.0.0` remain at `fde37b9a4f0edef1999410f43368a8180f1524e2`. Owner-supplied brief, historical handoff and .Rhistory are private local inputs. The original release and its runtime data are preserved.

**Verified through T10.** The verified T09–T10 product baseline is `12f1358b081246abb1266e962ec7980a20c186b8`. All six Next acceptance jobs and all six original compatibility jobs passed on that revision. [Next acceptance](https://github.com/Lance-Gan/campus-trade/actions/runs/46306984180) · [Original compatibility checks](https://github.com/Lance-Gan/campus-trade/actions/runs/46306984212)

[AI Development Protocol v1.1](AI_DEVELOPMENT_PROTOCOL.md) applies from T09 onward through the [root instructions](../AGENTS.md). The T07–T08 checkpoint `ee42a807351b4cc3dfe375124b46a0fb04343e98` passed both [Next acceptance](https://github.com/Lance-Gan/campus-trade/actions/runs/46296559645) and [original compatibility checks](https://github.com/Lance-Gan/campus-trade/actions/runs/46296559612). The [task register](tasks/REGISTER.md) records the subsequent scope.

On 2026-11-30, Codex CLI `0.171.0-alpha.13` rendered the full root instructions exactly once in `codex debug prompt-input` from the repository root, `frontend/src` and `backend/next`. Each rendering included the canonical protocol path. The probe used a temporary empty Codex home and started no model turn. The installed Recharts package contains dependency-local contributor instructions.

| Task | State | Acceptance evidence |
|---|---|---|
| T00 | VERIFIED | [Workflow and namespaces](NEXT_WORKFLOW.md), [capabilities](TOOLING.md), [resource checks](evidence/DECISION_CHECKS.md). One checkout, explicit namespaces, disposable tests, separate ports/objects, native capabilities exercised. |
| T01 | VERIFIED | [Parity and schema audit](LEGACY_AUDIT.md), [commands, test counts and fresh screenshots](evidence/BASELINE.md). Actual cancellation and history differences documented. |
| T02 | VERIFIED | [Competitor, campus and operations evidence](COMPETITOR_UI_RESEARCH.md), [technology, license and weighted alternatives](TECHNOLOGY_RESEARCH.md). Unobservable user flows and dependency closure clearly scoped. |
| T03 | VERIFIED | [Product](PRODUCT_SPEC.md), [access](COMMUNITY_ACCESS_SPEC.md), [trade/API/events](TRADE_CONTRACT.md), [trust](TRUST_ENGINE_SPEC.md), [design system](DESIGN_SYSTEM.md), [architecture and schema](adr/0001-marketplace-architecture.md), [threats](THREAT_MODEL.md), [migration/rollback](MIGRATION_PLAN.md), [tests](TEST_PLAN.md), [spikes and independent review](evidence/DECISION_CHECKS.md). |
| T04 | VERIFIED | [Live marketplace and browser evidence](evidence/t04-t06/README.md). Real guest to authenticated offer and exclusive reservation, persistent records and participant timeline. |
| T05 | VERIFIED | [Wire and cross-tab evidence](evidence/t04-t06/README.md). Scoped affiliation, staff actions, CSRF, expiry, recovery, block and revocation. |
| T06 | VERIFIED | [Studio, media and search](evidence/t04-t06/README.md), [50,000-row measurements](evidence/t04-t06/search-results.json) and [paired restores](evidence/t04-t06/RESTORE.md). |
| T07 | VERIFIED | [Transaction, concurrency and retry results](evidence/t07-t08/README.md). Twenty competing accepts produced one reservation. Deadline, handoff, cancellation, assigned case resolution, snapshot immutability and permanent consumption were verified in PostgreSQL. |
| T08 | VERIFIED | [Participant workflows, crash recovery and restoration](evidence/t07-t08/README.md). Two independent browser users, recipient-only delivery, offline catch-up, scoped photo access and 180-day retention were exercised on the isolated stack. |
| T09 | VERIFIED | Scoped Radar and linked search, comparison, bidirectional Want Board matching, atomic bundle claims and safe meetup reminders. [Full-stack evidence](evidence/t09-t10/README.md) · [Search measurements](evidence/t09-t10/search-results.json). |
| T10 | VERIFIED | Versioned buyer and seller scores, verified blind reviews, private casework, independent appeals, corrected replay and source-event idempotency. [Full-stack evidence](evidence/t09-t10/README.md) · [Architecture and steward procedure](adr/0002-discovery-and-reputation.md). |
| T11–T15 | NOT_STARTED | [Prioritized task register](tasks/REGISTER.md). |

## T09–T10 checkpoints

`2cbb7fb` integrated community discovery, bundles, meetup reminders and the reputation engine. The first remote run exposed a first-viewport regression and a discovery fixture that depended on incidental ordering. `62335c4` corrected both and passed [Next](https://github.com/Lance-Gan/campus-trade/actions/runs/46306291749) and [original compatibility](https://github.com/Lance-Gan/campus-trade/actions/runs/46306291662). `12f1358` bounded search work by distinct eligible sellers and pickup areas. Two 600-request runs at 30 concurrent clients and 50,000 listings met the original 300 ms p95 budget at 230.87 ms and 182.87 ms. The final review and tests also covered restricted area reclassification, membership regrant, single-submission privacy, reversal chains and both instants of the Melbourne clock fold. The [evidence record](evidence/t09-t10/README.md) includes the test environment, screenshots, team assignments and limitations.

A subsequent run of the documentation receipt exposed intermittent loss of keyboard activation when filtering the desktop list. The client now switches to the submitted query as part of the input event and restores dialog focus during teardown. A delayed real search checks the keyboard path through an open filter dialog. [Current development branch checks](https://github.com/Lance-Gan/campus-trade/actions/workflows/next.yml?query=branch%3Aredesign%2Fcampustrade-next)

## T07–T08 checkpoints

`0797783` implemented the trading lifecycle and durable rooms on top of the verified T06 checkpoint `dc27317`. `1a91986` changed read acknowledgements to individual visible message UUIDs and protected private pagination positions. Both Next CI jobs and all six original compatibility jobs passed on `1a91986169a980e4f4802edf062feafdb51673eb`. [Next acceptance](https://github.com/Lance-Gan/campus-trade/actions/runs/46295934845) · [Original compatibility checks](https://github.com/Lance-Gan/campus-trade/actions/runs/46295934854)

All ten local Chromium journeys passed without retries. A database failure rolled back the claim and every notification. A process kill left six committed deliveries pending and the restarted worker delivered each. Two database and private-media restores matched the source. The 180-day cleanup removed both image renditions for an abandoned room and preserved evidence for an active handoff and an open historical case. [Commands](NEXT_WORKFLOW.md) · [Measurements and browser screenshots](evidence/t07-t08/README.md)

Section 7 was active. GPT-6.2 Sol Max workers handled the transaction lifecycle and durable messaging, GPT-6.2 Sol High handled the browser, and GPT-6.2 Astra Max independently reviewed authority, concurrency and privacy and rechecked the fixes. Up to three children ran concurrently. The lead integrated the database, API contracts, tests and recovery exercises. The client did not expose the effective lead model, effort or speed for independent verification. T09–T10 followed that checkpoint.

## T04–T06 checkpoints

Verified implementation `735423f24325a1157460e05e39dd502c08b44eb1` passed both GitHub workflows. The Next job exercised the isolated full stack, six Chromium journeys, identity contracts, catalog and trade regression suites, and two restores. All six legacy CI jobs passed on the same commit. The following documentation commit records that result. [Next acceptance](https://github.com/Lance-Gan/campus-trade/actions/runs/46284120362) · [Legacy compatibility](https://github.com/Lance-Gan/campus-trade/actions/runs/46284120357)

Local checkpoints `6f091f9`, `2ff0914` and `d29bc45` introduced the API, isolated launcher and browser product. `5cab298` implemented set-based discovery authorization after measuring the original query. `503df66` updated the Java, JavaScript and image pins, verified the pickup deadline, and added a repeatable recovery rehearsal. The first GitHub Next run exposed a keyboard focus race on mobile. The corrected client records the actual filtered browser location at activation. Cross-tab testing also caught late cookie and identity responses during a valid account switch. `ff69f04` binds private reads to the authenticated cookie pair and reconciles the current browser identity when tabs switch. `735423f` aligns moderator navigation with the API, binds each browser acceptance context to its run fixture, and verifies naturally expired campus access and sold-item visibility.

[Local launcher and exact commands](NEXT_WORKFLOW.md) · [Verification record and screenshots](evidence/t04-t06/README.md) · [License and vulnerability assessment](evidence/t04-t06/DEPENDENCIES.md)

Section 7 was active for this implementation. GPT-6.2 Sol High handled identity and recovery, the browser UI and integration journeys, and dependency admission. GPT-6.2 Sol Max handled the catalog, private media, Studio and search. A separate GPT-6.2 Astra Max reviewed authority and concurrency and rechecked fixes. At most three child agents worked concurrently. The client did not independently expose the lead model, effort or speed.

Public-release dependency remediation and the full legacy cutover rehearsal remain separate gates.

## T00–T03 checkpoints and limitations

Baseline verified at `fde37b9`. Local evidence checkpoint `446abf2` captured the baseline and workflow. Commit `91e211f` verified T01/T02. Verified specification and evidence commit **aa3124b972afa30a9715ce63d251a7d2ec1f0497** was pushed to origin/redesign/campustrade-next. GitHub [CampusTrade CI run 46272387288](https://github.com/Lance-Gan/campus-trade/actions/runs/46272387288) completed successfully on that exact revision. Backend Tests, Frontend Checks, Playwright E2E, Production Compose Validation, Docker Build Validation and CI Success all passed. The workflow builds the two images without publishing them. The Next-specific checks in [DECISION_CHECKS](evidence/DECISION_CHECKS.md) ran locally. The subsequent receipt commit records this completed result. [Branch checks](https://github.com/Lance-Gan/campus-trade/actions/workflows/ci.yml?query=branch%3Aredesign%2Fcampustrade-next) track newer revisions.

The lead kept the client-selected configuration unchanged; effective main model, effort, speed and plan usage were not independently exposed. Three requested GPT-6.2 Sol High workers handled legacy audit/migration, product research/design, and OSS research. One GPT-6.2 Astra Max provided independent high-risk design review after a slot became free. No permanent agent settings or integrations were added.

The legacy fixture on Node 26 required the jsdom-compatible storage flag for 64 unit tests. Playwright's five legacy browser checks mock public APIs. A public product browser navigation was unavailable; official evidence and resulting hypotheses are marked in the research. The new DB and object-store spikes prove infrastructure primitives. Production deployment, real-user demand, score calibration, end-to-end implementation, migration and restore success are outside this verified design milestone.

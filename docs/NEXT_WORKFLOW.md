# CampusTrade Next working agreement

Work in the existing checkout on `redesign/campustrade-next`. The historical baseline is tag `v1.0.0` at `fde37b9a4f0edef1999410f43368a8180f1524e2`. Preserve the original working files, history, existing services and owner-supplied briefs. The mission and historical handoff are local inputs at `docs/CAMPUS_NEXT_MISSION.md` and `docs/PROJECT_CONTEXT.md`. Keep personal material out of branch pushes.

## Starting and resuming work

Read the applicable [repository instructions](../AGENTS.md) and the [AI Development Protocol](AI_DEVELOPMENT_PROTOCOL.md) before substantive work. The protocol applies on every start and resume. Use the [status record](STATUS.md), the [task register](tasks/REGISTER.md), the active specifications, ADRs and evidence to establish scope. Use the relevant local mission section for product scope and acceptance gates when available. Inspect branch, HEAD, remote, dirty state and any active assignments. Reuse completed acceptance evidence unless the change introduces a regression risk or a gate requires a rerun.

**Start template**

> Complete [task or milestone range] under `docs/AI_DEVELOPMENT_PROTOCOL.md`. Start from [verified checkpoint] and the applicable gate. Briefly identify the execution mode, critical decisions and implementation owned by the lead, any bounded assignments, and how the result will be verified. Carry out the authorized work, review and verification. Record the actual outcome, evidence and remaining limits in Chinese for the owner. Git or release actions are limited to [explicit authorization].

**Resume template**

> Resume [authorized task] under `docs/AI_DEVELOPMENT_PROTOCOL.md`. Verify the current branch, HEAD, working changes, outstanding assignments and last accepted evidence. Continue from the next unverified requirement within the existing scope and Git authorization. Resolve open findings, run impacted and mandatory checks, and record the checkpoint and remaining work.

A normal request or one supported goal can name the scope. Resume the existing goal when applicable. Starting or resuming work grants no additional Git, deployment, spending or data access authority.

## Local resource contract

| Boundary | Next development | Next test |
|---|---|---|
| Compose project / network | ctnext-dev / ctnext-dev_default | ctnext-test / ctnext-test_default, or a new per-run Testcontainers network |
| DB volume / database / application role | ctnext-dev_db / ctnext_dev / ctnext_dev_app | ctnext-test_db (disposable) / ctnext_test / ctnext_test_app |
| Object volume / private bucket | ctnext-dev_objects / ctnext-dev-media | ctnext-test_objects (disposable) / ctnext-test-media with per-run key prefix |
| Browser → edge / direct API if needed | loopback 15173 / internal API | loopback 25173 / internal API |
| DB, object API, admin consoles | private service DNS; no published ports by default | private service DNS or random Testcontainers mappings |
| Environment / browser | explicit ignored .env.next-dev.local / new local profile | explicit ignored .env.next-test.local or allowlisted per-run env / new browser contexts |

Use dedicated service credentials, synthetic users and demo-only assets. The project name scopes default networks and volumes only. Use deploy/next/compose.yaml for Next data services. Run `python3 scripts/next/check-resource-isolation.py` to render and assert both namespaces with in-memory synthetic config; it creates no services. The bootstrap grants separate migration and application roles. The API verifies the database realm and private bucket before serving marketplace requests. Only the edge joins the entry network and publishes a loopback port. The database records its synthetic or ordinary realm on first migration. Use a fresh project suffix for concurrent test runs or a per-run Testcontainers network. Do not extend the old Compose files or set a shared volume name, external network, container name or host data mount. Fail startup on an occupied edge port, missing Next configuration, a legacy database name, or a bucket outside the selected environment. Never import root .env/.env.prod, deploy/secrets, legacy backups/data or the default Spring local profile. No inherited Docker cleanup, migration or image push commands. Disposable verification can clean up its own identified resources only.

## Repository and verification commands

- Check `git status --porcelain=v2 --branch --untracked-files=all`, `git worktree list`, `git remote get-url --push origin` and `git rev-parse HEAD`. Inspect staged names and content before any English checkpoint commit. When authorized to push, send only HEAD to refs/heads/redesign/campustrade-next on origin, without force.
- Existing tests and isolation switches are in [the baseline record](evidence/BASELINE.md). Keep local logs out of Git and publish only synthetic evidence. A passing mocked browser test cannot certify a trade.
- Record every gate in [STATUS](STATUS.md) and [the task register](tasks/REGISTER.md). Use the accepted product, access, trust, design, migration and testing contracts when extending a slice. No deployments, real payments, customer messages, private data or production access under this mandate.


## T04–T06 commands

Use Java 21, Node 22 and a running Docker Compose installation. Install the locked frontend dependencies with `npm ci` in `frontend`. The launcher creates a mode-0600 local environment file with unique random credentials on the first start. Allow clean image and Maven dependency downloads on first use.

```sh
python3 scripts/next/stack.py up dev --demo
python3 scripts/next/stack.py up test --demo
(cd frontend && npx playwright install chromium && npx playwright test -c playwright.next.config.ts)
CTNEXT_IDENTITY_TEST_ORIGIN=http://127.0.0.1:25173 CTNEXT_IDENTITY_EXPIRY_TEST_DB=ctnext-test-db-1 backend/mvnw -B -ntp -f backend/next/pom.xml test
python3 scripts/next/catalog-smoke.py
python3 scripts/next/trade-smoke.py
python3 scripts/next/search-benchmark.py --plan-file /tmp/ctnext-search-plan.txt
node frontend/tests/next/measure-browse.mjs test
python3 scripts/next/restore-smoke.py
```

The browser, catalogue and trade suites create synthetic transactions in the test instance. The benchmark adds and removes its own 50,000 listings. Run it without other load on the test stack. Health is available at `/api/v2/health`. Use `stack.py status test` to inspect services and `stack.py stop test` to stop them while retaining data. The dev and test databases and object stores stay internal to each environment. Starting without `--demo` on a new environment creates an ordinary instance with empty inventory. Use the explicit local operator provisioner to authorize membership or listing review there.

## T07–T08 verification

Start the synthetic test stack as above. Run the restart suite after other live HTTP checks finish. It stops the test API between a committed transaction and its first delivery attempt. During that stop it ages three newly created room fixtures to exercise the 180-day retention policy on restart. It checks both private image renditions directly in the test object store. The final command restores the same consistent backup twice into fresh, internally networked PostgreSQL and object-store instances.

```sh
python3 scripts/next/generate-api-types.py --check
(cd frontend && npx playwright test -c playwright.next.config.ts deal-room.spec.ts)
python3 scripts/next/trade-lifecycle-smoke.py
python3 scripts/next/trade-race-smoke.py
python3 scripts/next/room-smoke.py
python3 scripts/next/room-restart-smoke.py
python3 scripts/next/restore-smoke.py --require-room
```

The [trade and communication OpenAPI document](api/next-trade-v2.json) owns the generated browser wire types. To reconcile an uncertain write, reuse its original command key, expected revision and payload. The case duty and lead queues carry the exact public or campus scope of the accepted trade. Staff need an active trade-dispute grant and explicit case assignment to read evidence. An operator with the appropriate database role can replay a dead outbox delivery using `communication_replay_dead(account_id, sequence)`. The call records its audit entry and leaves the durable message and Inbox item intact.

## T09–T10 checks

Use the synthetic test stack. Apply the same authenticated edge, generated API and two-restore gates as for T07–T08. The discovery and trust suites have their own GitHub matrix jobs and synthetic realms. When sharing a local realm, allow its ordinary rate window to roll between sign-up-heavy runs. Each command below runs through actual boundaries. The ledger suite also uses steward-level historical fixtures for calendar cutoffs and rule rollback.

```sh
python3 scripts/next/generate-api-types.py --check
python3 scripts/next/discovery-boundaries-smoke.py
python3 scripts/next/want-board-smoke.py
python3 scripts/next/bundle-meetup-smoke.py
python3 scripts/next/trust-ledger-smoke.py
python3 scripts/next/trust-casework-smoke.py
(cd frontend && npx playwright test -c playwright.next.config.ts radar-trust.spec.ts want-board.spec.ts bundle-meetup.spec.ts trust-casework.spec.ts)
python3 scripts/next/search-benchmark.py
python3 scripts/next/restore-smoke.py --require-room
```

The fold journey uses a synthetic reservation anchored at the repeated Melbourne hour. Two participants propose, counter and confirm using the normal server time and unchanged reservation cap. See the [verification record](evidence/t09-t10/README.md).

## T11–T12 checks

Use the test realm and its own database and object bucket. The seller, operations and control suites have separate fresh GitHub jobs. Local runs may share the test realm. Its sign-in and registration rate windows also apply to automated browsers.

```sh
python3 scripts/next/check-resource-isolation.py
python3 scripts/next/generate-api-types.py --check
python3 scripts/next/seller-center-smoke.py
python3 scripts/next/operations-center-smoke.py
python3 scripts/next/ops-controls-smoke.py
(cd frontend && npx playwright test -c playwright.next.config.ts seller-center.spec.ts operations-center.spec.ts ops-controls.spec.ts)
python3 scripts/next/p2-evaluation.py --second-life --seller-http --ranking --photos --swap-model
python3 scripts/next/restore-smoke.py --require-export
python3 scripts/next/restore-smoke.py --require-catch-up
```

The operations restore requires at least one successful export. The controls restore backs up an outstanding reservation immediately after its seller disables their account. Each restored worker must quarantine that reservation and open a dispute exactly once. Both restores compare the complete paginated buyer history with the database and check that guests are denied. The flags can be combined. Add `--require-room` after exercising the room attachment journey. The [optional evaluation](evidence/t11-t12/P2.md) explains how to check a preserved pre-migration fixture. Staff access, UTC event definitions and CSV reconciliation are documented in the [milestone evidence](evidence/t11-t12/README.md).

## T12.5 experience checks

Run from the existing checkout with the synthetic test edge ready. Each Playwright run verifies an independently created database marker. Use separate artifact directories for simultaneous suites. The test realm enforces its ordinary sign-in limits. Sequence role-heavy local checks across normal windows. CI runs each suite against a separate stack.

```sh
cd frontend
./node_modules/.bin/playwright test -c playwright.next.config.ts experience-market.spec.ts experience-editor.spec.ts experience-trust-wants.spec.ts
```

From the repository root, use `node frontend/tests/next/experience-audit.mjs candidate prepare` when the synthetic subjects have not yet been created. Keep those subjects and viewport presets for both builds. Run `node frontend/tests/next/experience-audit.mjs final` to collect the complete matrix, recordings and timings for one build. The command verifies the pinned axe-core 4.14.1 package in memory and publishes the results to `after/` only after every check passes. The optional `candidate` phase writes exploratory results to the temporary directory. [Protocol and measurements](evidence/t12-5/BASELINE.md)

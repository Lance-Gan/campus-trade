# T03 decision checks

Verified on 2026-11-29 using synthetic fixtures. The scripts are executable decision evidence. Application commands, live membership, media policy and persisted trust replay are implementation gates.

| Check | Observed result | Boundary |
|---|---|---|
| `python3 scripts/next/check-resource-isolation.py` | Two rendered Compose projects with disjoint DB names, private buckets, named volumes and internal networks. No host ports, external resources or bind mounts. | Render-only with dummy credentials, no old environment files. Commit includes pinned data service image digests. |
| `python3 scripts/next/claim-spike.py` | PostgreSQL 18.7, twelve independent psql contenders, one winning claim, one initial outbox row; cancellation allowed a later claim and completion prevented another. Rolled-back write left no extra claim/event. | Standalone DB constraint and transaction proof. Network disabled, tmpfs DB, stopped its own container. T07 adds full authorization, idempotency and transition races. |
| `python3 scripts/next/storage-spike.py` | SeaweedFS 4.55 synthetic key, signed PUT and GET returned 200 with matching bytes; anonymous GET on that object returned 403. | Disposable bucket at a random loopback port. Only tests S3 access mode; it does not certify the future media gateway. Direct registry metadata request timed out; Docker daemon pull succeeded with the recorded digest. |
| `python3 scripts/next/trust-examples.py` | Four tests passed: cold start, evidence/partner limits, missing dimensions, role-specific examples, correction and bounded scores. Independently rerun by reviewer. | Arithmetic examples on admitted observations. No claim of calibration, live ledger, persisted outcomes or marketplace fairness. |
| Source and artifact checks | Comparison matrix includes retain, hybrid, greenfield and merchant/hosted engines. Audit links code, migrations and screenshots. Markdown relative paths checked; git diff --check and targeted private-key/token signatures checked prior to staging. | Source and manifest review, no comprehensive security or license certification. Existing test and visual evidence is in [BASELINE](BASELINE.md). |

## Independent design review and disposition

One separately selected gpt-6.2-astra/max reviewer inspected the integrated contracts against the code audit and experiments. The lead integrated each high-risk correction:

- Serialize membership, disable and newly inserted block state using existing ordered account guard rows, then listing/trade/offers. Check both parties, latest material revision and deadline after locking. Tie idempotency fingerprints to resource, schema, expected version and payload.
- Prevent metadata leaks through sync removals, sparse cursors, media ownership and multi-parent uploads. Read paths and delivery reauthorize, including private trades after membership loss.
- Assign unacknowledged handoffs and paused disputes to timed human review. Reject expired meetings and exact hard-cap appointments. Keep comparison and opt-in meetup reminders as measurable P1 flows.
- Deduplicate the entire upstream envelope before deriving per-role observations; protect blind feedback and restricted review text. Separate completion, attendance, role-specific evidence counts and positive evidence. Exclude imported deals from review entitlements and fulfillment credit.
- Preserve a permanent non-personal consumed-listing marker through erasure and rollback. Any legacy read-only fallback enforces current restrictions and consumed claims, or switches to independent demo/maintenance.

The final guard requires a proposed appointment strictly before the hard cap, with an explicit test at equality. All design findings have a contract disposition and later implementation test. Synthetic migrations and rollback rehearsal, real two-user end-to-end flows, trust replay and accessibility/performance on the redesigned client remain T04–T15 gates.

# Verified reviews and trust casework

The [casework OpenAPI contract](next-casework-v2.json) specifies the routes, payloads, headers and response fields under `/api/v2`. The browser uses its [generated types](../../frontend/next/casework-wire.generated.ts). Run `python3 scripts/next/generate-api-types.py --area casework --check` to check for drift. The [trade contract](../TRADE_CONTRACT.md) owns the underlying evidence of handoff, receipt, attendance and dispute resolution.

## Commands

Send the session cookie, exact Origin, session-bound CSRF token and an idempotency key. Commands against mutable resources take the quoted current version in If-Match. Each author’s first review uses version 0 and a new private triage item uses version 1. Report intake supplies the immutable trade ID and derives the subject and role from its participants.

An uncertain write can be retried with the same key, resource, expected version and normalised payload. An authorised retry returns the original acknowledgement, including the request ID. Read the resource again for its current state. Receipts last 30 days. Database uniqueness preserves the review per author and trade, numerical case per subject and trade, appeal per challenged ruling and reversal per effective finding. Review-content cases have their own case identity.

Malformed requests return 400, missing or expired sessions 401, and failed Origin, CSRF or action permission 403. An unreadable resource, missing scope or unavailable assignment returns 404. Conflicting command reuse, a closed review window or an invalid state transition returns 409. A stale revision returns 412. Invalid field values, absent consent or inadequate corroboration return 422. Report intake applies a 429 rate limit.

## Review publication

Entitlement requires a native seller handoff and buyer receipt verified against their immutable events. The review window ends exactly 336 hours after completion. While blind, the caller sees their own current version. Previous versions remain private. The second submission releases both reviews. The deadline releases a single submission and an empty window closes without feedback. One trade lock orders edits, second submissions and deadline publication. Release, reputation input and participant inbox notices commit together.

Public notes require explicit opt-in on an originally public trade still in public scope. The captured and current pickup areas must both remain eligible for public display. Campus trades expose structured feedback on public profiles. Blocking limits the parties to structured feedback about each other. All participant reads of review evidence, including previously deposited excerpts, apply current block and redaction rules. An assigned case reviewer can inspect the original consented excerpt with a custody record.

## Evidence and appeals

A participant can attach up to eight referenced records from their trade. The picker offers current, authorised room excerpts, released reviews and trade events. Intake, reads, assignments and rulings record custody and purpose. Closed-case evidence content ordinarily expires after 90 days. Custody metadata has a separate one-year retention period.

A reviewer needs an active grant for the original public or exact campus scope and a case-specific assignment lasting at most 48 hours. Staff may admit a canonical event from the assigned trade. Subjects can read the member-facing decision and submit an appeal. An appeal requires the separate scoped appeal capability and a reviewer different from the author of the challenged ruling.

A numerical finding needs corroboration and human judgement. Description findings require a native completed transfer with the seller as subject. Meetup findings require an actual confirmed appointment. Every decision records the rule, actor, evidence, reason and subject notice. Private activity signals go to human triage. A numerical consequence requires an adjudicated case.

A correction supersedes the primary observation for its incident. An overturn explicitly names the affected finding, which can restore an earlier observation or leave the dimension missing. A later appeal can overturn that restored finding. Reopening admits fresh adjudication. Dismissing a reopened case records one reversal per surviving adverse decision. Each envelope records its stream predecessor separately from the finding being undone.

The [database and HTTP acceptance suite](../../scripts/next/trust-casework-smoke.py) and [four-context browser journey](../../frontend/tests/next/trust-casework.spec.ts) exercise these behaviours on the dedicated synthetic stack.

Assigned case screens renew access through `GET /api/v2/ops/trust-cases/{id}/access`. The server applies the same assignment, active grant and scope checks as the evidence view. Its response includes only the current version and assignment deadline. Renewals do not create evidence reads or custody events. The browser discards stale evidence at known expiry, failed renewal, identity change or version mismatch.

# Delivery register

For every new or resumed task, apply the [AI Development Protocol](../AI_DEVELOPMENT_PROTOCOL.md) and the [start and resume templates](../NEXT_WORKFLOW.md#starting-and-resuming-work). Use [STATUS](../STATUS.md) to select the next unverified gate. Task dependencies and acceptance criteria govern delivery. Select implementation and reviewer assignments for the actual risk and scope.

| Task | Prerequisite | Deliverable and exit evidence |
|---|---|---|
| T00 | Original checkout | Verify owner branch, launcher isolation, tools, goal and team. See NEXT_WORKFLOW, TOOLING and evidence/BASELINE. |
| T01 | T00 | Compare code, schema, visual evidence, history, test scope and ambiguous rules in LEGACY_AUDIT and evidence/BASELINE. |
| T02 | T01; independent source collection may overlap | Product, operations, campus and OSS research, source/terms, weighted alternatives and falsifiable triggers. |
| T03 | T02 | One accepted ADR, product/design, trust, community policy, trade/event/API contracts, migration, threat and test plans. Independent review with resolved critical issues. |
| T04 | T03 | First real guest → listing → authenticated offer → exclusive reservation, persisted locally; desktop and mobile. |
| T05 | T04 | Scoped identity, membership, recovery, session and WebSocket policy. [Live evidence](../evidence/t04-t06/README.md). |
| T06 | T05 | Listing Studio, audience-bound media, discovery and consented alerts. [Search results](../evidence/t04-t06/search-results.json) and [recovery](../evidence/t04-t06/RESTORE.md). |
| T07 | T06 | Versioned offers, one exclusive claim, pickup, case holds, completion and immutable snapshots. [Real database outcomes](../evidence/t07-t08/README.md). |
| T08 | T07 | Participant-only Deal Rooms, private attachments, durable notifications and recipient sync. [Browser, restart and restore evidence](../evidence/t07-t08/README.md). |
| T09 | T06–T08 | Scoped Radar/list, Want Board and matching, move-out deadlines, bundles, comparison and reminder races. [Evidence](../evidence/t09-t10/README.md). |
| T10 | T05, T07, T08 | Role scores, verified blind reviews, scoped casework, privacy, rule activation and corrected replay. [Evidence](../evidence/t09-t10/README.md). |
| T11 | T09, T10 | Seller inventory, closed-cohort reports, scoped operations, assigned casework, controls and CSV receipts. [Acceptance record](../evidence/t11-t12/README.md). |
| T12 | Core verified | Private Second Life units, measured search, photo and swap experiments, and explicit deferrals. [Decision record](../evidence/t11-t12/P2.md). |
| T12.5 | T00–T12 verified | Campus-first marketplace, interactive discovery and trading, seller and staff workspaces. [Verified acceptance](../evidence/t12-5/README.md) includes route-level visual, responsive, accessibility, performance, recovery and regression evidence, independent review and project-local tool cleanup. |
| T13–T15 | T12.5 and applicable core slices; then sequential | Real-stack regression, recovery and privacy, load/observability and release evidence. No implicit deployment authorization. |

STATUS is the authoritative progress record. Each implementation gate needs its actual tests, permissions, fixtures and resource identifiers. Design-stage examples are not runtime acceptance for T04 or later.

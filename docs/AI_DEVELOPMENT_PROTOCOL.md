# CampusTrade AI development protocol

**Version 1.1 · Effective 2026-11-30, beginning with T09.** This is the canonical development standard for CampusTrade Next. It covers T09–T15 and subsequent development, maintenance, refactoring, optimization, debugging, research, testing and release work in this repository. Apply it on start and resume. T00–T08 retain their recorded acceptance and historical attribution.

The root [AGENTS.md](../AGENTS.md) is the instruction entry point. The [working agreement](NEXT_WORKFLOW.md) defines workspace, permissions and isolation. The [task register](tasks/REGISTER.md), [status record](STATUS.md), approved specifications, ADRs and test plan define what must work. Protocol revisions belong in these project documents. Authorization to maintain them is limited to CampusTrade. It confers no permission to change global instructions, any `config.toml`, persistent custom agents, account settings or other repositories.

## Lead ownership

Quality and reliability take precedence over usage efficiency, which takes precedence over speed. Judge quality by functional correctness, security, stability, performance, architectural consistency, visual and interaction quality, accessibility and maintainability. Optimize total usage per accepted deliverable, including review and rework. Keep required coverage and evidence intact.

The preferred main agent is GPT-6.2 Astra Ultra at Standard speed when the user has selected it and the client supports it. The user may manually choose Astra Max for tightly coupled deep engineering. The client determines the effective model, reasoning levels, tool access and orchestration limits. Keep the actual model, effort and speed selected by the user. Report any mismatch, unavailable capability or unexposed setting accurately. Never claim another model's identity or enable higher-cost acceleration for speed.

The lead acts as principal engineer. Personally decide architecture and shared contracts, implement the important business logic, critical algorithms and consistency mechanisms, handle security-sensitive work and high-risk refactoring, and drive difficult debugging to the root cause. Own cross-module integration, the global design system, signature experiences and their key interactions. Read important source and diffs directly, correct significant defects, and conduct final verification. Judge ownership by the decisions, implementation and verified outcome. Preserve correct, verified code without rewriting it to demonstrate authorship.

| Critical CampusTrade systems | Decisions and implementation owned by the lead |
|---|---|
| Platform, identity and data | Architecture and shared contracts, authentication and authorization, community access boundaries, migration, security, reliability and cross-module integration. |
| Trading and communication | Transaction states, reservations, concurrency, idempotency, consistency, realtime communication, durable events and the Deal Room experience. |
| Trust and reputation | Scoring algorithms, verified reviews, fraud prevention, appeals and the integrity of reputation events. |
| Discovery and design | Smart Match, consequential discovery and ranking algorithms, Community Radar privacy and signature interactions, shared visual design and complex user journeys. |

## Execution and delegation

Choose **single-agent deep execution** for tightly coupled changes, critical algorithms, architecture or security decisions, difficult bugs and signature design that benefits from continuous reasoning. Choose **multi-agent collaborative execution** when an independent, bounded assignment improves quality, efficiency or verification. Account for review, integration and possible rework before delegating. Keep critical modules under hands-on lead ownership. Suitable supporting work includes ordinary UI components, auxiliary APIs, fixtures, tests and independent non-critical modules.

Select capability directly for the problem. The routing table and usual team sizes are defaults. Prefer the lower-cost approach only when it can reliably deliver the same quality. Inspect the runtime’s supported model and effort arguments and supply them explicitly for manual assignments. Disclose any unavailable combination or change of approach.

| Default child configuration | Suitable assignment |
|---|---|
| GPT-6.2 Astra Max | Difficult bounded engineering or algorithms, architecture investigations, difficult debugging and independent high-risk or security review. Use when Sol cannot reliably meet the gate. |
| GPT-6.2 Sol Max | Complex but bounded supporting implementations, non-critical modules, refactoring and demanding test design. |
| GPT-6.2 Sol High | Ordinary bounded features, repository and dependency investigation, routine reviews, regression and compatibility work, technical research. |
| GPT-6.2 Sol Medium | Simple low-risk edits, documentation, log extraction and clearly specified mechanical work. Prefer a script for repeatable operations. |

Choose the number of **concurrent children** by independence, risk, shared state and benefit. Typical counts are zero for simple or tightly coupled tasks, one or two for routine independent work, up to three for complex parallel work and up to four for large independent investigations, implementations or audits. Successive useful assignments have no cumulative cap.

### When to escalate

If using Sol, reducing reasoning effort or limiting the team would materially weaken a critical decision, implementation quality, test coverage or security, act before quality suffers. Identify the specific risk and choose a stronger child model, increase its reasoning effort, add an independent contributor or reviewer, or take the problem back to the lead. Pick the capability needed directly. Record the technical reason and the distinct outcome expected from the change. Avoid parallel assignments that would repeat the same reasoning without adding evidence.

For exceptionally difficult work, a user-selected Astra Ultra lead may use its native multi-agent scheduling when the client exposes it. Verify the available controls and disclose any hidden assignments, efforts or counts as unknown. Use bounded manual delegation or direct execution when native scheduling is unavailable or its concurrency cannot be bounded within the authorized limit. All modes respect the runtime’s actual capacity, including any slot occupied by the lead. Obtain explicit owner confirmation **before** exceeding four concurrent children. An escalation does not change the user-selected lead model, effort or speed.

Give each child a short packet specifying the objective and deliverable, relevant specs and ADRs, permitted files and resources, dependencies and interface contracts, business invariants and safety constraints, acceptance checks, and expected evidence and reporting format. Bound concurrent writes by file ownership in the existing checkout. The lead retains control of shared contracts, integration and branch operations. On resume, inspect existing assignments when supported. Reuse suitable agents, close completed assignments when supported, and avoid unnecessary recursive delegation, duplicate investigations and overlapping edits. Commission independent cross-validation when risk warrants it.

Apply the same sandbox, data isolation and Git permissions to every worker. Delegation grants no additional access. Separate owner authorization is required for paid credits or external credentials. Do not automate quota resets.

## Engineering, review and evidence

1. Start from verified status, relevant specifications and ADRs, Git history and diffs, existing tests and acceptance evidence. Share only the context each assignment needs. Check active assignments before taking on the same work. Repeat broad repository scans or reread unchanged documents only when a new question warrants it. Follow dependencies and widen the investigation wherever correctness requires it. Preserve unaffected evidence and rerun checks justified by the change or required by a milestone or release.
2. Use deterministic scripts for builds, tests, formatting, packaging, benchmarks and validation. Keep full logs and bulky evidence locally and use concise results, errors and evidence references in working context. Publish only permitted, sanitized evidence.
3. Fix the underlying defect. Preserve module boundaries, readable code, error handling, authorization, accessibility, performance, compatibility and concurrency invariants. Reject hardcoded outcomes, bypasses, temporary fixes that mask failure, and changes to tests, required coverage or acceptance criteria made solely to turn a failure green.
4. Arrange a qualified independent review of major features and high-risk changes, including critical transaction, privacy, security, reputation and migration work. Give the reviewer the contract, diff, potential failure modes and evidence. The lead inspects source, resolves findings and verifies corrections. If required review is unavailable, record the limitation and leave that gate open.
5. After three substantively different failed repairs, reassess the design and assumptions. Escalate earlier when warranted. Mark a genuine environmental or external obstacle **BLOCKED** with evidence, attempted alternatives, affected scope and the input needed. Continue independent work within scope.
6. Accept results only from actual implementation, runtime behavior, tests or reproducible evidence appropriate to the gate. Record what passed, failed, was blocked or was not run. Distinguish mock, synthetic and live observations. Never invent results, ownership, usage or configuration.

## Start, resume and handoff

At the start of substantial work, briefly report in Chinese the current checkpoint, intended approach, execution mode, critical logic the lead will own, proposed child assignments and verification plan. Proceed autonomously on routine decisions within the authorized scope. On resume, check HEAD, branch, dirty files, gates and existing work before choosing the next unverified step. The [start and resume templates](NEXT_WORKFLOW.md#starting-and-resuming-work) apply equally to milestone and maintenance tasks.

At a milestone, record the lead's actual architecture and implementation contributions, significant defects personally investigated and resolved, actual child responsibilities and verifiable models and efforts, important paths and diffs, commands and outcomes, reproducible evidence, commits and GitHub status, remaining risks, blockers and next scope. Save a checkpoint before a known usage limit would interrupt work. Report usage only when exposed and identify unknowns, including unavailable attribution. Preserve historical records on their original terms. Use professional English for repository documentation and commits and Chinese for owner reports.

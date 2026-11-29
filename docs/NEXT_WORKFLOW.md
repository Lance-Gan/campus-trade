# CampusTrade Next working agreement

Work in the existing checkout on `redesign/campustrade-next`. The owner's in-place instruction supersedes the separate-worktree paragraph in the locally supplied v3 mission. The historical baseline is tag `v1.0.0` at `fde37b9a4f0edef1999410f43368a8180f1524e2`. Preserve the original working files, history, existing services and owner-supplied briefs. The mission and historical handoff are local inputs at `docs/CAMPUS_NEXT_MISSION.md` and `docs/PROJECT_CONTEXT.md`. Keep personal material out of branch pushes.

Read STATUS, the active task gate and its referenced contracts on resume. The lead owns policy, schema and integration. Assign bounded files, select an exposed model/effort and require independent review of high-risk decisions. Activate v3 §7 per session. No persistent agent instructions. Use English for product/repo work and Chinese for owner reports.

## Local resource contract

| Boundary | Next development | Next test |
|---|---|---|
| Compose project / network | ctnext-dev / ctnext-dev_default | ctnext-test / ctnext-test_default, or a new per-run Testcontainers network |
| DB volume / database / application role | ctnext-dev_db / ctnext_dev / ctnext_dev_app | ctnext-test_db (disposable) / ctnext_test / ctnext_test_app |
| Object volume / private bucket | ctnext-dev_objects / ctnext-dev-media | ctnext-test_objects (disposable) / ctnext-test-media with per-run key prefix |
| Browser → edge / direct API if needed | loopback 15173 / 18080 | loopback 25173 / 28080 or strict per-run ports |
| DB, object API, admin consoles | private service DNS; no published ports by default | private service DNS or random Testcontainers mappings |
| Environment / browser | explicit ignored .env.next-dev.local / new local profile | explicit ignored .env.next-test.local or allowlisted per-run env / new browser contexts |

Use dedicated service credentials, synthetic users and demo-only assets. The project name scopes default networks and volumes only. Use deploy/next/compose.yaml for Next data services. Run `python3 scripts/next/check-resource-isolation.py` to render and assert both namespaces with in-memory synthetic config; it creates no services. T04 adds the application, grants least-privilege roles and verifies actual private-bucket access before serving requests. Use a fresh project suffix for concurrent test runs or a per-run Testcontainers network. Do not extend the old Compose files or set a shared volume name, external network, container name or host data mount. Fail startup on an occupied edge port, missing Next configuration, a legacy database name, or a bucket outside the selected environment. Never import root .env/.env.prod, deploy/secrets, legacy backups/data or the default Spring local profile. No inherited Docker cleanup, migration or image push commands. Disposable verification can clean up its own identified resources only.

## Repository and verification commands

- Check `git status --porcelain=v2 --branch --untracked-files=all`, `git worktree list`, `git remote get-url --push origin` and `git rev-parse HEAD`. Inspect staged names and content before any English checkpoint commit. Push only HEAD to refs/heads/redesign/campustrade-next on origin, without force.
- Existing tests and isolation switches are in [the baseline record](evidence/BASELINE.md). Keep local logs out of Git and publish only synthetic evidence. A passing mocked browser test cannot certify a trade.
- Record every gate in [STATUS](STATUS.md) and [the task register](tasks/REGISTER.md). The next implementation slice requires accepted product, access, trust, design, migration and testing contracts. No deployments, real payments, customer messages, private data or production access under this mandate.

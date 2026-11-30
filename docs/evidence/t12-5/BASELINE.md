# T12.5 rendered experience audit

The original compiled Next edge ran from the existing `ctnext-test` project at `127.0.0.1:25173`. A fresh marker written by the independently controlled test database had to appear in the guest community API before each run. The harness verified the served JavaScript and CSS digests again at the end. It used the project’s locked Playwright and Chromium 151.0.7922.34, isolated guest, buyer, seller and moderator contexts, and actual PostgreSQL and object storage. [Original asset fingerprint](before/build.json)

## First visit

The opening catalogue contained 173 eligible records. On a 1440 × 900 desktop, four adjacent cards showed the same lamp photograph and synthetic publication titles. At 390 × 844 the first photo began at y=453 and its title at y=682. At 320 × 740 the title began at y=861. Two sets of scope and experience navigation, search, categories, save-search and sorting preceded it. The grid rendered the genuine shared catalogue, including test repetitions. [Desktop](before/explore-desktop.jpg) · [Phone](before/explore-mobile.jpg)

A scripted visitor searched for a bicycle, opened the real seeded Forest green city bicycle, and reached its read-only Deal Room preview without signing in. Results appeared at 0.66 seconds, the target at 2.63 seconds, product detail at 6.83 seconds and the preview at 12.31 seconds. Deliberate pauses kept the controls and item legible in the 18.36-second recording. Human comprehension and task times require user testing. [Phone recording](before/first-use-mobile.webm) · [Step timestamps](before/first-use.json) · [Product detail](before/listing-mobile.jpg)

## Improvement priorities

| Priority | Rendered evidence | Improvement objective |
| --- | --- | --- |
| High | A real reservation and dispute pushed the phone conversation heading to document y=1530. Its timeline overflowed by 56 px at 390 and 108 px at 320. Buyer and seller saw the same 390 px defect. [Phone](before/room-mobile.jpg) · [Desktop](before/room-desktop.jpg) | Keep the next legitimate action and the conversation reachable in one workspace. Wrap long timeline content on narrow screens. |
| High | Guest discovery used 39 main buttons across the first result page. Repeated photos, condition chips and “New member · 0 verified trades” competed with item identity. The guest entry had no prominent explanation of the synthetic catalogue. [Opening view](before/explore-desktop.jpg) | Bring item identity, campus pickup and the demo context forward. Compact scope and discovery controls without losing features. |
| High | Radar had working area-count clusters and a keyboard list. Its map and district list sat above a separate grid, and area selection had no product preview. [Radar](before/radar-desktop.jpg) | Link visible geography, selected area and eligible products, retaining coarse pickup locations and a useful list. |
| Medium | Two owner-uploaded photos were rendered as small thumbnails with three controls per row. The wide preview showed one image. The mobile Want Board spent its first screen listing requests, ahead of Smart Match. [Studio](before/studio-desktop.jpg) · [Want Board](before/want-board-mobile.jpg) | Give image order and bundle contents a direct editing surface. Bring the selected demand and its actual matches together on phones. |
| Medium | Move-out initially returned zero eligible deadlines. A supplemental native two-item bundle had a future deadline, an accepted listing review and separate photos and defects. Its private buyer request matched through the real Want Board. The original detail showed all components below the main gallery. [Move-out results](before/move-out-deadline-desktop.jpg) · [Bundle](before/bundle-mobile.jpg) · [Bundle editor](before/studio-bundle-desktop.jpg) · [Smart Match](before/want-match-mobile.jpg) | Help buyers assess the full bundle price, components and pickup deadline, and let sellers work on and verify each component. |
| Medium | The seller report exposed real metric drilldowns and cohort denominators. Operations showed three complete queue rows in a 900 px frame under its metrics and filters. Private and public account views used the same white panels and type hierarchy as management work. [Seller report](before/seller-analytics-desktop.jpg) · [Work queue](before/operations-desktop.jpg) · [Operations activity](before/ops-activity-mobile.jpg) | Improve scan density, distinguish workspaces and let an operator explore the existing dated evidence. |
| Medium | The scored public profile correctly showed 78/100 from five eligible trades and limited evidence. The role toggle changed the numbers and the brief explanation was collapsed. [Public profile](before/profile-desktop.jpg) | Explain the evidence and uncertainty in context, with a clear path into the member’s own timeline. Preserve the scoring rules and the new-member state. |

## Measurement

Five fresh browser contexts per size loaded public Explore on unthrottled loopback. A category timing starts at the trusted pointer event, checks the real electronics count, and ends after two paint frames. It measures this particular interaction. Resource bytes are encoded response bodies from Resource Timing. Heap figures are used JS bytes after a forced garbage collection, measured after a warmup and after ten category and reset cycles. [Original raw samples](before/vitals.json)

| Original measurement | Desktop 1440 × 900 | Phone 390 × 844 |
| --- | ---: | ---: |
| LCP median (range) | 120 ms (96–196) | 84 ms (80–116) |
| CLS median | 0.0016 | 0 |
| Category to visible results median (range) | 54 ms (46–55) | 50 ms (46–63) |
| Loaded JS / CSS | 393,667 / 24,665 bytes | 393,667 / 24,665 bytes |
| Loaded listing images / image bytes | 12 / 355,824 | 9 / 266,868 |
| Long tasks during cold browse | 0 in 5 runs | 0 in 5 runs |
| Post-GC heap change, ten cycles | +539,504 bytes | +559,284 bytes |
| DOM nodes / event listeners after ten cycles | 558 / 280, equal to warmup | 558 / 280, equal to warmup |

A separate fixed one-product cold query used 150 ms latency, 1.5 Mbit/s down, 0.75 Mbit/s up and fourfold CPU throttling at 390 × 844. LCP reached 3.772 s and CLS 0.0086. Opening Radar until its local style sources were ready took 10.525 s. The largest observed long task was 134 ms. Area selection via keyboard updated the URL and the selected area. These single-run measurements describe this emulation profile. [Throttled samples](before/throttled.json)

## Coverage and limits

The route sweep loaded all 30 router patterns, including the wildcard. Fifty-six role and route states ran on desktop and phone. Eight signature states also ran at 768 × 1024 and 320 × 740, for 128 observations. Explore additionally ran at 1280 × 720. Nineteen curated screenshots come directly from the browser, including all five sizes of the original first visit. The remaining screenshots and operator diagnostics stay in the per-run local directory printed by the harness. The shared catalogue gained one eligible bundle between the original first visit and supplemental route capture. [Role and viewport inventory](before/routes.json) · [Laptop](before/explore-laptop.jpg) · [Tablet](before/explore-tablet.jpg) · [Narrow phone](before/explore-narrow.jpg)

Across 15 rendered views, 462 directly rendered opaque text samples on solid backgrounds met the applicable large- or normal-text contrast threshold. The samples excluded gradients, mixed image backgrounds and disabled controls. The 84 × 18 px seller-name link in product context warrants review under the target-spacing and inline exceptions. The keyboard skip link, native Filters dialog and Escape focus return worked on both desktop and phone. The phone menu restored focus, and both contexts reported reduced motion. These checks covered the browser accessibility tree. Spoken VoiceOver/NVDA navigation, 200–400% zoom, varied input devices and complete WCAG 2.2 AA assessment belong to the T13 gate. [Accessibility and state observations](before/states.json)

The state run held one real listing request, injected one 503, restored the real route, and verified working retry, genuine zero results, clearing filters and 24 distinct records across two pages. A delayed first filter response could not replace the later electronics result. Studio covered private editor contents during offline mode and reopened the same draft after reconnection. Native pagination expanded the participant’s conversation from 30 to 34 messages. The sample room contained an accepted counteroffer, a reservation and an assigned dispute. The profile used the existing five-trade ledger fixture. [State results](before/states.json)

## Reproduction

Start the supported synthetic test stack with the repository workflow. Browser, Docker and loopback access are required. The `prepare` check creates audit-owned fixtures through scoped business APIs and calls the existing ledger fixture. A user-temporary receipt retains the fixture IDs across before and after. The four role contexts use the real synthetic login. No test credentials, storage snapshots, private chat dumps or browser traces are published. [Working agreement](../../NEXT_WORKFLOW.md)

```sh
node frontend/tests/next/experience-audit.mjs candidate prepare
node frontend/tests/next/experience-audit.mjs candidate overview routes states
node frontend/tests/next/experience-audit.mjs final
```

The final command runs cold timing, throttling, first use, accessibility, all route and state sweeps and three interaction recordings under one compiled asset fingerprint. It copies the reviewed results into `after/` when every check passes. A `candidate` run writes only to the user’s temporary directory. Its individual checks also include `vitals`, `stress`, `journey`, `axe` and `recordings`. Each invocation shares in-memory authenticated sessions across checks. For a freshly initialized database, set a new `CTNEXT_AUDIT_FIXTURE_RUN` value before preparation, then keep that same value for both captures. Run timing checks without other load on the isolated edge.

# Independent rendered experience review

The review compared the original T12 edge with the final T12.5 build on 30 November 2026. Both used Chromium 151.0.7922.34, the same isolated PostgreSQL and object storage, and the same audit-owned trade, photos, bundle, buyer request, assigned cases and reputation ledger. The catalogue grew from 173 to 196 eligible listings as other synthetic workflows ran. The named bicycle supplied a stable first-use and throttling comparison. [Baseline and reproduction](BASELINE.md) · [Original build](before/build.json) · [Final build `2d67bb52`](after/build.json)

## What changed on screen

| Experience | Independent observation |
| --- | --- |
| First visit | The new cover identifies the demo market and puts search beside a photograph. At 320 × 740 the first title box moves from y=861 to y=672, with two products visible. At 390 × 844 it moves from y=682 to y=704, and at 1440 × 900 from y=614 to y=803. The cover costs desktop inventory space. Shared test listings still repeat lamp photography. [Original narrow phone](before/explore-narrow.jpg) · [Final narrow phone](after/explore-narrow.jpg) · [Desktop](after/explore-desktop.jpg) · [Five measured sizes](after/overview.json) |
| Radar | The volume control, camera and product preview operate on public pickup areas. Two different viewport searches created separate history entries. Back restored the first camera. A keyboard selection opened a product whose backend pickup zone matched the chosen area. Returning from detail restored preview focus. [Original](before/radar-desktop.jpg) · [Final recording](after/radar-interaction.webm) |
| Deal Room | The 390 px participant view brings Messages up from document y=1530 to y=421. A real counteroffer, reservation and dispute are still reachable. A 56 px horizontal overflow at 390 and 108 px overflow at 320 disappeared. Native pagination expanded the same conversation from 30 to 34 messages. [Original](before/room-mobile.jpg) · [Final](after/room-mobile.jpg) · [State checks](after/states.json) |
| Studio, Move-out and Smart Match | Dragging a photo changed the owner’s stored order across reload. Keyboard controls restored it. Two different photos and their individual defect disclosures remained associated with the editable bundle. The phone shows the buyer’s current request, its $40–65 budget and a genuine $62 match. [Studio recording](after/studio-interaction.webm) · [Bundle](after/bundle-mobile.jpg) · [Match](after/want-match-mobile.jpg) |
| Reputation, seller and operations | The public seller score of 78/100 shows five eligible trades and limited evidence alongside its component. The seller report retains its metric drilldowns. Operations puts work under a scoped queue. Four complete rows fit the 900 px desktop frame, up from three. Keyboard date selection opened 24 hourly rows of scoped activity. [Public evidence](after/profile-desktop.jpg) · [Seller report](after/seller-analytics-desktop.jpg) · [Queue](after/operations-desktop.jpg) · [Report recording](after/operations-interaction.webm) |

The recorded first visit used the real guest interface. A scripted bicycle search reached product detail in 6.83 seconds in both builds and the read-only Deal Room preview in 12.31 seconds originally and 11.85 seconds on the final build. The videos run 18.36 and 17.04 seconds respectively. The deliberate pauses make each screen legible. A human first-use study is still needed to measure comprehension or success rate. [Original film](before/first-use-mobile.webm) · [Final film](after/first-use-mobile.webm) · [Final timing](after/first-use.json)

## Accessibility and functional states

All 30 router patterns, including the wildcard, were reached. The 56 role and route combinations ran on 1440 × 900 and 390 × 844. Eight signature views also ran at 768 × 1024 and 320 × 740, giving 128 observations and zero document overflows greater than one pixel. Explore additionally ran on a 1280 × 720 laptop. Nineteen screenshots per build retain the five opening sizes and selected workflows. [Original matrix](before/routes.json) · [Final matrix](after/routes.json) · [Laptop](after/explore-laptop.jpg) · [Tablet](after/explore-tablet.jpg)

Thirty-two final page and dialog scans used integrity-verified axe-core 4.14.1 with WCAG A/AA tags through 2.2 and Chromium’s native accessibility tree. They recorded zero violation nodes and 999 named control occurrences. Earlier scans led to corrected names on the workspace switcher, map cluster and scoped record links, and explicit semantics for the map and navigation groups. The six map direction and zoom glyphs in each size have descriptive button names. The 18 px volume checkbox has a clickable label measuring 331 × 44 px on desktop and 328 × 44 px on mobile. [Rendered tree and axe results](after/accessibility.json) · [axe-core release](https://github.com/dequelabs/axe-core/releases/tag/v4.14.1)

In 15 views, 462 original and 508 final samples of directly rendered opaque text on solid backgrounds met their applicable contrast threshold. The final automated scan left 76 contrast occurrences for manual assessment, including image or translucent backgrounds, and 12 symbolic map-button occurrences for label assessment. The keyboard skip link, native Filters dialog, Escape focus return, mobile menu and reduced-motion preference worked. Simulated request delay, 503 and retry, genuine empty results, 24 distinct records over two pages, overlapping filter requests and private Studio offline recovery all passed. A real unchanged catalogue poll retained the same article, photograph and link DOM nodes. [Original states](before/states.json) · [Final states](after/states.json)

## Performance

Five fresh contexts per size loaded Explore over loopback. Numbers below are medians except the ten-cycle heap change. Category latency includes the trusted click, real response, displayed count and two animation frames. Resource sizes are encoded response bodies, including local images and type. [Original samples](before/vitals.json) · [Final samples](after/vitals.json)

| Measurement | Desktop original → final | Phone original → final |
| --- | ---: | ---: |
| Largest contentful paint | 120 → 88 ms | 84 → 80 ms |
| Cumulative layout shift | 0.0016 → 0.0021 | 0 → 0 |
| Category click to painted results | 54 → 47 ms | 50 → 53 ms |
| Total encoded resource bytes | 794,373 → 806,586 | 705,417 → 703,776 |
| Loaded listing image count | 12 → 8 | 9 → 6 |
| Image response bytes, including cover | 355,824 → 292,548 | 266,868 → 189,738 |
| JS / CSS response bytes | 393,667 / 24,665 → 398,803 / 40,416 | 393,667 / 24,665 → 398,803 / 40,416 |
| Post-GC used heap change after ten cycles | +539,504 → +591,712 bytes | +559,284 → +589,188 bytes |

All ten final cold visits had zero observed long tasks. Final DOM node and listener counts equalled their respective warmed-up counts after ten browse cycles, at 599 / 284 on desktop and 597 / 280 on phone. A single short heap run includes cache retention and cannot establish long-session behavior. In a fixed one-product query with fourfold CPU slowdown, 150 ms latency and 1.5/0.75 Mbit/s download/upload, LCP was 3.772 → 3.760 s, CLS was 0.0086 → 0.0013 and initial WebGL map readiness was 10.525 → 10.577 s. The final longest task in that traversal was 156 ms. [Original throttled run](before/throttled.json) · [Final throttled run](after/throttled.json)

## Verdict and remaining work

The independently observed Chromium experience passes this milestone’s rendered route, interaction, accessibility-automation and recovery checks. The narrow-phone product title, participant conversation and scoped operational drilldown are concrete improvements. The responsive catalogue transfer stayed close to the baseline. The desktop cover moves listings down, CSS grew by 15,751 bytes and first WebGL readiness still takes about ten and a half seconds on the throttled phone. The area list remains available during map startup. [Rendered inventory](after/routes.json) · [Interaction outcomes](after/interactions.json)

T13–T14 still need spoken VoiceOver/NVDA and switch navigation, browser zoom, composite-background contrast and target-spacing review, Firefox and WebKit, real low-memory touch devices, longer retention and concurrency tests, field interaction and network measurements, and first-time human comprehension. The repository regression gate and deployment evidence are recorded separately. [Milestone acceptance](README.md) · [Verification plan](../../TEST_PLAN.md)

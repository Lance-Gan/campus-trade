# CampusTrade portfolio notes

CampusTrade is a campus-first secondhand marketplace. Students can find a public pickup area, agree to a price privately, confirm that an item changed hands and inspect the evidence behind a trader's reputation. The [product tour and screenshots](../showcase/README.md) use real browser sessions against a synthetic marketplace.

## Project summary

- Built a React and TypeScript marketplace backed by a Java 21 modular application, PostgreSQL and private S3-compatible storage. Community Radar links a filtered listing set to coarse public pickup areas. [Architecture and discovery](../showcase/engineering.md)
- Implemented structured offers, exclusive reservations and immutable accepted terms. In the real-stack race test, twenty concurrent accepts produced one trade, and retrying the winning command returned its original result. [Trade evidence](../evidence/t07-t08/README.md)
- Built participant-only messaging with recipient-scoped delivery and catch-up, a versioned reputation ledger, and independently assigned appeals. Seller and staff reports reconcile the selected reporting cutoff against authorized records. [Trust and discovery](../evidence/t09-t10/README.md) · [Reporting and recovery](../evidence/t11-t12/README.md)

## A three-minute walkthrough

Start on the market, open Community Radar and select a public pickup area. Follow the Deal Room film through the counteroffer, reservation, handoff and receipt. Open the reputation sample and explain the difference between an observed outcome and a sample-adjusted estimate. Finish in the Operations Centre by selecting one day and opening its hourly record. [Film chapters](../showcase/README.md) · [Engineering walkthrough](../showcase/engineering.md)

The verified product milestone is T12.5. Synthetic race, retrieval and browser measurements have published workloads and limits. Wider assurance, operational hardening and release acceptance remain open. The [status record](../STATUS.md) tracks those gates. The [original portfolio at v1.0.0](https://github.com/Lance-Gan/campus-trade/blob/v1.0.0/docs/portfolio/RESUME.md) describes the earlier implementation.

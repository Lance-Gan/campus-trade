# Next fixture backup and restore

Passed on 30 November 2026 against the synthetic `ctnext-test` stack.

Run `python3 scripts/next/restore-smoke.py` with the seeded test stack running and at least one recorded reservation. [The trade smoke test](../../../scripts/next/trade-smoke.py) can create a reservation when preparing a fresh fixture.

The script exported a read-only PostgreSQL snapshot and read the attached, ready photo renditions from private SeaweedFS storage. Two successive restores started with empty PostgreSQL and SeaweedFS services on separate temporary internal Docker networks. The restored Next API used the same image as the source. Neither destination published a host port. The script removed each destination by its recorded container and network IDs.

- Both PostgreSQL restores matched the source IDs, counts, and ordered row digests. The snapshot included 58 accounts, 26 listings, 27 photo links, 7 offers, 4 reservations, 5 trade events, and 11 trade command receipts. A restored participant retrieved the recorded timeline. The guest request received HTTP 401.
- Each restore reproduced all 54 attached display and thumbnail objects, totaling 1,841,522 bytes. The signed reads matched the original SHA-256 checksums and the bucket rejected unsigned access. The combined media manifest SHA-256 was `622dd09f925b7ef2e68567003248633c97ef18b0ebcf31878c3b968bfb33e048`.
- The restored API served the public fixture to a guest and the campus fixture to an eligible demo buyer. The guest received HTTP 404 for the private detail and both photo renditions. The SQL visibility checks also denied the out-of-campus fixture account.

The rehearsal covers the current Next fixture and its attached renditions. [The migration plan](../../MIGRATION_PLAN.md) covers the separate legacy import and rollback exercise.

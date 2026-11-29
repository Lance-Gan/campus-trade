package com.campustrade.next.trade;

import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;

@Component
class ReservationExpiry {
    private record Candidate(UUID id, UUID listing, UUID buyer, UUID seller) {}
    private final JdbcTemplate db;
    private final TransactionTemplate tx;

    ReservationExpiry(JdbcTemplate db, TransactionTemplate tx) {
        this.db = db;
        this.tx = tx;
    }

    @Scheduled(fixedDelay = 5000)
    void expire() {
        var due = db.query("""
                SELECT t.id,t.listing_id,t.buyer_id,t.seller_id FROM trade t
                JOIN listing l ON l.id=t.listing_id AND l.editorial='approved'
                JOIN account b ON b.id=t.buyer_id AND b.active
                JOIN account s ON s.id=t.seller_id AND s.active
                WHERE t.state='RESERVED' AND t.deadline<=clock_timestamp() ORDER BY t.deadline,t.id LIMIT 32
                """, (rs,i) -> new Candidate(rs.getObject(1,UUID.class),rs.getObject(2,UUID.class),
                        rs.getObject(3,UUID.class),rs.getObject(4,UUID.class)));
        for (var item : due) tx.executeWithoutResult(status -> {
            db.queryForList("SELECT id FROM account WHERE id IN (?,?) ORDER BY id FOR UPDATE",
                    UUID.class,item.buyer(),item.seller());
            db.queryForList("SELECT id FROM listing WHERE id=? FOR UPDATE",UUID.class,item.listing());
            int changed = db.update("""
                    UPDATE trade SET state='EXPIRED' WHERE id=? AND state='RESERVED'
                    AND deadline<=clock_timestamp()
                    AND NOT EXISTS (SELECT 1 FROM account WHERE id IN (?,?) AND NOT active)
                    AND EXISTS (SELECT 1 FROM listing WHERE id=? AND editorial='approved')
                    """,item.id(),item.buyer(),item.seller(),item.listing());
            if (changed == 1) {
                db.update("UPDATE listing SET reserved=false,revision=revision+1 WHERE id=?", item.listing());
                db.update("INSERT INTO trade_event(trade_id,event_type) VALUES (?,'TradeExpired.v1')",item.id());
            }
        });
    }
}
